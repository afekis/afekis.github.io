"""AFEKS Design — o'z GPU serveringiz (Google Colab yoki istalgan NVIDIA GPU).

Ochiq kodli modellar (hammasi Hugging Face'dan avtomatik yuklanadi):
  Video:  Wan 2.2 TI2V-5B  (matndan va rasmdan video, 24 fps)  — 20 GB+ VRAM (Colab L4 / A100)
          Wan 2.1 T2V-1.3B (matndan video, 16 fps)             — bepul Colab T4 (16 GB)
  Rasm:   FLUX.1-schnell   (4 qadam, yuqori sifat)              — 20 GB+ VRAM
          SDXL-Turbo       (1–4 qadam, juda tez)                — T4

Endpointlar (X-Colab-Key = COLAB_KEY):
  GET  /health                         -> {"ok", "gpu", "video_model", "image_model"}
  POST /image   {prompt,width,height}  -> image/png              (sinxron, 2–15 s)
  POST /generate {prompt,image_url,duration,aspect} -> {"id"}   (asinxron)
  GET  /result/{id}                    -> {"status"} yoki video/mp4 (X-Seconds sarlavhasi bilan)
  POST /tts_clone {ref_audio_url,ref_text,text,language} -> audio/wav   (Qwen3-TTS-12Hz-0.6B-Base, 3 soniyalik namunadan klon)
       Tillar: Chinese, English, Japanese, Korean, German, French, Russian, Portuguese, Spanish, Italian (o'zbek rasman yo'q)
"""
import gc, io, os, threading, time, traceback, urllib.request, uuid
from collections import OrderedDict

import torch
from fastapi import FastAPI, Header, HTTPException
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel

KEY = os.environ.get("COLAB_KEY", "")
OUT = "/tmp/afeks_gpu"
os.makedirs(OUT, exist_ok=True)

VRAM = torch.cuda.get_device_properties(0).total_memory / 2**30 if torch.cuda.is_available() else 0
BIG = VRAM >= 20
DTYPE = torch.bfloat16 if (torch.cuda.is_available() and torch.cuda.is_bf16_supported()) else torch.float16
VIDEO_ID = os.environ.get("VIDEO_MODEL") or ("Wan-AI/Wan2.2-TI2V-5B-Diffusers" if BIG else "Wan-AI/Wan2.1-T2V-1.3B-Diffusers")
IMAGE_ID = os.environ.get("IMAGE_MODEL") or ("black-forest-labs/FLUX.1-schnell" if BIG else "stabilityai/sdxl-turbo")
NEG = "static, blurry, low quality, worst quality, deformed, extra limbs, bad hands, text, watermark, subtitles, jpeg artifacts, sudden scene change"

app = FastAPI(title="AFEKS GPU")
JOBS: "OrderedDict[str, dict]" = OrderedDict()
QUEUE: list = []
COND = threading.Condition()
GPU_LOCK = threading.Lock()  # rasm va video bir vaqtda GPU'ni talashmasin
_pipes: dict = {}


def auth(k: str):
    if KEY and k != KEY:
        raise HTTPException(401, "kalit noto'g'ri")


def free_gpu(except_name=None):
    for n in list(_pipes):
        if n != except_name:
            _pipes.pop(n, None)
    gc.collect()
    if torch.cuda.is_available():
        torch.cuda.empty_cache()


def image_pipe():
    if "image" in _pipes:
        return _pipes["image"]
    if not BIG:
        free_gpu("image")
    if "FLUX" in IMAGE_ID:
        from diffusers import FluxPipeline
        p = FluxPipeline.from_pretrained(IMAGE_ID, torch_dtype=DTYPE)
        p.enable_model_cpu_offload()
    else:
        from diffusers import AutoPipelineForText2Image
        p = AutoPipelineForText2Image.from_pretrained(IMAGE_ID, torch_dtype=torch.float16, variant="fp16")
        p.to("cuda")
    _pipes["image"] = p
    return p


def video_pipes():
    if "video" in _pipes:
        return _pipes["video"]
    if not BIG:
        free_gpu("video")
    from diffusers import AutoencoderKLWan, WanPipeline
    vae = AutoencoderKLWan.from_pretrained(VIDEO_ID, subfolder="vae", torch_dtype=torch.float32)
    t2v = WanPipeline.from_pretrained(VIDEO_ID, vae=vae, torch_dtype=DTYPE, low_cpu_mem_usage=True)
    t2v.enable_model_cpu_offload()
    i2v = None
    if "TI2V" in VIDEO_ID or "I2V" in VIDEO_ID:
        try:
            from diffusers import WanImageToVideoPipeline
            i2v = WanImageToVideoPipeline.from_pipe(t2v)
        except Exception as e:  # rasmdan video bo'lmasa ham matndan ishlaydi
            print("i2v pipeline unavailable:", e)
    _pipes["video"] = (t2v, i2v)
    return _pipes["video"]


def size_for(aspect: str, big: bool):
    base = (704, 1280) if (big and "Wan2.2" in VIDEO_ID) else (480, 832)
    h, w = base
    if aspect == "9:16":
        return w, h
    if aspect == "1:1":
        return h, h
    return h, w


def load_image(url: str):
    from PIL import Image
    req = urllib.request.Request(url, headers={"User-Agent": "AFEKS-GPU/1.0"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return Image.open(io.BytesIO(r.read())).convert("RGB")


def run_video(job):
    from diffusers.utils import export_to_video
    t2v, i2v = video_pipes()
    fps = 24 if "Wan2.2" in VIDEO_ID else 16
    secs = max(1.0, min(float(job["duration"] or 5), 5.0))
    frames = int(secs * fps) // 4 * 4 + 1  # Wan: 4k+1 kadr
    h, w = size_for(job.get("aspect", "16:9"), BIG)
    steps = int(os.environ.get("VIDEO_STEPS", "30" if BIG else "20"))
    g = torch.Generator("cpu").manual_seed(int(time.time()) % 2**31)
    common = dict(prompt=job["prompt"], negative_prompt=NEG, height=h, width=w, num_frames=frames, num_inference_steps=steps, guidance_scale=5.0, generator=g)
    if job.get("image_url") and i2v is not None:
        img = load_image(job["image_url"]).resize((w, h))
        out = i2v(image=img, **common).frames[0]
    else:
        out = t2v(**common).frames[0]
    path = os.path.join(OUT, job["id"] + ".mp4")
    export_to_video(out, path, fps=fps)
    return path, frames / fps


def worker():
    while True:
        with COND:
            while not QUEUE:
                COND.wait()
            jid = QUEUE.pop(0)
        job = JOBS.get(jid)
        if not job:
            continue
        job["status"] = "running"
        try:
            with GPU_LOCK:
                job["file"], job["seconds"] = run_video(job)
            job["status"] = "done"
        except Exception as e:
            traceback.print_exc()
            job["status"] = "error"
            job["error"] = ("GPU xotirasi yetmadi — qisqaroq video yoki kattaroq GPU kerak" if "out of memory" in str(e).lower() else str(e))[:400]
            free_gpu()
        for k in [k for k, j in JOBS.items() if time.time() - j["created"] > 3 * 3600]:
            JOBS.pop(k, None)


threading.Thread(target=worker, daemon=True).start()


class ImgReq(BaseModel):
    prompt: str
    width: int = 1024
    height: int = 1024


class VidReq(BaseModel):
    prompt: str
    image_url: str | None = None
    duration: float = 5
    aspect: str = "16:9"


# ---------------------------------------------------------------- Qwen3-TTS (ovoz klonlash)
QWEN_ID = os.environ.get("QWEN_TTS_MODEL", "Qwen/Qwen3-TTS-12Hz-0.6B-Base")
_qwen_prompts: "OrderedDict[str, object]" = OrderedDict()


def qwen_model():
    if "qwen" in _pipes:
        return _pipes["qwen"]
    if not BIG:
        free_gpu("qwen")
    from qwen_tts import Qwen3TTSModel  # pip install qwen-tts
    _pipes["qwen"] = Qwen3TTSModel.from_pretrained(QWEN_ID, device_map="cuda:0" if torch.cuda.is_available() else "cpu", dtype=DTYPE)
    return _pipes["qwen"]


class TtsReq(BaseModel):
    ref_audio_url: str
    ref_text: str = ""
    text: str
    language: str = "Auto"
    speed: float = 1.0


@app.post("/tts_clone")
def tts_clone(r: TtsReq, x_colab_key: str = Header(default="")):
    auth(x_colab_key)
    import soundfile as sf
    with GPU_LOCK:
        m = qwen_model()
        key = r.ref_audio_url + "|" + r.ref_text[:200]
        prompt = _qwen_prompts.get(key)
        if prompt is None:
            path = os.path.join(OUT, "ref_" + uuid.uuid4().hex[:8])
            urllib.request.urlretrieve(r.ref_audio_url, path)
            try:
                prompt = m.create_voice_clone_prompt(ref_audio=path, ref_text=r.ref_text) if r.ref_text.strip() else m.create_voice_clone_prompt(ref_audio=path, x_vector_only_mode=True)
            except TypeError:
                prompt = m.create_voice_clone_prompt(ref_audio=path, ref_text=r.ref_text or None)
            _qwen_prompts[key] = prompt
            while len(_qwen_prompts) > 32:
                _qwen_prompts.popitem(last=False)
        langs = [r.language] if r.language and r.language != "Auto" else ["Auto", "English"]
        last = None
        for lang in langs:
            try:
                wavs, sr = m.generate_voice_clone(text=r.text[:2000], language=lang, voice_clone_prompt=prompt)
                buf = io.BytesIO()
                sf.write(buf, wavs[0], sr, format="WAV", subtype="PCM_16")
                return Response(buf.getvalue(), media_type="audio/wav")
            except Exception as e:  # til qo'llanmasa keyingisini sinaymiz
                last = e
        raise HTTPException(500, f"qwen: {last}")


@app.get("/health")
def health(x_colab_key: str = Header(default="")):
    auth(x_colab_key)
    return {"ok": True, "gpu": torch.cuda.get_device_name(0) if torch.cuda.is_available() else "cpu", "vram_gb": round(VRAM, 1),
            "video_model": VIDEO_ID, "image_model": IMAGE_ID, "tts_model": QWEN_ID, "queue": len(QUEUE)}


@app.post("/image")
def image(r: ImgReq, x_colab_key: str = Header(default="")):
    auth(x_colab_key)
    big = BIG or "FLUX" in IMAGE_ID
    cap = 1344 if big else 1024
    w = max(256, min(r.width, cap)) // 64 * 64
    h = max(256, min(r.height, cap)) // 64 * 64
    with GPU_LOCK:
        p = image_pipe()
        if "FLUX" in IMAGE_ID:
            im = p(r.prompt[:1500], width=w, height=h, num_inference_steps=4, guidance_scale=0.0, max_sequence_length=256).images[0]
        else:
            im = p(prompt=r.prompt[:1500], width=w, height=h, num_inference_steps=4, guidance_scale=0.0).images[0]
    buf = io.BytesIO()
    im.save(buf, format="PNG")
    return Response(buf.getvalue(), media_type="image/png")


@app.post("/generate")
def generate(r: VidReq, x_colab_key: str = Header(default="")):
    auth(x_colab_key)
    if len(QUEUE) >= 10:
        raise HTTPException(429, "navbat to'la")
    jid = uuid.uuid4().hex[:16]
    JOBS[jid] = {"id": jid, "prompt": r.prompt[:1500], "image_url": r.image_url, "duration": r.duration, "aspect": r.aspect, "status": "queued", "created": time.time()}
    with COND:
        QUEUE.append(jid)
        COND.notify()
    return {"id": jid, "position": len(QUEUE)}


@app.get("/result/{jid}")
def result(jid: str, x_colab_key: str = Header(default="")):
    auth(x_colab_key)
    j = JOBS.get(jid)
    if not j:
        raise HTTPException(404, "topilmadi")
    if j["status"] == "done":
        with open(j["file"], "rb") as f:
            return Response(f.read(), media_type="video/mp4", headers={"X-Seconds": f"{j['seconds']:.2f}"})
    body = {"status": j["status"], "error": j.get("error")}
    if j["id"] in QUEUE:
        body["position"] = QUEUE.index(j["id"]) + 1
    return JSONResponse(body)


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=int(os.environ.get("PORT", "8000")))

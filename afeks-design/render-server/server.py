"""AFEKS Design — motion render serveri (Remotion · Blender · Python).

Endpointlar (har birida `X-Render-Key` sarlavhasi RENDER_KEY ga teng bo'lishi shart):
  GET  /health                -> {"ok":true,"engines":[...]}
  POST /render {engine, spec} -> {"id": "..."}       engine: remotion | blender | python
  GET  /status/{id}           -> {"status","progress","error"}
  GET  /file/{id}             -> video/mp4

Ishlar navbatda bittadan bajariladi (GPU/CPU ni to'ldirib yubormaslik uchun).
"""
import json, os, re, shutil, subprocess, sys, tempfile, threading, time, urllib.request, uuid
from collections import OrderedDict

from fastapi import FastAPI, Header, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel

HERE = os.path.dirname(os.path.abspath(__file__))
KEY = os.environ.get("RENDER_KEY", "")
CHROME = os.environ.get("REMOTION_CHROME", "")
BLENDER_PY = os.environ.get("BLENDER_PYTHON", sys.executable)
MAX_SECONDS = int(os.environ.get("MAX_SECONDS", "180"))
JOBS: "OrderedDict[str, dict]" = OrderedDict()
QUEUE: list = []
LOCK = threading.Condition()
WORK = tempfile.mkdtemp(prefix="afeks_render_")

app = FastAPI(title="AFEKS render")


def auth(k):
    if not KEY or k != KEY:
        raise HTTPException(401, "kalit noto'g'ri")


def engines():
    out = ["python"]
    if shutil.which("npx") and os.path.isdir(os.path.join(HERE, "remotion", "node_modules")):
        out.append("remotion")
    try:
        subprocess.run([BLENDER_PY, "-c", "import bpy"], check=True, capture_output=True, timeout=60)
        out.append("blender")
    except Exception:
        pass
    return out


ENGINES = engines()


class Req(BaseModel):
    engine: str
    spec: dict


STUDY_KEYS = ("type", "title", "text", "items", "formula", "left", "right", "pairs", "answer", "narration", "source", "media", "media_type")


def clean_study(spec: dict) -> dict:
    scenes, total = [], 0.0
    for s in (spec.get("scenes") or [])[:14]:
        d = min(max(float(s.get("duration") or 6), 2.0), 30.0)
        if total + d > MAX_SECONDS:
            break
        total += d
        x = {k: s.get(k) for k in STUDY_KEYS if s.get(k) is not None}
        if "media" in x and not re.match(r"^https://", str(x["media"])):
            x.pop("media")
        x["duration"] = d
        scenes.append(x)
    if not scenes:
        raise HTTPException(400, "sahnalar bo'sh")
    return {"composition": "Study", "title": str(spec.get("title", ""))[:160], "aspect": spec.get("aspect") if spec.get("aspect") in ("16:9", "9:16", "1:1") else "16:9",
            "captions": spec.get("captions") is not False, "scenes": scenes, "theme": spec.get("theme") or {},
            "audio_url": spec.get("audio_url") if re.match(r"^https://", str(spec.get("audio_url") or "")) else None}


def clean_spec(spec: dict) -> dict:
    if spec.get("composition") == "Study":
        return clean_study(spec)
    scenes = []
    total = 0.0
    for s in (spec.get("scenes") or [])[:24]:
        d = min(max(float(s.get("duration") or 3), 1.0), 30.0)
        if total + d > MAX_SECONDS:
            break
        total += d
        x = {k: s.get(k) for k in ("visual", "title", "text", "number", "image", "animation", "chart", "narration") if s.get(k) is not None}
        for k in ("title", "text", "number", "narration"):
            if k in x:
                x[k] = str(x[k])[:400]
        if "image" in x and not re.match(r"^https://", str(x["image"])):
            x.pop("image")
        x["duration"] = d
        scenes.append(x)
    if not scenes:
        raise HTTPException(400, "sahnalar bo'sh")
    th = spec.get("theme") or {}
    return {
        "title": str(spec.get("title", ""))[:120], "aspect": spec.get("aspect") if spec.get("aspect") in ("16:9", "9:16", "1:1") else "16:9",
        "fps": min(max(int(spec.get("fps") or 30), 12), 30), "brand": str(spec.get("brand") or "AFEKS Design")[:40],
        "theme": {k: th.get(k) for k in ("bg", "fg", "accent") if th.get(k)}, "scenes": scenes,
        "audio_url": spec.get("audio_url") if re.match(r"^https://", str(spec.get("audio_url") or "")) else None,
    }


def run(job):
    d = os.path.join(WORK, job["id"])
    os.makedirs(d, exist_ok=True)
    spec = dict(job["spec"])
    if spec.get("audio_url"):
        try:
            p = os.path.join(d, "audio")
            req = urllib.request.Request(spec["audio_url"], headers={"User-Agent": "AFEKS-render/1.0"})
            with urllib.request.urlopen(req, timeout=60) as r, open(p, "wb") as f:
                f.write(r.read())
            spec["audio_local"] = p
        except Exception as e:
            print("audio download failed", e)
            spec["audio_url"] = None
    out = os.path.join(d, "out.mp4")
    eng = job["engine"]
    if eng == "remotion":
        props = os.path.join(d, "props.json")
        if spec.get("audio_url"):
            spec["audio_url"] = spec["audio_url"]  # Remotion URL ni o'zi oladi
        json.dump(spec, open(props, "w", encoding="utf-8"), ensure_ascii=False)
        cmd = ["npx", "remotion", "render", "src/index.ts", "Study" if spec.get("composition") == "Study" else "Afeks", out, f"--props={props}", "--log=info", "--concurrency=" + os.environ.get("REMOTION_CONCURRENCY", "2")]
        if CHROME:
            cmd.append(f"--browser-executable={CHROME}")
        cwd = os.path.join(HERE, "remotion")
        pat = re.compile(r"Rendered (\d+)/(\d+)")
    else:
        sp = os.path.join(d, "spec.json")
        if spec.get("audio_local"):
            spec["audio_url"] = spec["audio_local"]
        json.dump(spec, open(sp, "w", encoding="utf-8"), ensure_ascii=False)
        script = "blender_scene.py" if eng == "blender" else "python_render.py"
        cmd = [BLENDER_PY if eng == "blender" else sys.executable, os.path.join(HERE, script), sp, out]
        cwd = HERE
        pat = re.compile(r'"progress": ([\d.]+)')
    p = subprocess.Popen(cmd, cwd=cwd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    tail = []
    for line in p.stdout:
        tail = (tail + [line.rstrip()])[-25:]
        m = pat.search(line)
        if m:
            job["progress"] = round(int(m.group(1)) / max(1, int(m.group(2))), 3) if eng == "remotion" else float(m.group(1))
    p.wait()
    if p.returncode != 0 or not os.path.exists(out):
        raise RuntimeError("render xatosi: " + " | ".join(tail[-6:])[-600:])
    return out


def worker():
    while True:
        with LOCK:
            while not QUEUE:
                LOCK.wait()
            jid = QUEUE.pop(0)
        job = JOBS.get(jid)
        if not job:
            continue
        job["status"] = "rendering"
        job["started"] = time.time()
        try:
            job["file"] = run(job)
            job["status"] = "done"
            job["progress"] = 1
        except Exception as e:
            job["status"] = "error"
            job["error"] = str(e)[:800]
        job["finished"] = time.time()
        # eski ishlarni tozalash (2 soatdan keyin)
        for k in [k for k, j in JOBS.items() if time.time() - j.get("created", 0) > 7200]:
            shutil.rmtree(os.path.join(WORK, k), ignore_errors=True)
            JOBS.pop(k, None)


threading.Thread(target=worker, daemon=True).start()


@app.get("/health")
def health(x_render_key: str = Header(default="")):
    auth(x_render_key)
    return {"ok": True, "engines": ENGINES, "queue": len(QUEUE)}


@app.post("/render")
def render(r: Req, x_render_key: str = Header(default="")):
    auth(x_render_key)
    if r.spec.get("composition") == "Study" and r.engine != "remotion":
        raise HTTPException(400, "Study darsi faqat Remotion bilan render qilinadi")
    if r.engine not in ENGINES:
        raise HTTPException(400, f"{r.engine} dvigateli bu serverda o'rnatilmagan")
    if len(QUEUE) > 20:
        raise HTTPException(429, "navbat to'la")
    jid = uuid.uuid4().hex[:16]
    JOBS[jid] = {"id": jid, "engine": r.engine, "spec": clean_spec(r.spec), "status": "queued", "progress": 0, "created": time.time()}
    with LOCK:
        QUEUE.append(jid)
        LOCK.notify()
    return {"id": jid, "position": len(QUEUE)}


@app.get("/status/{jid}")
def status(jid: str, x_render_key: str = Header(default="")):
    auth(x_render_key)
    j = JOBS.get(jid)
    if not j:
        raise HTTPException(404, "topilmadi")
    pos = QUEUE.index(jid) + 1 if jid in QUEUE else 0
    return {"status": j["status"], "progress": j["progress"], "error": j.get("error"), "position": pos, "engine": j["engine"]}


@app.get("/file/{jid}")
def file(jid: str, x_render_key: str = Header(default="")):
    auth(x_render_key)
    j = JOBS.get(jid)
    if not j or j.get("status") != "done":
        raise HTTPException(404, "tayyor emas")
    return FileResponse(j["file"], media_type="video/mp4", filename="afeks.mp4")


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=int(os.environ.get("PORT", "7860")))

# AFEKS Design — motion render serveri

Bitta server uchta dvigatelni beradi. Sayt (`afeks` edge funksiyasi) unga `render-start` / `render-status` orqali murojaat qiladi.

| Dvigatel | Nima uchun | Texnologiya |
|---|---|---|
| **Remotion** | Silliq kinetik matn, sanagich, ro‘yxat, iqtibos, rasmli sahnalar | React + Remotion 4 (`remotion/`) |
| **Blender 3D** | Hajmli 3D sarlavhalar, kamera harakati, 3D kartadagi rasm | `bpy` 5.3 (`blender_scene.py`) |
| **Python** | Diagramma/infografika (bar, line, pie), Ken Burns rasmlar | MoviePy + Matplotlib + Pillow (`python_render.py`) |

Hamma dvigatel bir xil sahna JSON’ini oladi (sayt motion ssenariysi), diktor ovozi tayyor WAV sifatida `audio_url` da keladi.

## Ishga tushirish

**A. Google Colab (GPU, bepul):** `../colab/afeks_render_server.ipynb` ni oching, T4 GPU tanlang, kataklarni ketma-ket bajaring. Oxirida chiqqan `https://….trycloudflare.com` manzilni admin panelda `render_url` ga, parolni `RENDER_KEY` ga yozing.

**B. Hugging Face Space (doimiy):** yangi Space → SDK: *Docker* → shu papkani yuklang → Settings → Secrets: `RENDER_KEY`. Space manzili (`https://<user>-<space>.hf.space`) ni `render_url` ga yozing. Bepul CPU’da Blender sekin (10 s video ≈ 8–10 daqiqa); Remotion va Python tez.

**C. O‘z serveringiz:** `docker build -t afeks-render . && docker run -p 7860:7860 -e RENDER_KEY=... afeks-render`

## Sinov

```bash
curl -H "X-Render-Key: $RENDER_KEY" $URL/health
```

## Litsenziyalar
- Remotion: shaxslar va 3 kishigacha bo‘lgan kompaniyalar uchun bepul, kattaroq jamoalar uchun pullik litsenziya kerak — https://www.remotion.dev/license
- Blender (bpy): GPL. Inter shrifti: SIL OFL 1.1.

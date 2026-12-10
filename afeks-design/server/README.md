# AFEKS Design — o'z serverlar to'plami

Bitta buyruq bilan uch xizmat ishga tushadi:

| Xizmat | Nima uchun | Admin'dagi maydon | Kalit (admin → API kalitlari) |
|---|---|---|---|
| **SearXNG** | Chat qidiruvi, tezkor izlanish, slayd rasmlari | SearXNG qidiruv serveri | `SEARX_KEY` |
| **VoiceStudio (OmniVoice)** | Ovoz klonlash va matndan nutq (Ovoz studiyasi) | Ovoz studiyasi serveri | `OMNIVOICE_API_KEY` |
| **Render** *(ixtiyoriy)* | Remotion · Blender · Python video render | Motion render serveri | `RENDER_KEY` |

Ulanmagan xizmat o'rniga AFEKS bepul zaxira yo'llar bilan ishlayveradi (Tavily/Bing qidiruv, Gemini ovozlar, Colab F5-TTS, brauzerda render).

## Ishga tushirish
1. Docker Desktop (Windows/Mac) yoki Docker (Linux) o'rnating. NVIDIA GPU bo'lsa ovoz klonlash tezroq ishlaydi — skript o'zi aniqlaydi.
2. Shu papkada: Windows — `start-windows.bat`, Linux/Mac — `./start.sh`. Render ham kerak bo'lsa: `start-windows.bat render` / `./start.sh render`.
3. Birinchi ishga tushishda `.env` avtomatik yaratiladi — undagi kalitlarni admin → API kalitlariga jadvaldagi nomlar bilan qo'shing.
4. Skript chiqargan `https://….trycloudflare.com` manzillarni admin → Sozlamalardagi tegishli maydonlarga qo'ying.

## Render.com'da (kompyutersiz, bepul)
SearXNG'ni Render'ga qo'yish mumkin: Docker xizmati, Dockerfile — `afeks-design/server/render-searxng/Dockerfile`,
build konteksti — `afeks-design/server`, muhit o'zgaruvchilari: `SEARXNG_SECRET`, `SEARX_KEY`.
Manzil: `https://<nom>.onrender.com` → admin → **SearXNG qidiruv serveri**. Bepul server 15 daqiqa so'rovsiz uxlaydi;
uxlaganda AFEKS qidiruvi Tavily/Bing'ga o'tadi va so'rov serverni uyg'otadi.

## Xavfsizlik
- Portlar faqat kompyuterning o'zida ochiq (127.0.0.1). Tashqariga faqat Cloudflare tunnel chiqadi.
- SearXNG faqat `X-Searx-Key` bilan, VoiceStudio faqat `Bearer OMNIVOICE_API_KEY` bilan, render faqat `X-Render-Key` bilan javob beradi.
- `.env` git'ga tushmaydi (`.gitignore`).

## Eslatmalar
- trycloudflare manzillari kompyuter qayta yoqilganda o'zgaradi — yangisini admin'ga qo'ying. Doimiy ishlashi uchun VPS yoki GPU serverda ishga tushiring.
- Tekshirish: `curl -H "X-Searx-Key: <kalit>" "http://localhost:8080/search?q=test&format=json"` va `curl http://localhost:3900/health`.
- Ovoz klonlash faqat ovoz egasining roziligi bilan (AFEKS saqlashdan oldin rozilik belgisini so'raydi).

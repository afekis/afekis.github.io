# AFEKS Design

O‘zbek tilini tushunadigan AI studiya: **chat, rasm, video, prezentatsiya (+ Motion video), manbali assignment va ovozli suhbat** — bitta akkaunt va bitta tarixda.

Manzil: https://afekis.github.io/afeks-design/

## Nimalar bor

| Bo‘lim | Qanday ishlaydi |
|---|---|
| **AFEKS 2.5** | Tezkor model zanjiri: Groq → Gemini → SambaNova → Mistral → OpenRouter → Pollinations. Biri ishlamasa keyingisi **aynan to‘xtagan joydan** davom ettiradi. |
| **AFEKS 3.5 Pro** | Ikki bosqich: tezkor model reja tuzadi → kuchli model (Gemini Pro / OpenRouter / DeepSeek…) yakuniy javob yozadi. Zanjir xuddi shunday uzilmaydi. |
| Rasm | Prompt AI bilan ingliz tiliga boyitiladi → Cloudflare FLUX Worker → Pollinations → Hugging Face FLUX → OpenRouter Gemini Image. Supabase Storage’ga saqlanadi. |
| Video | Google Colab server (Wan2.1) → Pollinations Seedance → Veo. |
| Prezentatsiya | JSON reja → har slaydga rasm → tahrirlovchi (Gamma uslubida) → taqdimot rejimi ovoz bilan → PDF → **Motion video** (brauzerda canvas + AI ovoz → MP4/WebM). |
| Assignment | Gemini + Google Search grounding (zaxira: OpenRouter web) bilan izlanish → AFEKS 3.5 Pro yozadi → har faktga `[n]` havola → Word / PDF. |
| Ovoz | Mikrofon → Groq Whisper (matnga). Javob → Gemini TTS (zaxira: brauzer ovozi). Ovozli suhbat rejimi: jim tursangiz o‘zi yuboradi. |
| Kirish | Google, Telegram (Login Widget + bot imzosi tekshiruvi), email + parol yoki email havola. |
| Sozlamalar | Claude Code kabi: model, temperature, shaxsiy ko‘rsatmalar, ovoz, mavzu, limitlar, tugmalar, ma’lumotlarni eksport/o‘chirish, promo-kod. |
| Admin | Statistika, **Muammolar markazi** (server xatolari avtomatik tushadi), foydalanuvchilar (kredit/tarif/rol/blok), **promo-kodlar** (kredit, tarif + necha kun, nechta foydalanish, boshlanish va tugash muddati), generatsiyalar logi, model zanjirlarini tahrirlash va **barcha API’larni bir bosishda tekshirish**, Colab/Cloudflare URL, limit va narxlar. |
| Rate limit | Har tarif uchun daqiqalik va kunlik so‘rov limiti + kredit. Admin paneldan o‘zgaradi. |

## Tuzilma

```
afeks-design/
  index.html                 # SPA
  assets/
    config.js                # FAQAT ommaviy Supabase URL + anon key
    core.js shell.js app.js  # yadro, qobiq, router
    landing.js chat.js studios.js assign.js settings.js admin.js
    style.css
  supabase/
    migrations/001_init.sql  # jadvallar, RLS, promo, rate limit, storage
    functions/afeks/index.ts # yagona Edge Function (barcha AI chaqiruvlari)
```

**Hech bir maxfiy kalit kodda yoki GitHub’da yo‘q.** Hammasi Supabase → Edge Functions → Secrets’da.

## O‘rnatish

1. **Supabase loyiha** yarating (yoki mavjudini tanlang).
2. SQL Editor’da `supabase/migrations/001_init.sql` ni ishga tushiring. `admin_emails` jadvalidagi email birinchi kirganda avtomatik **admin** bo‘ladi.
3. Edge Function’ni deploy qiling: `supabase functions deploy afeks --no-verify-jwt` (funksiya o‘zi tokenni tekshiradi).
4. **Secrets** qo‘shing (Dashboard → Edge Functions → Secrets):

   | Nomi | Qayerdan |
   |---|---|
   | `GROQ_API_KEY` | console.groq.com |
   | `GEMINI_API_KEY` | aistudio.google.com/apikey |
   | `OPENROUTER_API_KEY` | openrouter.ai/keys |
   | `SAMBANOVA_API_KEY` | cloud.sambanova.ai |
   | `MISTRAL_API_KEY` | console.mistral.ai |
   | `POLLINATIONS_API_KEY` | enter.pollinations.ai |
   | `HF_TOKEN` | huggingface.co/settings/tokens |
   | `TELEGRAM_BOT_TOKEN` | @BotFather |
   | `CF_WORKER_KEY` | (ixtiyoriy) Cloudflare Worker’dagi `API_KEY` |

   Yoki (Secrets oynasi ishlamasa) **Vault** orqali SQL Editor'da: `select vault.create_secret('<qiymat>', 'GROQ_API_KEY', 'AFEKS Design API kaliti');` — server avval Secrets'ni, keyin Vault'ni o'qiydi.

5. `assets/config.js` ga `SUPABASE_URL` va **anon/publishable** kalitni yozing.
6. **Google bilan kirish:** Supabase → Authentication → Providers → Google’ni yoqing (Google Cloud’dan OAuth Client ID/Secret). Authentication → URL Configuration → Site URL va Redirect URLs’ga `https://afekis.github.io/afeks-design/` qo‘shing.
7. **Telegram bilan kirish:** @BotFather → `/setdomain` → botni tanlang → `afekis.github.io`.
8. **Colab video server:** Admin → Sozlamalar → Colab URL. Server `POST /generate` `{prompt, image_url, duration}` qabul qilib, `video/mp4` yoki `{"url": "..."}` / `{"video_base64": "..."}` qaytarishi kerak.
9. **Cloudflare FLUX Worker:** Worker’ni deploy qilib, URL’ni Admin → Sozlamalar’ga qo‘ying.

## Sinov natijalari (2026-12-04)

| Provayder | Holat |
|---|---|
| Groq `openai/gpt-oss-120b`, `qwen/qwen3.8-27b`, Whisper | ✅ ishlaydi |
| Gemini `gemini-3.5-flash`, `gemini-3.5-flash-lite` | ✅ ishlaydi |
| Gemini `gemini-3.1-pro-preview` | ❌ bepul kvota yo‘q (429) |
| OpenRouter `openrouter/auto` | ✅ ishlaydi (kalit limiti 100 $) |
| Pollinations matn + `flux` rasm | ✅ ishlaydi |
| Hugging Face FLUX.1-schnell | ❌ hf-inference’da o‘chirilgan (410) |
| SambaNova | ❌ to‘lov usuli talab qilinadi |
| Mistral | ❌ obuna talab qilinadi |
| Telegram bot `@afeks_Authentication_bot` | ✅ token to‘g‘ri |
| Colab (loca.lt) | ❌ tunnel o‘chiq (503) |

## Kamchiliklar va cheklovlar (ochiq ro‘yxat)

- [ ] **Colab URL vaqtinchalik.** `loca.lt` havolasi Colab o‘chganda yo‘qoladi; har safar Admin’da yangilash kerak. Doimiy server (RunPod, Modal, HF Space) tavsiya etiladi.
- [ ] **Colab API formati noma’lum edi** — kod `POST /generate` ni kutadi. Colab’dagi kod boshqacha bo‘lsa, moslash kerak.
- [ ] **Model nomlari tez eskiradi** (masalan, Groq `llama-3.3-70b` 2026-avgustda o‘chirilgan). Admin → Modellar’da “Tekshirish” tugmasi qaysi biri ishlamayotganini ko‘rsatadi — nomini o‘sha yerda almashtiring.
- [ ] **Gemini kaliti `AQ.` bilan boshlanadi** — oddiy AI Studio kalitlari `AIza…` bo‘ladi. Ishlamasa, AI Studio’dan yangi kalit oling. Gemini ishlamasa assignment izlanishi OpenRouter web-qidiruviga o‘tadi (pullik).
- [ ] **`mstrl_…` kaliti** Mistral deb taxmin qilingan. Boshqa xizmatniki bo‘lsa — e’tiborsiz qoladi, zanjir keyingisiga o‘tadi.
- [ ] **Ovoz klonlash (F5-TTS/XTTS) hali yo‘q** — GPU server kerak. Hozircha Gemini TTS ovozlari ishlatiladi.
- [ ] **Motion video brauzerda render qilinadi** — real vaqtda yoziladi (7 slayd ≈ 1 daqiqa), Safari’da MP4, Chrome’da WebM chiqadi.
- [ ] **AI video Edge Function vaqt chegarasiga (150 s) yaqin.** Uzun videolar uchun navbat (queue) kerak bo‘ladi.
- [ ] **TTS endpoint rate limitsiz** (Motion video bir necha marta chaqirgani uchun). Kerak bo‘lsa alohida limit qo‘shish mumkin.
- [ ] **To‘lov tizimi ulanmagan.** Pro/Biznes hozircha admin yoki promo-kod orqali beriladi. Keyingi qadam: Click / Payme.
- [ ] **Google grounding havolalari** `vertexaisearch…` qayta yo‘naltiruvchi ko‘rinishda keladi — bosilganda asl saytga o‘tadi.
- [ ] **Tarix sarlavhasi** birinchi xabardan olinadi (AI qisqa nom bermaydi).

## Xavfsizlik

- Barcha jadvallarda RLS yoqilgan; foydalanuvchi o‘z kreditini, rolini yoki tarifini o‘zgartira olmaydi (trigger).
- `spend` / `refund` funksiyalari faqat server (service role) uchun.
- Telegram login imzosi bot tokeni bilan HMAC orqali tekshiriladi, 24 soatdan eski bo‘lsa rad etiladi.
- Chatga yoki kodga yozilgan API kalitlarni **yangilab (rotate) qo‘ying**.

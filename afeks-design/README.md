# AFEKS Design

O‘zbek tilini tushunadigan AI studiya: **chat, rasm, motion video, prezentatsiya, manbali assignment, ovozli suhbat va ovoz klonlash** — bitta akkaunt va bitta tarixda.

Manzil: https://afekis.github.io/afeks-design/

## Nimalar bor

| Bo‘lim | Qanday ishlaydi |
|---|---|
| **Uslub** | Javoblar Claude kabi tabiiy: salomga qisqa javob, emoji ro‘yxatlarsiz. Fikrlash va qidiruv holatlari inglizcha (“Thinking…”, “Searching the web…”, “Thought for 4s”). Kutish paytida logo qayta chizilayotgandek animatsiya. Pro/Ultra’da murakkab savollarga 2–3 agent (Analyst, Expert, Critic) parallel ishlaydi. |
| **Modellar** | AFEKS 2.5 (Free), AFEKS 3.1 Pro (Pro), AFEKS 3.5 Pro (Ultra — avval reja, keyin javob). Har biri bir nechta modeldan iborat zanjir: biri uzilsa, keyingisi **to‘xtagan joydan** davom ettiradi. Foydalanuvchi faqat AFEKS nomlarini ko‘radi. |
| **Chat** | Claude uslubi: fikrlash jarayoni xira matnda ko‘rinadi, internetdan qidiruv tugmasi (Bing + Vikipediya, manba chiplari), mikrofon tili tanlovi, ovozli suhbat. |
| **Rasmlar** | Pinterest uslubidagi lenta: “Ilhom” (hammaning ochiq rasmlari) va “Mening rasmlarim”, lightbox, “shunga o‘xshash”, lentaga ulashish. Prezentatsiya va video rasmlari bu yerga tushmaydi. |
| **Video** | Boshlashdan oldin AI 3 ta aniqlashtiruvchi savol beradi. **Matnli (kinetik) motion** — rasmsiz, Claude motion uslubidagi tipografiya (sanagich, ro‘yxat, iqtibos, so‘zma-so‘z). **Rasmli motion**: AI ssenariy → har sahnaga AI rasm (yoki o‘zingiznikini yuklang) → diktor ovozi (klon ovoz ham) → brauzer kod orqali animatsiya qilib MP4/WebM yig‘adi (16:9, 9:16, 1:1). **AI video**: Colab → Hugging Face (fal-ai Wan 2.2) → OpenRouter (Seedance) → Pollinations. HF va OpenRouter kredit talab qiladi. |
| **Prezentatsiya** | Gamma kabi: slaydlar **ko‘z oldida** birma-bir paydo bo‘ladi, 40 ta tayyor shablon, 10 xil maket (muqova, kartalar, raqamlar, iqtibos, bosqichlar…), mavzuga mos AI rasmlar, “internetdan faktlar” va “kam ma’lum faktlar”, inline tahrir, **havola orqali ulashish** (`#/p/<id>`), to‘liq ekran taqdimot (Esc / “Chiqish” tugmasi), PDF, Motion video. |
| **Assignment** | TZ yuklash (.docx/.pdf/.txt) → izlanish → **reja (tahrirlab tasdiqlaysiz)** → har bo‘lim alohida, uzun va jonli tilda + mavzuga mos rasmlar → manbalar ro‘yxati → haqiqiy **Word (.docx)** (Times New Roman 14, 1.5 interval) yoki PDF. |
| **Ovoz** | Tezkor bo‘laklab o‘qish (birinchi gap darhol), 8 ta neyron ovoz, **ovoz klonlash** (Sozlamalar → Ovoz: 15 soniya yozib oling; Colab F5-TTS server kerak). Whisper STT til ko‘rsatmasi bilan. |
| **Kirish** | Google (GIS, Client ID), email kod (Brevo) yoki parol, **telefon raqam + Telegram orqali kod**, Telegram Login Widget. Birinchi kirishda “Promo-kodingiz bormi?” oynasi (o‘tkazib yuborish mumkin). |
| **Tariflar** | Free / Pro / Ultra oylik tariflar + **pay-as-you-go kredit paketlari**. Foydalanuvchi chek yuklaydi → admin “To‘lovlar” bo‘limida tasdiqlaydi → kredit/tarif avtomatik qo‘shiladi. |
| **Sozlamalar** | Claude kabi chap menyu: Umumiy, Model, Ovoz (+klon), Tarif va to‘lov, **Foydalanish limiti** (kunlik/daqiqalik progress), **Maxfiylik**, **Xavfsizlik**, Tugmalar. Sidebar pastida ism + Free/Pro/Ultra belgisi. |
| **Admin (alohida)** | Ilovadan ajratilgan, maxfiy havolali sahifa. Kirish: murakkab parol (PBKDF2) + Telegram’ga keladigan bir martalik kod, 12 soatlik sessiya. Foydalanuvchilar ro‘yxati (faollik, tarif, kredit, blok), **shaxsiy xabar va takliflar** (kimga, qachon, sayt oynasi va/yoki Telegram), reklama, to‘lovlar, promo-kodlar, narx/limit/paketlar, **API kalitlarni qo‘shish/almashtirish (Vault)**, yangi OpenAI-mos provayder, model zanjirlari va tekshiruv, muammolar, generatsiyalar, parol almashtirish. |
| **Reklama** | Free tarifda javob ostida ChatGPT’dagidek “Homiy” kartasi. Har foydalanuvchi har reklamani bir marta ko‘radi, karta 2–3 daqiqada o‘zi yo‘qoladi. Reklama bo‘lmasa — oddiy dizayn. |

## Tuzilma

```
afeks-design/
  index.html
  assets/
    config.js                      # FAQAT ommaviy Supabase URL, anon key, Google Client ID
    core.js shell.js app.js        # yadro, qobiq, router
    landing.js onboarding.js       # bosh sahifa, kirish, promo-kod oynasi
    chat.js images.js video.js motion.js slides.js templates.js assign.js settings.js admin.js
    style.css  brand/
  colab/afeks_voice_server.ipynb   # ovoz klonlash serveri (F5-TTS + cloudflared)
  supabase/
    migrations/001_init.sql 002_v2_features.sql
    functions/afeks/               # asosiy AI funksiya (chat, rasm, slaydlar, video, ovoz, izlanish)
    functions/afeks-auth/          # Google, email kod, telefon+Telegram kod, Telegram webhook
```

**Hech bir maxfiy kalit kodda yoki GitHub’da yo‘q.** Hammasi Supabase Vault / Secrets’da.

## O‘rnatish

1. Supabase SQL Editor’da `001_init.sql`, keyin `002_v2_features.sql`.
2. Funksiyalar: `afeks`, `afeks-auth` (`--no-verify-jwt`, ular o‘zi tekshiradi).
3. Kalitlar — Vault: `select vault.create_secret('<qiymat>', 'GROQ_API_KEY', 'AFEKS Design API kaliti');` (GROQ, GEMINI, POLLINATIONS, TELEGRAM_BOT_TOKEN, BREVO_API_KEY va h.k.).
4. **Google:** Google Cloud → OAuth client → *Authorized JavaScript origins* ga `https://afekis.github.io` qo‘shing; OAuth consent screen’ni **Publish** qiling (yoki test foydalanuvchilarni qo‘shing). Client **secret kerak emas** va hech qayerga yozilmaydi.
5. **Email kod:** Brevo → SMTP & API → API key (`xkeysib-…`) → Vault’da `BREVO_API_KEY`; Senders’da jo‘natuvchi emailni tasdiqlang va Admin → Sozlamalar → `mail_from` ga yozing. Kalit bo‘lmasa email + parol ishlaydi.
6. **Telefon:** kod @afeks_Authentication_bot orqali keladi (webhook sozlangan).
7. **Telegram widget:** @BotFather → `/setdomain` → `afekis.github.io`.
8. **Ovoz klonlash:** `colab/afeks_voice_server.ipynb` ni Colab’da (T4 GPU) ishga tushiring → chiqgan `https://…trycloudflare.com` ni Admin → Sozlamalar → `clone_url` ga qo‘ying.
9. Supabase → Authentication → URL Configuration → Site URL: `https://afekis.github.io/afeks-design/`.

## Kamchiliklar va cheklovlar (ochiq ro‘yxat)

- [ ] **Brevo kaliti yaroqsiz** (berilgan qiymat to‘liq API kalit emas). Email kod o‘rniga avtomatik parol bilan kirish ko‘rsatiladi.
- [ ] **Ovoz klonlash GPU server talab qiladi** (Colab). Colab o‘chsa URL o‘zgaradi. F5-TTS o‘zbek tilida o‘qitilmagan — tembr o‘xshaydi, talaffuz mukammal emas.
- [ ] **DuckDuckGo Supabase serverlaridan bloklangan** (202) — shuning uchun qidiruv Bing HTML + Vikipediya API orqali. Google Search grounding bepul kvotasi tugagan.
- [ ] **AFEKS 3.5 Pro’ning birinchi modeli ba’zan “high demand” (503)** qaytaradi — zanjir avtomatik keyingisiga o‘tadi.
- [ ] **Motion video real vaqtda yoziladi** (60 s video ≈ 60 s render). Chrome’da WebM, Safari’da MP4.
- [ ] **To‘lov qo‘lda tasdiqlanadi** (chek + admin). Keyingi qadam: Click / Payme avtomatik integratsiyasi.
- [ ] **Slayd rasmini qayta chizish** prezentatsiya yaratilganidan 40 daqiqa ichida ishlaydi (kredit suiste’molidan himoya).
- [ ] **Hugging Face FLUX (410), SambaNova, Mistral, OpenRouter (0 kredit)** hozir ishlamaydi — zanjirda o‘tkazib yuboriladi.
- [ ] Hisobni o‘chirish so‘rov orqali (admin qo‘lda o‘chiradi).
- [ ] **HF va OpenRouter video** hisobda kredit bo‘lmagani uchun hozir 402 qaytaradi; kredit qo‘shilsa avtomatik ishlaydi.
- [ ] Admin sahifaning manzili ommaviy repoda ko‘rinadi — himoya parol + Telegram kodiga tayanadi. Parolni admin paneldan almashtiring.
- [ ] Telegram xabarlari faqat telefon/Telegram orqali kirgan (bot bilan yozishgan) foydalanuvchilarga boradi.

## Xavfsizlik

- Barcha jadvallarda RLS; foydalanuvchi kredit/rol/tarifni o‘zgartira olmaydi (trigger). To‘lovni faqat admin `afeks_decide_payment` orqali tasdiqlaydi.
- Ichki qadamlar (slayd/sahna rasmi, assignment bo‘limi) faqat yaqinda boshlangan asosiy ish “chiptasi” bilan ishlaydi.
- Google id_token server’da tekshiriladi (aud = Client ID, iss, exp, email_verified). Telegram kodlari xeshlangan, 10 daqiqa amal qiladi, urinishlar cheklangan.
- Chatga yozilgan API kalitlar va OAuth client secret’ni **yangilab (rotate) qo‘ying**.

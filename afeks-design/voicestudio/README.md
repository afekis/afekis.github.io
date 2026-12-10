# AFEKS Ovoz studiyasi serveri (VoiceStudio / OmniVoice)

Ochiq kodli ElevenLabs muqobili: ovoz klonlash va matndan nutq. AFEKS Design'dagi **Ovoz studiyasi** shu server orqali klon ovozda gapiradi
(server ulanmasa — Colab F5-TTS zaxirasi, tayyor ovozlar esa doim Gemini orqali ishlaydi).

## Ishga tushirish
1. Docker Desktop (Windows/Mac) yoki Docker (Linux) o'rnating. NVIDIA GPU bo'lsa — tezroq (CPU'da ham ishlaydi, sekinroq).
2. Shu papkada `.env` fayl yarating (Linux/Mac'da `./start.sh` buni o'zi qiladi):
   ```
   OMNIVOICE_API_KEY=<uzun tasodifiy satr, kamida 32 belgi>
   ```
3. Ishga tushiring: Windows — `start-windows.bat`, Linux/Mac — `./start.sh`.
4. Birinchi ishga tushishda model yuklanadi (bir necha GB, 2–10 daqiqa).
5. Chiqqan `https://….trycloudflare.com` manzilini AFEKS admin → Sozlamalar → **Ovoz studiyasi serveri** maydoniga qo'ying.
6. `OMNIVOICE_API_KEY` qiymatini admin → API kalitlari bo'limiga **OMNIVOICE_API_KEY** nomi bilan qo'shing.

Tekshirish: `curl http://localhost:3900/health`. Web interfeys: http://localhost:3900 (kalit so'raydi).

## Eslatmalar
- 3900 port faqat kompyuteringizda ochiq (127.0.0.1); tashqariga faqat kalit bilan himoyalangan tunnel chiqadi.
- trycloudflare manzili qayta ishga tushganda o'zgaradi — yangisini admin panelga qo'ying. Doimiy ishlashi uchun VPS yoki GPU serverda ishga tushiring.
- Ovoz klonlash faqat ovoz egasining roziligi bilan. AFEKS foydalanuvchidan rozilik belgisini oladi.

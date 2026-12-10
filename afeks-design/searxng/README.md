# AFEKS Search — o'z SearXNG serveringiz

SearXNG — Google, Bing, DuckDuckGo va Vikipediya natijalarini bir joyga yig'adigan bepul, cheksiz metaqidiruv.
AFEKS Design uni chat qidiruvi, tezkor izlanish va prezentatsiya rasmlari uchun ishlatadi.

## Qidiruv vazifalari taqsimoti
| Vazifa | Asosiy | Zaxira |
|---|---|---|
| Study, Assignment, prezentatsiya faktlari (tekshirilgan izlanish) | Tavily — eng muhim 2 so'rov | SearXNG → Brave → Bing |
| Chat va tezkor izlanish | SearXNG | Brave → Bing |
| Slayd va motion rasmlari | Pexels / Unsplash / Commons / Openverse | SearXNG rasmlari |
| Ensiklopedik asos | Vikipediya (uz/ru/en) | — |

Tavily oyiga ~1000 kredit beradi, shuning uchun faqat eng muhim joyda ishlatiladi; tugasa avtomatik SearXNG ga o'tadi.

## Ishga tushirish (kompyuter yoki VPS, Docker kerak)
1. Docker Desktop (Windows/Mac) yoki Docker (Linux) o'rnating.
2. Shu papkada `.env` fayl yarating (Linux/Mac'da `./start.sh` buni o'zi qiladi):
   ```
   SEARXNG_SECRET=<uzun tasodifiy satr>
   SEARX_KEY=<boshqa uzun tasodifiy satr>
   ```
3. Ishga tushiring: Windows — `start-windows.bat`, Linux/Mac — `./start.sh`.
4. Chiqqan `https://….trycloudflare.com` manzilini AFEKS admin → Sozlamalar → **SearXNG qidiruv serveri** maydoniga qo'ying.
5. `SEARX_KEY` qiymatini admin → API kalitlari bo'limiga `SEARX_KEY` nomi bilan qo'shing.

Tekshirish: `curl -H "X-Searx-Key: $SEARX_KEY" "http://localhost:8080/search?q=test&format=json"` — JSON qaytishi kerak.

Eslatma: trycloudflare manzili kompyuter qayta yoqilganda o'zgaradi — yangi manzilni admin panelga qayta qo'ying.
Doimiy manzil uchun VPS'da ishga tushiring yoki Cloudflare'dagi nomlangan tunneldan foydalaning.

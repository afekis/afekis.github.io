@echo off
REM AFEKS SearXNG — Windows uchun ishga tushirish (Docker Desktop o'rnatilgan bo'lishi kerak)
cd /d %~dp0
if not exist .env (
  echo .env topilmadi. README dagi 2-qadamni bajaring.
  pause
  exit /b 1
)
docker compose up -d
timeout /t 8 >nul
echo.
echo Tashqi manzil (admin paneldagi "SearXNG qidiruv serveri" maydoniga qo'ying):
docker compose logs tunnel | findstr trycloudflare.com
pause

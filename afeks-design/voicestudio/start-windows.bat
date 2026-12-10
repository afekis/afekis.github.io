@echo off
REM AFEKS Ovoz studiyasi serveri — Windows (Docker Desktop kerak)
cd /d %~dp0
if not exist .env (
  echo .env topilmadi. README dagi 2-qadamni bajaring.
  pause
  exit /b 1
)
nvidia-smi >nul 2>&1
if %errorlevel%==0 (
  docker compose -f docker-compose.yml -f docker-compose.gpu.yml up -d
) else (
  docker compose up -d
)
echo Model birinchi marta yuklanmoqda, 2-5 daqiqa kuting...
timeout /t 15 >nul
echo.
echo Tashqi manzil (admin paneldagi "Ovoz studiyasi serveri" maydoniga qo'ying):
docker compose logs tunnel | findstr trycloudflare.com
pause

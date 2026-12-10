@echo off
REM AFEKS serverlar to'plami — Windows (Docker Desktop kerak). Render bilan: start-windows.bat render
cd /d %~dp0
if not exist .env (
  powershell -NoProfile -Command "$g={-join((48..57)+(65..90)+(97..122)|Get-Random -Count 40|%%{[char]$_})}; \"SEARXNG_SECRET=$(&$g)`nSEARX_KEY=$(&$g)`nOMNIVOICE_API_KEY=$(&$g)`nRENDER_KEY=$(&$g)\" | Set-Content -Encoding ascii .env"
  echo .env yaratildi. Undagi SEARX_KEY, OMNIVOICE_API_KEY, RENDER_KEY ni AFEKS admin - API kalitlariga shu nomlar bilan qo'shing.
)
set FILES=-f docker-compose.yml
nvidia-smi >nul 2>&1 && set FILES=-f docker-compose.yml -f docker-compose.gpu.yml
set PROFILE=
if "%1"=="render" set PROFILE=--profile render
docker compose %FILES% %PROFILE% up -d --build
echo VoiceStudio modeli birinchi marta 2-10 daqiqa yuklanadi...
timeout /t 15 >nul
echo.
echo AFEKS admin - Sozlamalar maydonlariga qo'ying:
echo [SearXNG qidiruv serveri]
docker compose %FILES% %PROFILE% logs tunnel-search | findstr trycloudflare.com
echo [Ovoz studiyasi serveri]
docker compose %FILES% %PROFILE% logs tunnel-voice | findstr trycloudflare.com
if "%1"=="render" (
  echo [Motion render serveri]
  docker compose %FILES% %PROFILE% logs tunnel-render | findstr trycloudflare.com
)
pause

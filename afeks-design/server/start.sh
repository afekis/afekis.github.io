#!/usr/bin/env bash
# AFEKS serverlar to'plami — Linux/Mac. Render serveri bilan: ./start.sh render
set -e
cd "$(dirname "$0")"
gen() { openssl rand -base64 36 | tr -d '/+=' | cut -c1-40; }
if [ ! -f .env ]; then
  printf 'SEARXNG_SECRET=%s\nSEARX_KEY=%s\nOMNIVOICE_API_KEY=%s\nRENDER_KEY=%s\n' "$(gen)" "$(gen)" "$(gen)" "$(gen)" > .env
  chmod 600 .env
  echo ".env yaratildi. Undagi SEARX_KEY, OMNIVOICE_API_KEY, RENDER_KEY ni AFEKS admin → API kalitlariga shu nomlar bilan qo'shing."
fi
FILES="-f docker-compose.yml"
command -v nvidia-smi >/dev/null 2>&1 && FILES="$FILES -f docker-compose.gpu.yml"
PROFILE=""; [ "$1" = "render" ] && PROFILE="--profile render"
docker compose $FILES $PROFILE up -d --build
echo "Ishga tushmoqda (VoiceStudio modeli birinchi marta 2-10 daqiqa yuklanadi)..."; sleep 15
url() { docker compose $FILES $PROFILE logs "$1" 2>&1 | grep -o 'https://[a-z0-9-]*\.trycloudflare\.com' | tail -1; }
echo
echo "AFEKS admin → Sozlamalar maydonlariga qo'ying:"
echo "  SearXNG qidiruv serveri      : $(url tunnel-search)"
echo "  Ovoz studiyasi serveri       : $(url tunnel-voice)"
[ -n "$PROFILE" ] && echo "  Motion render serveri        : $(url tunnel-render)"

#!/usr/bin/env bash
# AFEKS Ovoz studiyasi serveri — Linux/Mac
set -e
cd "$(dirname "$0")"
if [ ! -f .env ]; then
  printf 'OMNIVOICE_API_KEY=%s\n' "$(openssl rand -base64 33 | tr -d '/+=')" > .env
  chmod 600 .env
  echo ".env yaratildi. OMNIVOICE_API_KEY qiymatini AFEKS admin → API kalitlariga shu nom bilan qo'shing."
fi
if command -v nvidia-smi >/dev/null 2>&1; then docker compose -f docker-compose.yml -f docker-compose.gpu.yml up -d; else docker compose up -d; fi
echo "Model yuklanmoqda (2-5 daqiqa)..."; sleep 15
echo "Tashqi manzil:"; docker compose logs tunnel 2>&1 | grep -o 'https://[a-z0-9-]*\.trycloudflare\.com' | tail -1

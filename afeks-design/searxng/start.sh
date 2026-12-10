#!/usr/bin/env bash
# AFEKS SearXNG — Linux/Mac uchun ishga tushirish
set -e
cd "$(dirname "$0")"
if [ ! -f .env ]; then
  printf 'SEARXNG_SECRET=%s\nSEARX_KEY=%s\n' "$(openssl rand -hex 32)" "$(openssl rand -hex 24)" > .env
  chmod 600 .env
  echo ".env yaratildi. SEARX_KEY qiymatini admin paneldagi API kalitlariga SEARX_KEY nomi bilan qo'shing:"
  grep SEARX_KEY .env
fi
docker compose up -d
sleep 8
echo "Tashqi manzil:"; docker compose logs tunnel 2>&1 | grep -o 'https://[a-z0-9-]*\.trycloudflare\.com' | tail -1

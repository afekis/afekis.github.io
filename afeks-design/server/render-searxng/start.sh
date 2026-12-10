#!/bin/sh
# Caddy (himoya) fonda, SearXNG asosiy jarayon sifatida.
set -e
if [ -z "$SEARX_KEY" ] || [ ${#SEARX_KEY} -lt 16 ]; then
  echo "XATO: SEARX_KEY o'rnatilmagan yoki juda qisqa (kamida 16 belgi)" >&2
  exit 1
fi
caddy run --config /etc/afeks/Caddyfile --adapter caddyfile &
for ep in /usr/local/searxng/entrypoint.sh /usr/local/searxng/dockerfiles/docker-entrypoint.sh /usr/local/searxng/container/entrypoint.sh; do
  if [ -x "$ep" ]; then exec "$ep" "$@"; fi
done
echo "XATO: SearXNG ishga tushirish skripti topilmadi" >&2
ls -la /usr/local/searxng >&2 || true
exit 1

# AFEKS — SearXNG Render.com uchun: bitta konteynerda SearXNG (ichki 127.0.0.1:8081) + Caddy kalit himoyasi ($PORT).
# Render: Docker runtime, Dockerfile = afeks-design/server/render-searxng/Dockerfile, context = afeks-design/server
FROM caddy:2-alpine AS caddy

FROM searxng/searxng:latest
USER root
COPY --from=caddy /usr/bin/caddy /usr/local/bin/caddy
COPY searxng/settings.yml /etc/searxng/settings.yml
COPY render-searxng/Caddyfile /etc/afeks/Caddyfile
COPY render-searxng/start.sh /usr/local/bin/afeks-start.sh
RUN chmod 0755 /usr/local/bin/afeks-start.sh /usr/local/bin/caddy && chmod 0644 /etc/searxng/settings.yml /etc/afeks/Caddyfile \
 && (chown -R searxng:searxng /etc/searxng 2>/dev/null || true)
# SearXNG faqat ichkarida tinglaydi (yangi obraz: Granian, eski obraz: uWSGI)
ENV GRANIAN_HOST=127.0.0.1 GRANIAN_PORT=8081 BIND_ADDRESS=127.0.0.1:8081 SEARXNG_BASE_URL=http://localhost/ \
    XDG_DATA_HOME=/tmp XDG_CONFIG_HOME=/tmp/caddy-config
ENTRYPOINT ["/usr/local/bin/afeks-start.sh"]

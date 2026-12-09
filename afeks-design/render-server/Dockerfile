# AFEKS Design render serveri — Hugging Face Space (Docker SDK) yoki istalgan VPS uchun.
# Remotion (Node + Chromium), Blender (bpy), Python (MoviePy + Matplotlib) bitta konteynerda.
FROM python:3.13-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
      ffmpeg curl ca-certificates gnupg fonts-inter fonts-dejavu-core \
      libgl1 libegl1 libxrender1 libxi6 libxkbcommon0 libsm6 libxfixes3 libxxf86vm1 libgomp1 \
      libnss3 libatk1.0-0 libatk-bridge2.0-0 libcups2 libdrm2 libgbm1 libasound2 libpango-1.0-0 libcairo2 \
    && curl -fsSL https://deb.nodesource.com/setup_22.x | bash - \
    && apt-get install -y --no-install-recommends nodejs \
    && rm -rf /var/lib/apt/lists/*

RUN useradd -m -u 1000 user
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY remotion/package.json remotion/package-lock.json* remotion/
RUN cd remotion && npm ci --no-audit --no-fund || npm install --no-audit --no-fund
COPY . .
RUN cd remotion && npx remotion browser ensure && chown -R user:user /app

USER user
ENV PORT=7860 MAX_SECONDS=180 AFEKS_FONT=/usr/share/fonts/opentype/inter/Inter-Regular.otf AFEKS_FONT_BOLD=/usr/share/fonts/opentype/inter/Inter-Bold.otf
EXPOSE 7860
CMD ["python", "server.py"]

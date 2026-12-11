// Motion video dvigateli (kod orqali): canvas + rasmlar + matn animatsiyasi + AI ovoz → MP4/WebM
import { synthBuffer, speech } from "./core.js";

export const ASPECTS = { "16:9": [1280, 720], "9:16": [720, 1280], "1:1": [1080, 1080] };

function loadImg(url) {
  return new Promise((res) => {
    if (!url) return res(null);
    const im = new Image();
    im.crossOrigin = "anonymous";
    im.onload = () => res(im);
    im.onerror = () => res(null);
    im.src = url;
  });
}

/** Sahnalar ovozini parallel (3 tadan) tayyorlaydi. Limit/kvota xatosi kelsa — qolganlarini so'ramaydi (render qotib qolmasin). */
export async function synthAll(ac, texts, voice, onStep = () => {}) {
  const out = new Array(texts.length).fill(null);
  let stop = false, missed = 0, done = 0, reason = "";
  let next = 0;
  const worker = async () => {
    while (next < texts.length) {
      const i = next++;
      const t = texts[i];
      if (!t) { done++; continue; }
      if (stop) { missed++; done++; onStep(done, texts.length); continue; }
      try { out[i] = await synthBuffer(ac, speech.clean(t), voice); }
      catch (e) {
        missed++;
        const m = String(e?.message ?? e);
        if (/limit|kvota|quota|429|ishlamadi|tts_off|band/i.test(m) || missed >= 2) { stop = true; reason = m; }
      }
      done++; onStep(done, texts.length);
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  return { bufs: out, missed, stopped: stop, reason };
}

/** Diktor yo'lagini bitta stereo 48 kHz buferga yig'adi: kompressor + baland va bir xil ovoz (≈ −16 LUFS), cho'qqilar yumshoq cheklanadi. */
export async function mixNarration(bufs, at, total, SR = 48000, rates = null) {
  const off = new OfflineAudioContext(2, Math.ceil((total + 0.2) * SR), SR);
  const comp = off.createDynamicsCompressor();
  comp.threshold.value = -24; comp.knee.value = 10; comp.ratio.value = 3.5; comp.attack.value = 0.004; comp.release.value = 0.22;
  const hp = off.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 70; // past g'uvillashni olib tashlaydi
  const pres = off.createBiquadFilter(); pres.type = "peaking"; pres.frequency.value = 3200; pres.Q.value = 0.9; pres.gain.value = 2.5; // nutq tiniqligi
  hp.connect(pres); pres.connect(comp); comp.connect(off.destination);
  bufs.forEach((b, i) => {
    if (!b) return;
    // har bir sahna ovozi alohida tekislanadi — biri baland, biri past bo'lmasin
    let sum = 0, n = 0; const d = b.getChannelData(0);
    for (let k = 0; k < d.length; k += 4) { const x = d[k]; if (Math.abs(x) > 0.01) { sum += x * x; n++; } }
    const rms = n ? Math.sqrt(sum / n) : 0.1;
    const g = off.createGain(); g.gain.value = Math.min(6, 0.16 / Math.max(rms, 0.005));
    const src = off.createBufferSource(); src.buffer = b; if (rates?.[i]) src.playbackRate.value = rates[i]; src.connect(g); g.connect(hp); src.start(Math.max(0, at[i]));
  });
  const out = await off.startRendering();
  // yakuniy balandlik: nutqli qismlar RMS ≈ 0.17 (−15.4 dBFS), cho'qqi ≤ −1 dBFS (yumshoq limiter)
  let sum = 0, n = 0;
  for (let c = 0; c < out.numberOfChannels; c++) { const d = out.getChannelData(c); for (let k = 0; k < d.length; k += 3) { const x = d[k]; if (Math.abs(x) > 0.01) { sum += x * x; n++; } } }
  const gain = n ? Math.min(8, 0.17 / Math.sqrt(sum / n)) : 1;
  const ceil = 0.89, knee = 0.7;
  for (let c = 0; c < out.numberOfChannels; c++) {
    const d = out.getChannelData(c);
    for (let k = 0; k < d.length; k++) {
      let y = d[k] * gain; const a = Math.abs(y);
      if (a > knee) y = Math.sign(y) * (knee + (ceil - knee) * Math.tanh((a - knee) / (ceil - knee)));
      d[k] = y;
    }
  }
  return out;
}

const yieldNow = () => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = () => r(); c.port2.postMessage(0); });

/** Kadrma-kadr kodlash: VideoEncoder (H.264) + AudioEncoder (AAC/Opus) → MP4. Real vaqtga bog'liq emas. */
export async function encodeOffline({ canvas, W, H, total, drawAt, mix, onProgress, fps = 30 }) {
  if (typeof VideoEncoder === "undefined" || typeof VideoFrame === "undefined") throw new Error("WebCodecs yo'q");
  const { Muxer, ArrayBufferTarget } = await import("./vendor/mp4-muxer.js");
  let vcfg = null;
  for (const codec of ["avc1.640028", "avc1.4d0028", "avc1.42002a", "avc1.42001f"]) {
    const c = { codec, width: W, height: H, bitrate: 7_000_000, framerate: fps, avc: { format: "avc" } };
    try { if ((await VideoEncoder.isConfigSupported(c)).supported) { vcfg = c; break; } } catch {}
  }
  if (!vcfg) throw new Error("H.264 kodlovchi yo'q");
  const SR = mix?.sampleRate ?? 48000;
  let acfg = null, acodec = null;
  if (mix && typeof AudioEncoder !== "undefined") {
    for (const [codec, mc] of [["mp4a.40.2", "aac"], ["opus", "opus"]]) {
      const c = { codec, sampleRate: SR, numberOfChannels: 2, bitrate: 160_000 };
      try { if ((await AudioEncoder.isConfigSupported(c)).supported) { acfg = c; acodec = mc; break; } } catch {}
    }
    if (!acfg) throw new Error("audio kodlovchi yo'q");
  }
  const target = new ArrayBufferTarget();
  const muxer = new Muxer({ target, fastStart: "in-memory", firstTimestampBehavior: "offset",
    video: { codec: "avc", width: W, height: H, frameRate: fps },
    ...(acfg ? { audio: { codec: acodec, numberOfChannels: 2, sampleRate: SR } } : {}) });
  let err = null;
  const ve = new VideoEncoder({ output: (ch, meta) => muxer.addVideoChunk(ch, meta), error: (e) => (err = e) });
  ve.configure(vcfg);
  let ae = null;
  if (acfg) {
    ae = new AudioEncoder({ output: (ch, meta) => muxer.addAudioChunk(ch, meta), error: (e) => (err = e) });
    ae.configure(acfg);
    const frames = Math.min(mix.length, Math.ceil(total * SR)), step = 4800;
    const L = mix.getChannelData(0), R = mix.numberOfChannels > 1 ? mix.getChannelData(1) : L;
    for (let o = 0; o < frames; o += step) {
      const n = Math.min(step, frames - o), data = new Float32Array(n * 2);
      data.set(L.subarray(o, o + n), 0); data.set(R.subarray(o, o + n), n);
      const ad = new AudioData({ format: "f32-planar", sampleRate: SR, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round((o / SR) * 1e6), data });
      ae.encode(ad); ad.close();
      if (err) throw err;
    }
  }
  const N = Math.round(total * fps), dur = Math.round(1e6 / fps);
  for (let f = 0; f < N; f++) {
    drawAt(f / fps);
    const vf = new VideoFrame(canvas, { timestamp: Math.round((f * 1e6) / fps), duration: dur });
    ve.encode(vf, { keyFrame: f % (fps * 2) === 0 }); vf.close();
    if (err) throw err;
    while (ve.encodeQueueSize > 6) await new Promise((r) => setTimeout(r, 4));
    if (f % 10 === 0) { onProgress(0.35 + 0.63 * (f / N), `Render: ${Math.round(f / fps)}/${Math.round(total)} s`); await yieldNow(); }
  }
  await ve.flush(); if (ae) await ae.flush();
  if (err) throw err;
  muxer.finalize();
  return { blob: new Blob([target.buffer], { type: "video/mp4" }), ext: "mp4" };
}

function wrapText(ctx, text, maxW) {
  const words = String(text ?? "").split(/\s+/).filter(Boolean);
  const lines = [];
  let line = "";
  for (const w of words) {
    const t = line ? line + " " + w : w;
    if (ctx.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t;
  }
  if (line) lines.push(line);
  return lines;
}
const ease = (x) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);
const easeIO = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

/**
 * scenes: [{title, text, narration, image, animation, duration}]
 * theme: {bg, fg, accent, font}
 */
export async function renderMotion({ scenes, theme = {}, aspect = "16:9", withVoice = true, voice, canvas, onProgress = () => {}, brand = "AFEKS Design" }) {
  const [W, H] = ASPECTS[aspect] ?? ASPECTS["16:9"];
  canvas.width = W; canvas.height = H;
  const portrait = H > W;
  const bg = theme.bg ?? "#0B0F0D", fg = theme.fg ?? "#FFFFFF", accent = theme.accent ?? "#2BD563";
  const font = theme.font ?? "Lexend";
  const dac = new AudioContext(); // faqat ovozni dekodlash uchun
  onProgress(0.02, "Rasmlar yuklanmoqda…");
  const imgs = await Promise.all(scenes.map((s) => loadImg(s.image)));
  let audios = scenes.map(() => null), voiceMissed = 0, voiceNote = "";
  if (withVoice) {
    onProgress(0.05, "Diktor ovozi tayyorlanmoqda…");
    const r = await synthAll(dac, scenes.map((sc) => sc.narration || sc.text || ""), voice, (k, n) => onProgress(0.05 + (k / n) * 0.25, `Diktor ovozi: ${k}/${n}`));
    audios = r.bufs; voiceMissed = r.missed;
    if (r.stopped) voiceNote = "AI ovoz limiti hozircha tugagan — video qolgan qismi ovozsiz yig‘ildi.";
    else if (r.missed) voiceNote = `${r.missed} ta sahnaga ovoz tayyorlanmadi — ular ovozsiz.`;
  } else onProgress(0.1, "Tayyorlanmoqda…");
  dac.close().catch(() => {});
  // Davomiylik: ovoz hech qachon tezlashtirilmaydi — sahna nutqqa moslanadi (uzun sukunat ham, shoshilinch nutq ham yo'q)
  const LEAD = 0.35, TAIL = 0.6, XF = 0.45;
  const want = scenes.map((s) => Number(s.duration) > 0 ? Number(s.duration) : String(s.narration || s.text || s.title).split(/\s+/).length / 2.6 + 1.6);
  const durs = scenes.map((s, i) => Math.max(3, audios[i] ? audios[i].duration + LEAD + TAIL : want[i]));
  // Aniq davomiylik so'ralgan bo'lsa (TZ-07) va nutq qisqaroq chiqsa — qolgan vaqt sahnalarga teng taqsimlanadi
  if (scenes.every((s) => Number(s.duration) > 0)) {
    const target = want.reduce((a, b) => a + b, 0), cur = durs.reduce((a, b) => a + b, 0);
    if (cur < target) durs.forEach((_, i) => (durs[i] += (target - cur) / durs.length));
  }
  const starts = durs.map((_, i) => durs.slice(0, i).reduce((a, b) => a + b, 0));
  const total = durs.reduce((a, b) => a + b, 0);
  const ctx = canvas.getContext("2d");
  try { await Promise.all([`700 68px "${font}"`, `800 96px "${font}"`, "400 30px Inter", "600 20px Lexend"].map((f) => document.fonts.load(f))); } catch {}
  onProgress(0.3, "Ovoz balandligi tekislanmoqda…");
  const mix = audios.some(Boolean) ? await mixNarration(audios, starts.map((x) => x + LEAD), total) : null;

  const drawImage = (im, anim, p, area, alpha = 1) => {
    if (!im) return;
    let scale = 1.06, dx = 0, dy = 0;
    if (anim === "zoom-in" || anim === "kinetic") scale = 1 + 0.12 * p;
    else if (anim === "zoom-out") scale = 1.14 - 0.12 * p;
    else if (anim === "pan-left") dx = 50 - 100 * p;
    else if (anim === "pan-right") dx = -50 + 100 * p;
    else if (anim === "slide-up") dy = 30 - 60 * p;
    const r = Math.max(area.w / im.width, area.h / im.height) * scale;
    const iw = im.width * r, ih = im.height * r;
    ctx.save(); ctx.beginPath();
    if (area.r) { ctx.roundRect(area.x, area.y, area.w, area.h, area.r); } else ctx.rect(area.x, area.y, area.w, area.h);
    ctx.clip(); ctx.globalAlpha = alpha;
    ctx.drawImage(im, area.x + (area.w - iw) / 2 + dx, area.y + (area.h - ih) / 2 + dy, iw, ih);
    ctx.restore(); ctx.globalAlpha = 1;
  };

  // ------------- Matnli (HTML/kinetik tipografiya) sahnalar — rasmsiz, Claude motion uslubida
  const center = (txt, y, size, color, weight = 700, alpha = 1, fontName = font) => {
    ctx.font = `${weight} ${size}px "${fontName}", Lexend, Inter, sans-serif`; ctx.fillStyle = color; ctx.globalAlpha = alpha;
    ctx.textAlign = "center"; ctx.fillText(txt, W / 2, y); ctx.textAlign = "left"; ctx.globalAlpha = 1;
  };
  const drawBg = (i, tt) => {
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    const blobs = [[0.2, 0.3, accent], [0.8, 0.7, fg], [0.6, 0.15, accent]];
    blobs.forEach(([bx, by, c], k) => {
      const x = W * (bx + 0.06 * Math.sin(tt * 0.6 + k * 2 + i)), y = H * (by + 0.06 * Math.cos(tt * 0.5 + k));
      const r = Math.max(W, H) * (0.35 + 0.05 * Math.sin(tt + k));
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, c + (k === 1 ? "14" : "33")); g.addColorStop(1, c + "00");
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    });
    ctx.strokeStyle = fg + "0D"; ctx.lineWidth = 1;
    for (let x = (tt * 12) % 80; x < W; x += 80) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
    for (let y = 0; y < H; y += 80) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
  };
  const drawText = (i, t) => {
    const s = scenes[i], d = durs[i];
    const tt = durs.slice(0, i).reduce((a, b) => a + b, 0) + t;
    drawBg(i, tt);
    const big = portrait ? 92 : 96, mid = portrait ? 40 : 34;
    const maxW = W - (portrait ? 110 : 220);
    ctx.font = `800 ${big}px "${font}", Lexend, sans-serif`;
    const v = s.visual;
    const chart = s.chart && Array.isArray(s.chart.values) && s.chart.values.length ? s.chart : null;
    if (v === "chart" && chart) {
      center(s.title ?? "", portrait ? H * 0.16 : H * 0.14, mid * 1.4, fg, 800, ease(t / 0.4));
      const vals = chart.values.slice(0, 8).map(Number), labels = (chart.labels ?? []).slice(0, vals.length).map(String);
      const mx = Math.max(...vals, 1), n = vals.length;
      const cw = Math.min(maxW, 980), ch = H * (portrait ? 0.42 : 0.5), x0 = (W - cw) / 2, y0 = H * (portrait ? 0.72 : 0.8);
      const bw = cw / n * 0.6;
      ctx.textAlign = "center";
      vals.forEach((val, k) => {
        const g = easeIO(Math.max(0, Math.min(1, (t - 0.3 - k * 0.12) / Math.max(0.6, d * 0.45))));
        const bh = (val / mx) * ch * g, bx = x0 + (cw / n) * (k + 0.5) - bw / 2;
        ctx.fillStyle = accent; ctx.globalAlpha = 0.55 + 0.45 * ((k + 1) / n);
        ctx.fillRect(bx, y0 - bh, bw, bh); ctx.globalAlpha = 1;
        ctx.fillStyle = fg; ctx.font = `700 ${mid * 0.8}px "${font}", Lexend, sans-serif`;
        if (g > 0.6) ctx.fillText(String(val), bx + bw / 2, y0 - bh - 12);
        ctx.fillStyle = fg + "B3"; ctx.font = `500 ${mid * 0.62}px "${font}", Lexend, sans-serif`;
        ctx.fillText((labels[k] ?? "").slice(0, 14), bx + bw / 2, y0 + mid * 0.9);
      });
      ctx.fillStyle = fg + "33"; ctx.fillRect(x0, y0, cw, 2);
    } else if (v === "counter") {
      const target = String(s.number ?? s.title ?? "");
      const m = target.match(/([\d.,]+)/);
      const n = m ? parseFloat(m[1].replace(",", ".")) : 0;
      const cur = m ? target.replace(m[1], (n * easeIO(Math.min(1, t / (d * 0.6)))).toFixed(m[1].includes(".") || m[1].includes(",") ? 1 : 0)) : target;
      center(cur, H * 0.47, big * 1.9, accent, 800, ease(t / 0.4));
      ctx.font = `700 ${mid * 1.3}px "${font}", Lexend, sans-serif`;
      wrapText(ctx, s.title, maxW).slice(0, 2).forEach((l, k) => center(l, H * 0.47 + big * 0.9 + k * mid * 1.6, mid * 1.3, fg, 700, ease((t - 0.5) / 0.5)));
      if (s.text) center(s.text.slice(0, 90), H * 0.47 + big * 0.9 + mid * 3.6, mid * 0.8, fg + "B3", 400, ease((t - 0.9) / 0.5));
    } else if (v === "list") {
      center(s.title ?? "", portrait ? H * 0.22 : H * 0.2, mid * 1.6, fg, 800, ease(t / 0.4));
      const items = String(s.text ?? "").split(/\s*[·•;|]\s*/).filter(Boolean).slice(0, 4);
      items.forEach((it, k) => {
        const a = ease((t - 0.5 - k * 0.45) / 0.4);
        const y = (portrait ? H * 0.36 : H * 0.36) + k * (portrait ? 150 : 110);
        const x0 = W / 2 - Math.min(maxW, 820) / 2;
        ctx.globalAlpha = a;
        ctx.fillStyle = accent; ctx.beginPath(); ctx.roundRect(x0 - 30 * (1 - a), y, 64, 64, 18); ctx.fill();
        ctx.fillStyle = bg; ctx.font = `800 30px Lexend, sans-serif`; ctx.textAlign = "center"; ctx.fillText(String(k + 1), x0 + 32 - 30 * (1 - a), y + 43); ctx.textAlign = "left";
        ctx.fillStyle = fg; ctx.font = `600 ${mid}px Inter, sans-serif`;
        wrapText(ctx, it, Math.min(maxW, 820) - 100).slice(0, 2).forEach((l, j) => ctx.fillText(l, x0 + 90 - 30 * (1 - a), y + 42 + j * mid * 1.2));
        ctx.globalAlpha = 1;
      });
    } else if (v === "quote") {
      center("“", H * 0.36, big * 2.4, accent, 800, ease(t / 0.4), "Georgia");
      ctx.font = `600 ${mid * 1.5}px "${font}", Georgia, serif`;
      const full = String(s.text || s.title || "");
      const shown = full.slice(0, Math.floor(full.length * Math.min(1, t / (d * 0.55))));
      wrapText(ctx, shown, maxW * 0.85).slice(0, 5).forEach((l, k) => center(l, H * 0.44 + k * mid * 2, mid * 1.5, fg, 600));
      if (s.title && s.text) center("— " + s.title, H * 0.82, mid * 0.9, accent, 600, ease((t - d * 0.6) / 0.5));
    } else if (v === "logo") {
      const r = Math.min(W, H) * 0.12, a = ease(t / 1.1);
      ctx.strokeStyle = accent; ctx.lineWidth = 12; ctx.lineCap = "round";
      ctx.beginPath(); ctx.arc(W / 2, H * 0.38, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * a); ctx.stroke();
      center(brand.split(" ")[0], H * 0.38 + 22, 64, fg, 800, ease((t - 0.6) / 0.4));
      ctx.font = `800 ${big * 0.8}px "${font}", Lexend, sans-serif`;
      wrapText(ctx, s.title ?? "", maxW).slice(0, 2).forEach((l, k) => center(l, H * 0.62 + k * big * 0.9, big * 0.8, fg, 800, ease((t - 0.9) / 0.4)));
      if (s.text) center(s.text.slice(0, 80), H * 0.62 + big * 1.9, mid, accent, 600, ease((t - 1.3) / 0.4));
    } else if (v === "morph") {
      // Shakl morfi (Blender shape keys'ning brauzer varianti): doira → kvadrat → to'lqinli gul → doira
      const R = Math.min(W, H) * 0.17, cx = W / 2, cy = H * 0.38, q = Math.min(1, t / d);
      const bump = (a, b) => Math.max(0, Math.min(1, (q - a) / (b - a)));
      const sq = bump(0.12, 0.38) * (1 - bump(0.45, 0.58)), wv = bump(0.5, 0.75) * (1 - 0.75 * bump(0.85, 1));
      const rot = q * Math.PI * 1.2;
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(rot);
      ctx.beginPath();
      for (let k = 0; k <= 180; k++) {
        const th = (k / 180) * Math.PI * 2;
        const square = 1 / Math.max(Math.abs(Math.cos(th)), Math.abs(Math.sin(th)));
        const r = R * (1 + sq * (square * 0.86 - 1)) * (1 + wv * 0.18 * Math.sin(6 * th));
        const x = Math.cos(th) * r, y = Math.sin(th) * r;
        k ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      }
      ctx.closePath();
      const gr = ctx.createRadialGradient(-R * 0.35, -R * 0.4, R * 0.1, 0, 0, R * 1.3);
      gr.addColorStop(0, "rgba(255,255,255,0.55)"); gr.addColorStop(0.25, accent); gr.addColorStop(1, "rgba(0,0,0,0.35)");
      ctx.globalAlpha = ease(t / 0.5);
      ctx.fillStyle = accent; ctx.fill(); ctx.fillStyle = gr; ctx.fill();
      ctx.restore(); ctx.globalAlpha = 1;
      ctx.font = `800 ${big * 0.85}px "${font}", Lexend, sans-serif`;
      wrapText(ctx, s.title ?? "", maxW).slice(0, 2).forEach((l, k) => center(l, H * 0.7 + k * big * 0.95, big * 0.85, fg, 800, ease((t - 0.4) / 0.4)));
      if (s.text) center(String(s.text).slice(0, 90), H * 0.7 + big * 2, mid, accent, 600, ease((t - 0.8) / 0.4));
    } else {
      // kinetic / split-words / wave — so'zlar birma-bir sakrab chiqadi
      const words = String(s.title ?? "").split(/\s+/).filter(Boolean);
      ctx.font = `800 ${big}px "${font}", Lexend, sans-serif`;
      const lines = wrapText(ctx, words.join(" "), maxW).slice(0, 4);
      let wi = 0;
      const y0 = H * 0.5 - (lines.length - 1) * big * 0.55;
      lines.forEach((line, li) => {
        const lw = ctx.measureText(line).width;
        let x = W / 2 - lw / 2;
        for (const w of line.split(" ")) {
          const a = ease((t - 0.15 - wi * 0.14) / 0.35);
          const sc = 0.6 + 0.4 * a;
          const wy = y0 + li * big * 1.1 + (v === "wave" ? Math.sin(tt * 3 + wi) * 10 : v === "split-words" ? -60 * (1 - a) : 30 * (1 - a));
          ctx.save(); ctx.globalAlpha = a; ctx.translate(x, wy); ctx.scale(sc, sc);
          ctx.fillStyle = v === "split-words" && wi % 2 ? accent : (wi === words.length - 1 ? accent : fg);
          ctx.fillText(w, 0, 0); ctx.restore();
          x += ctx.measureText(w + " ").width; wi++;
        }
      });
      ctx.globalAlpha = 1;
      if (s.text) { ctx.font = `400 ${mid}px Inter, sans-serif`; wrapText(ctx, s.text, maxW * 0.8).slice(0, 3).forEach((l, k) => center(l, y0 + lines.length * big * 1.1 + 20 + k * mid * 1.35, mid, fg + "C0", 400, ease((t - 0.3 - wi * 0.14) / 0.5))); }
    }
    ctx.textAlign = "left";
    ctx.font = `600 ${portrait ? 26 : 20}px Lexend, Inter, sans-serif`; ctx.fillStyle = fg + "99"; ctx.fillText(brand, portrait ? 64 : 80, portrait ? 90 : 56);
    ctx.fillStyle = fg + "22"; ctx.fillRect(0, H - 6, W, 6);
    ctx.fillStyle = accent; ctx.fillRect(0, H - 6, W * (tt / total), 6);
    if (!XFADE && t < 0.3) { ctx.fillStyle = bg; ctx.globalAlpha = 1 - easeIO(t / 0.3); ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1; }
    if (!XFADE && d - t < 0.25) { ctx.fillStyle = bg; ctx.globalAlpha = easeIO(1 - (d - t) / 0.25) * 0.8; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1; }
  };

  const drawScene = (i, t) => {
    if (scenes[i].visual || !imgs[i]) return drawText(i, t); // rasm chiqmagan sahna — kinetik matn
    const s = scenes[i], im = imgs[i], d = durs[i];
    const p = Math.min(1, t / d);
    const anim = s.animation ?? ["zoom-in", "pan-left", "zoom-out", "pan-right", "slide-up"][i % 5];
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    const split = anim === "split" && !portrait;
    if (split) {
      drawImage(im, "zoom-in", p, { x: W * 0.5, y: 40, w: W * 0.5 - 40, h: H - 80, r: 28 }, ease(t / 0.6));
    } else {
      drawImage(im, anim, p, { x: 0, y: 0, w: W, h: H });
      const g = ctx.createLinearGradient(0, portrait ? H * 0.35 : 0, portrait ? 0 : W * 0.75, H);
      g.addColorStop(0, bg + "00"); g.addColorStop(portrait ? 0.45 : 0.15, bg + "55"); g.addColorStop(1, bg + "EE");
      if (!im) { ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H); }
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      const g2 = ctx.createLinearGradient(0, 0, W, 0);
      g2.addColorStop(0, bg + "E6"); g2.addColorStop(0.6, bg + "00");
      ctx.fillStyle = g2; ctx.fillRect(0, 0, W, H);
    }
    const pad = portrait ? 64 : 80;
    const maxW = split ? W * 0.5 - pad - 40 : (portrait ? W - pad * 2 : W * 0.62);
    const titleSize = portrait ? 76 : (split ? 58 : 68);
    ctx.textBaseline = "alphabetic";
    // aksent chiziq
    const a0 = ease((t - 0.1) / 0.5);
    ctx.fillStyle = accent; ctx.fillRect(pad, (portrait ? H * 0.52 : H * 0.36) - 34, 90 * a0, 7);
    // sarlavha (kinetic — so'zma-so'z chiqadi)
    ctx.font = `700 ${titleSize}px "${font}", Lexend, Inter, sans-serif`;
    ctx.fillStyle = fg;
    const lines = wrapText(ctx, s.title ?? "", maxW).slice(0, 4);
    let y = portrait ? H * 0.52 + titleSize : H * 0.36 + titleSize;
    let wordIdx = 0;
    for (const line of lines) {
      if (anim === "kinetic") {
        let x = pad;
        for (const w of line.split(" ")) {
          const a = ease((t - 0.25 - wordIdx * 0.12) / 0.35);
          ctx.globalAlpha = a;
          ctx.fillText(w, x, y + 24 * (1 - a));
          x += ctx.measureText(w + " ").width; wordIdx++;
        }
      } else {
        const a = ease((t - 0.2) / 0.6);
        ctx.globalAlpha = a; ctx.fillText(line, pad - 50 * (1 - a), y);
      }
      y += titleSize * 1.12;
    }
    ctx.globalAlpha = 1;
    // matn
    if (s.text) {
      const a = ease((t - 0.9) / 0.6);
      ctx.globalAlpha = a; ctx.fillStyle = fg + "D9";
      ctx.font = `400 ${portrait ? 36 : 30}px Inter, sans-serif`;
      y += 10;
      for (const line of wrapText(ctx, s.text, maxW).slice(0, 4)) { ctx.fillText(line, pad, y + 16 * (1 - a)); y += portrait ? 48 : 42; }
      ctx.globalAlpha = 1;
    }
    // brend va progress
    ctx.font = `600 ${portrait ? 26 : 20}px Lexend, Inter, sans-serif`; ctx.fillStyle = fg + "B3";
    ctx.fillText(brand, pad, portrait ? 90 : 56);
    const done = durs.slice(0, i).reduce((a, b) => a + b, 0) + t;
    ctx.fillStyle = fg + "22"; ctx.fillRect(0, H - 6, W, 6);
    ctx.fillStyle = accent; ctx.fillRect(0, H - 6, W * (done / total), 6);
    // o'tish effekti
    if (!XFADE && t < 0.35) { ctx.fillStyle = bg; ctx.globalAlpha = 1 - easeIO(t / 0.35); ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1; }
    if (!XFADE && d - t < 0.3) { ctx.fillStyle = bg; ctx.globalAlpha = easeIO(1 - (d - t) / 0.3) * 0.85; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1; }
  };

  // Sahnalar orasida yumshoq o'tish (crossfade): oldingi sahnaning oxirgi kadri ustidan yangi sahna ochiladi
  let XFADE = true;
  const snap = document.createElement("canvas"); snap.width = W; snap.height = H;
  const sctx = snap.getContext("2d");
  let snapOf = -1;
  const drawAt = (T) => {
    let i = 0;
    while (i < scenes.length - 1 && T >= starts[i + 1]) i++;
    const t = Math.min(durs[i], Math.max(0, T - starts[i]));
    if (i > 0 && t < XF) {
      if (snapOf !== i) { drawScene(i - 1, durs[i - 1] - 0.001); sctx.drawImage(canvas, 0, 0); snapOf = i; }
      drawScene(i, t);
      ctx.globalAlpha = 1 - easeIO(t / XF); ctx.drawImage(snap, 0, 0); ctx.globalAlpha = 1;
    } else if (i === 0 && t < 0.4) {
      drawScene(0, t); ctx.fillStyle = bg; ctx.globalAlpha = 1 - easeIO(t / 0.4); ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1;
    } else drawScene(i, t);
  };

  // 1) Asosiy yo'l: kadrma-kadr offlayn kodlash (WebCodecs → MP4). Brauzer fonga o'tsa ham kadr tushib qolmaydi, ovoz sinxron.
  let out = null;
  try { out = await encodeOffline({ canvas, W, H, total, drawAt, mix, onProgress }); }
  catch (e) { console.warn("[motion] offlayn kodlash ishlamadi, real vaqt rejimi:", e); }
  // 2) Zaxira: real vaqtda yozish — kadrlar ovoz soatiga bog'langan
  if (!out) {
    const ac = new AudioContext();
    const dest = ac.createMediaStreamDestination();
    const stream = new MediaStream([...canvas.captureStream(30).getVideoTracks(), ...dest.stream.getAudioTracks()]);
    const mime = ["video/mp4;codecs=avc1,mp4a", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"].find((t) => MediaRecorder.isTypeSupported(t));
    const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6_000_000, audioBitsPerSecond: 160_000 });
    const chunks = [];
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    if (ac.state === "suspended") await ac.resume();
    drawAt(0); recorder.start(500);
    const t0 = ac.currentTime + 0.15;
    if (mix) { const src = ac.createBufferSource(); src.buffer = mix; src.connect(dest); src.start(t0); }
    await new Promise((res) => {
      const tick = () => {
        const T = ac.currentTime - t0;
        if (T >= total) return res();
        drawAt(Math.max(0, T));
        onProgress(0.35 + 0.65 * Math.max(0, T) / total, document.hidden ? "Render: bu sahifani ochiq qoldiring…" : `Render: ${Math.round(Math.max(0, T))}/${Math.round(total)} s`);
        document.hidden ? setTimeout(tick, 33) : requestAnimationFrame(tick);
      };
      tick();
    });
    recorder.stop();
    await new Promise((r) => (recorder.onstop = r));
    ac.close();
    out = { blob: new Blob(chunks, { type: mime.split(";")[0] }), ext: mime.includes("mp4") ? "mp4" : "webm" };
  }
  return { blob: out.blob, url: URL.createObjectURL(out.blob), ext: out.ext, duration: total, voiceMissed, voiceNote };
}

// ---------------------------------------------------------------- Server render uchun diktor yo'lagi (WAV)
function wavBlob(buf) {
  const ch = buf.getChannelData(0), n = ch.length, sr = buf.sampleRate;
  const dv = new DataView(new ArrayBuffer(44 + n * 2));
  const w = (o, s) => [...s].forEach((c, i) => dv.setUint8(o + i, c.charCodeAt(0)));
  w(0, "RIFF"); dv.setUint32(4, 36 + n * 2, true); w(8, "WAVE"); w(12, "fmt ");
  dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
  dv.setUint32(24, sr, true); dv.setUint32(28, sr * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
  w(36, "data"); dv.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) dv.setInt16(44 + i * 2, Math.max(-1, Math.min(1, ch[i])) * 0x7fff, true);
  return new Blob([dv], { type: "audio/wav" });
}

/** Har sahna diktorini o'z vaqtiga joylab, bitta WAV qiladi. Ovoz chiqmagan sahnalar soni ham qaytadi. */
export async function narrationTrack({ scenes, voice, onProgress = () => {}, stretch = true }) {
  const ac = new AudioContext();
  const r = await synthAll(ac, scenes.map((sc) => sc.narration || sc.text || ""), voice, (k, n) => onProgress(k / n, `Diktor ovozi: ${k}/${n}`));
  const bufs = r.bufs, missed = r.missed;
  ac.close?.();
  if (!bufs.some(Boolean)) return { blob: null, missed };
  // ovoz tezlashtirilmaydi va kesilmaydi: sahna nutqdan qisqa bo'lsa — cho'ziladi (yangi durations qaytadi)
  // stretch=false: kadrlar uzunligi qat'iy (AI video) — ovoz biroz (≤1.2×) tezlashtiriladi
  const durs = scenes.map((s, i) => Math.max(1, Number(s.duration) || 3, stretch && bufs[i] ? bufs[i].duration + 0.95 : 0));
  const rates = stretch ? null : bufs.map((b, i) => (b ? Math.min(1.2, Math.max(1, b.duration / Math.max(0.5, durs[i] - 0.5))) : 1));
  const starts = durs.map((_, i) => durs.slice(0, i).reduce((a, b) => a + b, 0));
  const total = durs.reduce((a, b) => a + b, 0);
  const mix = await mixNarration(bufs, starts.map((x) => x + 0.3), total, 44100, rates);
  return { blob: wavBlob(mix), missed, durations: durs };
}

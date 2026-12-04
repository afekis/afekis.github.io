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
  const ac = new AudioContext();
  const dest = ac.createMediaStreamDestination();
  onProgress(0.02, "Rasmlar yuklanmoqda…");
  const imgs = await Promise.all(scenes.map((s) => loadImg(s.image)));
  const audios = [];
  for (let i = 0; i < scenes.length; i++) {
    onProgress(0.05 + (i / scenes.length) * 0.25, withVoice ? `Ovoz yozilmoqda: ${i + 1}/${scenes.length}` : "Tayyorlanmoqda…");
    let buf = null;
    if (withVoice && (scenes[i].narration || scenes[i].text)) {
      try { buf = await synthBuffer(ac, speech.clean(scenes[i].narration || scenes[i].text), voice); } catch { buf = null; }
    }
    audios.push(buf);
  }
  const durs = scenes.map((s, i) => Math.max(Number(s.duration) || 3.5, audios[i] ? audios[i].duration + 0.7 : String(s.narration || s.text || s.title).split(/\s+/).length / 2.6 + 1.6));
  const total = durs.reduce((a, b) => a + b, 0);
  const ctx = canvas.getContext("2d");
  const stream = new MediaStream([...canvas.captureStream(30).getVideoTracks(), ...dest.stream.getAudioTracks()]);
  const mime = ["video/mp4;codecs=avc1,mp4a", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"].find((t) => MediaRecorder.isTypeSupported(t));
  const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6_000_000 });
  const chunks = [];
  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  recorder.start(500);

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

  const drawScene = (i, t) => {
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
    if (t < 0.35) { ctx.fillStyle = bg; ctx.globalAlpha = 1 - easeIO(t / 0.35); ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1; }
    if (d - t < 0.3) { ctx.fillStyle = bg; ctx.globalAlpha = easeIO(1 - (d - t) / 0.3) * 0.85; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1; }
  };

  for (let i = 0; i < scenes.length; i++) {
    if (audios[i]) { const src = ac.createBufferSource(); src.buffer = audios[i]; src.connect(dest); src.start(ac.currentTime + 0.35); }
    const t0 = performance.now();
    await new Promise((res) => {
      const tick = () => {
        const t = (performance.now() - t0) / 1000;
        drawScene(i, Math.min(t, durs[i]));
        onProgress(0.3 + 0.7 * ((durs.slice(0, i).reduce((a, b) => a + b, 0) + t) / total), `Render: ${i + 1}/${scenes.length} sahna`);
        if (t >= durs[i]) res(); else requestAnimationFrame(tick);
      };
      tick();
    });
  }
  recorder.stop();
  await new Promise((r) => (recorder.onstop = r));
  ac.close();
  const blob = new Blob(chunks, { type: mime.split(";")[0] });
  return { blob, url: URL.createObjectURL(blob), ext: mime.includes("mp4") ? "mp4" : "webm", duration: total };
}

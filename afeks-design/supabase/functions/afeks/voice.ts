// AFEKS Ovoz studiyasi: matndan nutq (Gemini TTS) va klon ovoz (VoiceStudio/OmniVoice → Colab F5-TTS zaxira).
// VoiceStudio API versiyadan versiyaga o'zgarishi mumkin, shuning uchun yo'llar /openapi.json dan aniqlanadi.
import { env, settings, errText, coolDown, isCool, b64ToBytes, db, uploadMedia, clearSettingsCache } from "./lib.ts";

export type Audio = { bytes: Uint8Array; mime: string; engine: string; model: string };
const TUNNEL = { "bypass-tunnel-reminder": "true" };

// ---------------------------------------------------------------- Gemini TTS (tayyor ovozlar)
/** PCM L16 → WAV (brauzer va yuklab olish uchun). */
/** AI hissiyot belgilari ([excited], [softly] …) — faqat Fish S2 va ElevenLabs v3 tushunadi; boshqalari uchun olib tashlanadi. */
export const stripCues = (t: string) => String(t ?? "").replace(/\[[^\]\n]{1,48}\]\s*/g, "").replace(/\s{2,}/g, " ").trim();

export function pcmToWav(pcm: Uint8Array, rate = 24000, ch = 1) {
  const h = new ArrayBuffer(44), v = new DataView(h);
  const w = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, "RIFF"); v.setUint32(4, 36 + pcm.length, true); w(8, "WAVE"); w(12, "fmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true); v.setUint32(24, rate, true);
  v.setUint32(28, rate * ch * 2, true); v.setUint16(32, ch * 2, true); v.setUint16(34, 16, true); w(36, "data"); v.setUint32(40, pcm.length, true);
  const out = new Uint8Array(44 + pcm.length); out.set(new Uint8Array(h)); out.set(pcm, 44); return out;
}

export async function geminiTts(models: string[], text: string, voice: string, style?: string): Promise<Audio> {
  let last = "";
  for (const model of models.filter((m) => !isCool("tts:" + m))) {
    try { return await geminiTtsOnce(model, stripCues(text), voice, style, 60_000); }
    catch (e) { last = errText(e); coolDown("tts:" + model, last); }
  }
  // Gemini limiti tugasa — shu ovozning soya namunasi bilan Fish, u ham bo'lmasa Fish standart ovozi
  try { const sh = await shadowSpeak(voice, text); if (sh) return sh; } catch (e) { last = errText(e); }
  if (env("FISH_API_KEY") && !isCool("tts:fish")) { try { return await fishTts(text); } catch (e) { last = errText(e); coolDown("tts:fish", last); } }
  throw new Error(last || "AI ovoz limiti hozircha tugagan");
}

/** WAV fayldan PCM va chastotani ajratadi ("data" bo'lagini qidiradi — sarlavha 44 baytdan uzun bo'lishi mumkin). */
export function wavPcm(b: Uint8Array): { pcm: Uint8Array; rate: number } {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const tag = (o: number) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
  if (tag(0) !== "RIFF") throw new Error("WAV emas");
  let o = 12, rate = 24000;
  while (o + 8 <= b.length) {
    const id = tag(o), size = v.getUint32(o + 4, true);
    if (id === "fmt ") rate = v.getUint32(o + 12, true);
    if (id === "data") return { pcm: b.slice(o + 8, Math.min(b.length, o + 8 + size)), rate };
    o += 8 + size + (size % 2);
  }
  throw new Error("WAV data yo'q");
}

export async function geminiTtsOnce(model: string, text: string, voice: string, style: string | undefined, timeout: number): Promise<Audio> {
  {
    {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST", signal: AbortSignal.timeout(timeout),
        headers: { "Content-Type": "application/json", "x-goog-api-key": env("GEMINI_API_KEY") ?? "" },
        body: JSON.stringify({ contents: [{ parts: [{ text: style ? `${style}: ${stripCues(text)}` : stripCues(text) }] }], generationConfig: { responseModalities: ["AUDIO"], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } } }),
      });
      const txt = await r.text();
      if (!r.ok) throw new Error(`gemini-tts ${r.status}: ${txt.slice(0, 160)}`);
      const part = JSON.parse(txt).candidates?.[0]?.content?.parts?.find((p: any) => p.inlineData);
      if (!part) throw new Error("audio yo'q");
      const mime = String(part.inlineData.mimeType ?? "audio/L16;rate=24000");
      const raw = b64ToBytes(part.inlineData.data);
      const rate = Number(mime.match(/rate=(\d+)/)?.[1] ?? 24000);
      return { bytes: /L16|pcm/i.test(mime) ? pcmToWav(raw, rate) : raw, mime: /L16|pcm/i.test(mime) ? "audio/wav" : mime, engine: "gemini", model };
    }
  }
}

// ---------------------------------------------------------------- VoiceStudio (OmniVoice Studio, Docker)
async function vsConf() {
  const s = await settings();
  return { base: String(s.voicestudio_url ?? "").trim().replace(/\/$/, ""), key: env("OMNIVOICE_API_KEY") ?? "", engine: String(s.voicestudio_engine ?? "").trim() };
}
const vsHead = (key: string, extra: Record<string, string> = {}) => ({ ...TUNNEL, ...(key ? { Authorization: `Bearer ${key}` } : {}), ...extra });
let vsCache = { at: 0, base: "", paths: [] as string[] };
async function vsPaths(base: string, key: string) {
  if (vsCache.base === base && Date.now() - vsCache.at < 600_000) return vsCache.paths;
  const r = await fetch(base + "/openapi.json", { headers: vsHead(key), signal: AbortSignal.timeout(10_000) });
  if (!r.ok) throw new Error("openapi " + r.status);
  const paths = Object.keys((await r.json()).paths ?? {});
  vsCache = { at: Date.now(), base, paths };
  return paths;
}
const pick = (paths: string[], re: RegExp, dflt: string) => paths.find((p) => re.test(p)) ?? dflt;

/** Holat va topilgan API yo'llari (admin tekshiruvi uchun). */
export async function voiceStudioProbe() {
  const { base, key, engine } = await vsConf();
  if (!base) return { connected: false, note: "voicestudio_url kiritilmagan" };
  const out: any = { base, key: !!key, engine: engine || "(standart)" };
  try { const h = await fetch(base + "/health", { headers: vsHead(key), signal: AbortSignal.timeout(10_000) }); out.health = `${h.status} ${(await h.text()).slice(0, 160)}`; } catch (e) { out.health = errText(e); }
  try { out.paths = (await vsPaths(base, key)).filter((p) => /upload|generate|task|artifact|profile|clone|voice|speech|engine/i.test(p)).slice(0, 60); } catch (e) { out.paths_error = errText(e); }
  try { const g = await fetch(base + "/engines", { headers: vsHead(key), signal: AbortSignal.timeout(10_000) }); out.engines = (await g.text()).slice(0, 800); } catch { /* ixtiyoriy */ }
  return out;
}

/** Klon: namunani yuklash → clone vazifasi → natijani kutish → audio. */
async function voiceStudioClone(refUrl: string, refText: string, text: string, speed: number, deadline: number): Promise<Audio> {
  const { base, key, engine } = await vsConf();
  if (!base) throw new Error("VoiceStudio ulanmagan");
  if (isCool("voice:vs")) throw new Error("VoiceStudio vaqtincha chetda");
  const paths = await vsPaths(base, key).catch(() => [] as string[]);
  const ref = await fetch(refUrl, { signal: AbortSignal.timeout(15_000) });
  if (!ref.ok) throw new Error("namuna yuklanmadi");
  const refBlob = await ref.blob();
  const up = pick(paths, /^\/(api\/)?(v1\/)?upload$/, "/upload");
  const fd = new FormData(); fd.append("file", refBlob, /mp4|m4a/.test(refBlob.type) ? "ref.m4a" : /webm/.test(refBlob.type) ? "ref.webm" : "ref.wav");
  const u = await fetch(base + up, { method: "POST", headers: vsHead(key), body: fd, signal: AbortSignal.timeout(30_000) });
  if (!u.ok) throw new Error(`upload ${u.status}: ${(await u.text()).slice(0, 160)}`);
  const uj = await u.json();
  const artifact = uj.artifact_id ?? uj.id ?? uj.file_id ?? uj.path;
  if (!artifact) throw new Error("upload javobida id yo'q");
  const gen = pick(paths, /^\/(api\/)?(v1\/)?generate$/, "/generate");
  const g = await fetch(base + gen, {
    method: "POST", headers: vsHead(key, { "Content-Type": "application/json" }), signal: AbortSignal.timeout(30_000),
    body: JSON.stringify({ ...(engine ? { engine } : {}), operation: "clone", params: { text, ref_audio: artifact, ref_text: refText, speed } }),
  });
  if (!g.ok) throw new Error(`generate ${g.status}: ${(await g.text()).slice(0, 160)}`);
  const gj = await g.json();
  const task = gj.task_id ?? gj.id;
  const taskPath = pick(paths, /^\/(api\/)?(v1\/)?tasks?\/\{[^}]+\}$/, "/task/{id}");
  const artPath = pick(paths, /^\/(api\/)?(v1\/)?artifacts?\/\{[^}]+\}$/, "/artifact/{id}");
  let out = gj.output_artifact_id;
  while (!out) {
    if (Date.now() > deadline) throw new Error("VoiceStudio kechikdi");
    await new Promise((r) => setTimeout(r, 2500));
    const t = await fetch(base + taskPath.replace(/\{[^}]+\}/, encodeURIComponent(task)), { headers: vsHead(key), signal: AbortSignal.timeout(15_000) });
    if (!t.ok) throw new Error(`task ${t.status}`);
    const tj = await t.json();
    const st = String(tj.state ?? tj.status ?? "").toLowerCase();
    if (/fail|error|cancel/.test(st)) throw new Error("VoiceStudio: " + String(tj.error ?? st).slice(0, 160));
    if (/complete|done|success|finished/.test(st)) out = tj.output_artifact_id ?? tj.result?.artifact_id ?? tj.artifact_id;
  }
  const a = await fetch(base + artPath.replace(/\{[^}]+\}/, encodeURIComponent(out)), { headers: vsHead(key), signal: AbortSignal.timeout(30_000) });
  if (!a.ok) throw new Error(`artifact ${a.status}`);
  return { bytes: new Uint8Array(await a.arrayBuffer()), mime: a.headers.get("content-type") ?? "audio/wav", engine: "voicestudio", model: engine || "omnivoice" };
}

/** Colab F5-TTS (eski zaxira server). */
async function colabClone(refUrl: string, refText: string, text: string, speed: number, deadline: number): Promise<Audio> {
  const s = await settings();
  const base = String(s.clone_url ?? "").trim().replace(/\/$/, "");
  if (!base) throw new Error("Colab klon serveri ulanmagan");
  if (isCool("voice:colab")) throw new Error("Colab vaqtincha chetda");
  const r = await fetch(`${base}/tts`, { method: "POST", signal: AbortSignal.timeout(Math.max(10_000, deadline - Date.now())), headers: { "Content-Type": "application/json", ...TUNNEL }, body: JSON.stringify({ ref_audio_url: refUrl, ref_text: refText, text, speed }) });
  if (!r.ok) throw new Error(`colab ${r.status}: ${(await r.text()).slice(0, 160)}`);
  return { bytes: new Uint8Array(await r.arrayBuffer()), mime: r.headers.get("content-type") ?? "audio/wav", engine: "colab", model: "f5-tts" };
}


// ---------------------------------------------------------------- Bulutli klon: ElevenLabs va Fish Audio
// Har bir ovoz bir marta xizmatga ro'yxatdan o'tkaziladi (voice_id / model id voices.ext ga saqlanadi), keyin darhol gapiradi.
export type VoiceRow = { id: string; audio_url: string; ref_text?: string | null; name?: string; ext?: Record<string, any> | null };
async function saveExt(v: VoiceRow, patch: Record<string, any>) {
  v.ext = { ...(v.ext ?? {}), ...patch };
  await db.from("voices").update({ ext: v.ext }).eq("id", v.id);
}
async function refBlob(url: string) {
  const r = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw new Error("namuna yuklanmadi");
  return await r.blob();
}
const fname = (b: Blob) => /mpeg|mp3/.test(b.type) ? "ref.mp3" : /mp4|m4a|aac/.test(b.type) ? "ref.m4a" : /webm/.test(b.type) ? "ref.webm" : "ref.wav";


// ---------------------------------------------------------------- Tabiiylik: namuna matni va o'zbekcha matn tayyorlash
/** Namunadagi haqiqiy gapni Whisper bilan yozib oladi: references matni audioga aniq mos kelsa, klon ohangi tabiiy chiqadi. */
async function ensureRef(v: VoiceRow) {
  if (v.ext?.ref_v === 3 || !env("GROQ_API_KEY")) return;
  // Foydalanuvchi bizning matnni o'qigan bo'lsa — o'sha matn Whisper'dan aniqroq
  if (String(v.ref_text ?? "").trim().length >= 20) { await saveExt(v, { ref_v: 3 }); return; }
  try {
    const blob = await refBlob(v.audio_url);
    const f = new FormData();
    f.append("file", blob, fname(blob));
    f.append("model", "whisper-large-v3");
    f.append("response_format", "json");
    f.append("temperature", "0");
    if (v.ref_text) f.append("prompt", String(v.ref_text).slice(0, 400));
    const r = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", { method: "POST", headers: { Authorization: `Bearer ${env("GROQ_API_KEY")}` }, body: f, signal: AbortSignal.timeout(30_000) });
    if (!r.ok) return;
    let t = String((await r.json()).text ?? "").trim()
      .replace(/İ/g, "I").replace(/ı/g, "i").replace(/[Şş]/g, (c) => c === "Ş" ? "Sh" : "sh").replace(/[Çç]/g, (c) => c === "Ç" ? "Ch" : "ch")
      .replace(/[Ğğ]/g, (c) => c === "Ğ" ? "G'" : "g'").replace(/[Öö]/g, (c) => c === "Ö" ? "O'" : "o'").replace(/[Üü]/g, "u").replace(/‒/g, "-");
    if (t.length > 10 && t === t.toUpperCase()) t = t.toLowerCase().replace(/(^|[.!?]\s+)([a-z])/g, (_, a, b) => a + b.toUpperCase());
    if (t.length >= 8) { v.ref_text = t; await db.from("voices").update({ ref_text: t }).eq("id", v.id); }
    await saveExt(v, { ref_v: 3 });
  } catch { /* namuna matnisiz ham ishlaydi */ }
}

const UZ_1 = ["nol", "bir", "ikki", "uch", "to'rt", "besh", "olti", "yetti", "sakkiz", "to'qqiz"];
const UZ_10 = ["", "o'n", "yigirma", "o'ttiz", "qirq", "ellik", "oltmish", "yetmish", "sakson", "to'qson"];
function uzUnder1000(n: number): string {
  const out: string[] = [];
  const h = Math.floor(n / 100), t = Math.floor((n % 100) / 10), u = n % 10;
  if (h) out.push(h === 1 ? "yuz" : `${UZ_1[h]} yuz`);
  if (t) out.push(UZ_10[t]);
  if (u) out.push(UZ_1[u]);
  return out.join(" ");
}
export function uzNumber(n: number): string {
  if (!Number.isFinite(n) || n < 0 || n >= 1e12) return String(n);
  if (n === 0) return "nol";
  const parts: string[] = [];
  for (const [v, w] of [[1e9, "milliard"], [1e6, "million"], [1e3, "ming"]] as [number, string][]) {
    const k = Math.floor(n / v);
    if (k) { parts.push(k === 1 && v === 1e3 ? "ming" : `${uzUnder1000(k)} ${w}`); n %= v; }
  }
  if (n) parts.push(uzUnder1000(n));
  return parts.join(" ");
}
const uzOrdinal = (w: string) => /[aeiou]$/i.test(w) ? w + "nchi" : w + "inchi";
const looksUz = (t: string) => !/[а-яё\u4e00-\u9fff]/i.test(t) && (t.match(/\b(the|is|are|and|this|that|of|you|with|for)\b/gi) ?? []).length < 2 && /[og]['‘ʻ’`]|sh|ch|\b(va|bu|ta|uchun|bilan|emas|yil|so'm|men|siz|nima)\b|(lar|ning|dagi|dan|da|ga)\b/i.test(t);

/** O'zbekcha matnni TTS uchun tayyorlaydi: apostroflar, raqamlar so'z bilan, foiz, tartib sonlar, oxirgi tinish belgisi. */
export function uzSpeakText(text: string): string {
  let t = String(text ?? "").replace(/\s+/g, " ").trim();
  if (!looksUz(t)) return t;
  t = t.replace(/([OoGg])[‘ʻ’`´]/g, "$1'").replace(/[ʼ’](?=[a-z])/gi, "'");
  t = t.replace(/(\d+)[.,](\d+)/g, (_, a, b) => `${uzNumber(+a)} butun ${uzNumber(+b)}`);
  t = t.replace(/(\d+)\s?%/g, (_, a) => `${uzNumber(+a)} foiz`);
  t = t.replace(/(\d+)-(yil|yili|sinf|kurs|kun|oy|asr|marta|bob|dars|o'rin|qavat|bosqich|son)/gi, (_, a, w) => `${uzOrdinal(uzNumber(+a))} ${w}`);
  t = t.replace(/\d{1,12}/g, (a) => uzNumber(+a));
  t = t.replace(/\b(kg|km|sm|mln|mlrd|kv\.?\s?m)\b\.?/gi, (w) => ({ kg: "kilogramm", km: "kilometr", sm: "santimetr", mln: "million", mlrd: "milliard" } as Record<string, string>)[w.toLowerCase().replace(".", "")] ?? "kvadrat metr");
  t = t.replace(/\s*[—–]\s*/g, ", ").replace(/\s*\(\s*/g, ", ").replace(/\s*\)\s*/g, ", ").replace(/,\s*,/g, ",");
  if (!/[.!?…]$/.test(t)) t += ".";
  return t;
}

async function elevenClone(v: VoiceRow, text: string, speed: number): Promise<Audio> {
  const key = env("ELEVENLABS_API_KEY");
  if (!key) throw new Error("ElevenLabs ulanmagan");
  if (isCool("voice:el")) throw new Error("ElevenLabs vaqtincha chetda");
  let vid = v.ext?.el_voice_id;
  if (!vid) {
    const fd = new FormData();
    fd.append("name", `AFEKS ${String(v.name ?? v.id).slice(0, 40)}`);
    fd.append("remove_background_noise", "true");
    fd.append("files", await refBlob(v.audio_url), "ref.mp3");
    const r = await fetch("https://api.elevenlabs.io/v1/voices/add", { method: "POST", headers: { "xi-api-key": key }, body: fd, signal: AbortSignal.timeout(60_000) });
    const t = await r.text();
    if (!r.ok) throw new Error(`elevenlabs clone ${r.status}: ${t.slice(0, 160)}`);
    vid = JSON.parse(t).voice_id;
    await saveExt(v, { el_voice_id: vid });
  }
  let last = "";
  for (const model of ["eleven_v3", "eleven_multilingual_v2"]) {
    const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${vid}?output_format=mp3_44100_128`, {
      method: "POST", signal: AbortSignal.timeout(60_000), headers: { "xi-api-key": key, "Content-Type": "application/json", accept: "audio/mpeg" },
      body: JSON.stringify({ text: uzSpeakText(model === "eleven_v3" ? text : stripCues(text)), model_id: model, voice_settings: { stability: 0.5, similarity_boost: 0.85, speed: Math.min(1.2, Math.max(0.7, speed)) } }),
    });
    if (r.ok) return { bytes: new Uint8Array(await r.arrayBuffer()), mime: "audio/mpeg", engine: "elevenlabs", model };
    last = `elevenlabs ${r.status}: ${(await r.text()).slice(0, 160)}`;
    if (r.status === 401 || r.status === 402 || r.status === 429) break;
  }
  throw new Error(last);
}


/** Juda kichik MessagePack kodlovchi (Fish Audio references uchun: map, str, bin, array, son, bool, null). */
function msgpack(v: unknown): Uint8Array {
  const out: number[] = [];
  const te = new TextEncoder();
  const u = (n: number, bytes: number) => { for (let i = bytes - 1; i >= 0; i--) out.push((n / 2 ** (8 * i)) & 0xff); };
  const enc = (x: any): void => {
    if (x === null || x === undefined) out.push(0xc0);
    else if (x === true) out.push(0xc3);
    else if (x === false) out.push(0xc2);
    else if (typeof x === "number") {
      if (Number.isInteger(x) && x >= 0 && x < 2 ** 32) { if (x < 128) out.push(x); else if (x < 256) out.push(0xcc, x); else if (x < 65536) { out.push(0xcd); u(x, 2); } else { out.push(0xce); u(x, 4); } }
      else { const b = new DataView(new ArrayBuffer(8)); b.setFloat64(0, x); out.push(0xcb, ...new Uint8Array(b.buffer)); }
    } else if (typeof x === "string") {
      const b = te.encode(x);
      if (b.length < 32) out.push(0xa0 | b.length); else if (b.length < 256) out.push(0xd9, b.length); else if (b.length < 65536) { out.push(0xda); u(b.length, 2); } else { out.push(0xdb); u(b.length, 4); }
      for (const c of b) out.push(c);
    } else if (x instanceof Uint8Array) {
      if (x.length < 256) out.push(0xc4, x.length); else if (x.length < 65536) { out.push(0xc5); u(x.length, 2); } else { out.push(0xc6); u(x.length, 4); }
      for (let i = 0; i < x.length; i++) out.push(x[i]);
    } else if (Array.isArray(x)) {
      if (x.length < 16) out.push(0x90 | x.length); else { out.push(0xdc); u(x.length, 2); }
      x.forEach(enc);
    } else {
      const ks = Object.keys(x).filter((k) => x[k] !== undefined);
      if (ks.length < 16) out.push(0x80 | ks.length); else { out.push(0xde); u(ks.length, 2); }
      for (const k of ks) { enc(k); enc(x[k]); }
    }
  };
  enc(v);
  return new Uint8Array(out);
}

/** Fish Audio: model yaratmasdan klon — namuna har so'rovda references orqali (MessagePack). */
/** S2.1-Pro: Fish'ning tavsiya etilgan modeli — [bracket] hissiyot belgilari, 83 til. */
const FISH_MODEL = "s2.1-pro";
async function fishZeroShot(v: VoiceRow, text: string, speed: number, format: "mp3" | "wav" = "mp3"): Promise<Audio> {
  const key = env("FISH_API_KEY")!;
  const audio = new Uint8Array(await (await refBlob(v.audio_url)).arrayBuffer());
  if (audio.length > 8 * 1024 * 1024) throw new Error("namuna juda katta");
  await ensureRef(v);
  const body = msgpack({ text: uzSpeakText(text), format, ...(format === "wav" ? { sample_rate: 24000 } : { mp3_bitrate: 192 }), references: [{ audio, text: String(v.ref_text ?? "") }], normalize: true, latency: "normal", temperature: 0.75, top_p: 0.8, chunk_length: 200, condition_on_previous_chunks: true, prosody: { speed: Math.min(1.5, Math.max(0.7, speed)), volume: 0 } });
  const r = await fetch("https://api.fish.audio/v1/tts", { method: "POST", signal: AbortSignal.timeout(90_000), headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/msgpack", model: FISH_MODEL }, body: body as unknown as BodyInit });
  if (!r.ok) throw new Error(`fish zero-shot ${r.status}: ${(await r.text()).slice(0, 160)}`);
  return { bytes: new Uint8Array(await r.arrayBuffer()), mime: format === "wav" ? "audio/wav" : "audio/mpeg", engine: "fish", model: FISH_MODEL + "-zero-shot" };
}

// ---------------------------------------------------------------- Tayyor ovozlarning "soya" namunalari
// Gemini limiti tugaganda tasodifiy Fish ovozi emas, AYNAN shu ovozga o'xshash ovoz chiqishi uchun:
// har tayyor ovozdan (Kore, Charon…) Gemini'da yozilgan 10–15 s o'zbekcha namuna saqlanadi va Fish shu namuna bilan gapiradi.
export const REF_TEXT = "Assalomu alaykum! Bugun siz bilan juda qiziqarli mavzuni o'rganamiz. Har bir qadamni oddiy misollar bilan tushuntiraman, shuning uchun hech narsadan xavotir olmang. Qani, boshladik!";
export async function voiceRefs(): Promise<Record<string, { url: string; text: string }>> {
  return ((await settings()).tts_refs ?? {}) as Record<string, { url: string; text: string }>;
}
export async function saveVoiceRef(voice: string, wav: Uint8Array, text: string) {
  const url = await uploadMedia("system", wav, "audio/wav", "wav", "voice-refs");
  const refs = { ...(await voiceRefs()), [voice]: { url, text } };
  await db.from("app_settings").upsert({ key: "tts_refs", value: refs });
  clearSettingsCache();
  return url;
}
/** Tayyor ovozni (Gemini nomi) soya namunasi orqali Fish'da gapirtiradi. Namuna bo'lmasa — null. */
export async function shadowSpeak(voice: string, text: string, format: "mp3" | "wav" = "mp3"): Promise<Audio | null> {
  const ref = (await voiceRefs())[voice];
  if (!ref?.url || !env("FISH_API_KEY") || isCool("tts:fish")) return null;
  const v: VoiceRow = { id: "ref:" + voice, name: voice, audio_url: ref.url, ref_text: ref.text, ext: { ref_v: 3 } };
  return await fishZeroShot(v, text, 1, format);
}
/** Diktor uchun 24 kHz WAV: klon → Fish (o'z namunasi bilan); tayyor ovoz → Gemini → shu ovozning soya namunasi → Fish standart. */
export async function speakWav(voice: string, text: string, opts: { models: string[]; style?: string; tagged?: string; clone?: VoiceRow | null }): Promise<Audio> {
  const tagged = opts.tagged ?? text;
  if (opts.clone) {
    if (!env("FISH_API_KEY")) throw new Error("Klon ovoz uchun Fish Audio ulanmagan");
    return await fishZeroShot(opts.clone, tagged, 1, "wav");
  }
  let last = "";
  for (const m of opts.models.filter((x) => !isCool("tts:" + x))) {
    try {
      const a = await geminiTtsOnce(m, text, voice, opts.style, 45_000);
      // birinchi muvaffaqiyatli yozuvdan soya namuna olinmagan bo'lsa — keyinchalik zaxira uchun saqlab qo'yamiz
      if (!(await voiceRefs())[voice]) { try { const g = await geminiTtsOnce(m, REF_TEXT, voice, "Say warmly and naturally, like a friendly teacher", 30_000); await saveVoiceRef(voice, g.bytes, REF_TEXT); } catch { /* keyingi safar */ } }
      return a;
    } catch (e) { last = errText(e); coolDown("tts:" + m, /timeout|aborted/i.test(last) ? "429" : last); }
  }
  try { const sh = await shadowSpeak(voice, tagged, "wav"); if (sh) return sh; } catch (e) { last = errText(e); }
  if (env("FISH_API_KEY") && !isCool("tts:fish")) return await fishTts(tagged, undefined, 1, "wav");
  throw Object.assign(new Error(last || "TTS ishlamadi"), { code: "tts_off" });
}

async function fishClone(v: VoiceRow, text: string, speed: number): Promise<Audio> {
  const key = env("FISH_API_KEY");
  if (!key) throw new Error("Fish Audio ulanmagan");
  if (isCool("voice:fish")) throw new Error("Fish Audio vaqtincha chetda");
  let mid = v.ext?.fish_model_id;
  if (!mid && (v.ext?.fish_zero_shot || isCool("fish:models"))) return await fishZeroShot(v, text, speed);
  if (!mid) {
    await ensureRef(v);
    const blob = await refBlob(v.audio_url);
    const fd = new FormData();
    fd.append("type", "tts"); fd.append("train_mode", "fast"); fd.append("visibility", "private");
    fd.append("title", `AFEKS ${String(v.name ?? v.id).slice(0, 40)}`);
    fd.append("voices", blob, fname(blob));
    if (v.ref_text) fd.append("texts", String(v.ref_text));
    fd.append("enhance_audio_quality", "true");
    const r = await fetch("https://api.fish.audio/model", { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: fd, signal: AbortSignal.timeout(60_000) });
    const t = await r.text();
    if (r.status === 403 || r.status === 401) { coolDown("fish:models", "kvota tugagan"); await saveExt(v, { fish_zero_shot: true }); return await fishZeroShot(v, text, speed); }
    if (!r.ok) throw new Error(`fish model ${r.status}: ${t.slice(0, 160)}`);
    mid = JSON.parse(t)._id ?? JSON.parse(t).id;
    await saveExt(v, { fish_model_id: mid });
  }
  return await fishTts(text, mid, speed);
}

/** Fish Audio TTS: reference_id bo'lsa — klon ovoz, bo'lmasa — standart ovoz. */
export async function fishTts(text: string, referenceId?: string, speed = 1, format: "mp3" | "wav" = "mp3"): Promise<Audio> {
  const key = env("FISH_API_KEY");
  if (!key) throw new Error("Fish Audio ulanmagan");
  const r = await fetch("https://api.fish.audio/v1/tts", {
    method: "POST", signal: AbortSignal.timeout(60_000),
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", model: FISH_MODEL },
    body: JSON.stringify({ text: uzSpeakText(text), format, latency: "normal", temperature: 0.75, top_p: 0.8, chunk_length: 200, ...(format === "wav" ? { sample_rate: 24000 } : { mp3_bitrate: 192 }), ...(referenceId ? { reference_id: referenceId } : {}), prosody: { speed: Math.min(1.5, Math.max(0.7, speed)) } }),
  });
  if (!r.ok) throw new Error(`fish ${r.status}: ${(await r.text()).slice(0, 160)}`);
  return { bytes: new Uint8Array(await r.arrayBuffer()), mime: format === "wav" ? "audio/wav" : "audio/mpeg", engine: "fish", model: FISH_MODEL };
}

/** Qwen3-TTS (ochiq kod) — Colab GPU serverimizdagi /tts_clone orqali. Qo'llab-quvvatlaydigan tillar: zh, en, ja, ko, de, fr, ru, pt, es, it. */
async function qwenClone(v: VoiceRow, text: string, speed: number, deadline: number): Promise<Audio> {
  const s = await settings();
  const base = String(s.colab_url ?? "").trim().replace(/\/$/, "");
  if (!base) throw new Error("Qwen (Colab GPU) ulanmagan");
  if (isCool("voice:qwen")) throw new Error("Qwen vaqtincha chetda");
  const r = await fetch(`${base}/tts_clone`, {
    method: "POST", signal: AbortSignal.timeout(Math.max(10_000, deadline - Date.now())),
    headers: { "Content-Type": "application/json", ...TUNNEL, ...(env("COLAB_KEY") ? { "X-Colab-Key": env("COLAB_KEY")! } : {}) },
    body: JSON.stringify({ ref_audio_url: v.audio_url, ref_text: v.ref_text ?? "", text, speed, engine: "qwen3-tts" }),
  });
  if (!r.ok) throw new Error(`qwen ${r.status}: ${(await r.text()).slice(0, 160)}`);
  return { bytes: new Uint8Array(await r.arrayBuffer()), mime: r.headers.get("content-type") ?? "audio/wav", engine: "qwen", model: "qwen3-tts-0.6b" };
}

export async function cloneReady() {
  const s = await settings();
  return !!(env("ELEVENLABS_API_KEY") || env("FISH_API_KEY") || String(s.voicestudio_url ?? "").trim() || String(s.clone_url ?? "").trim() || String(s.colab_url ?? "").trim());
}

/** Klon ovozda gapirtirish. Tartib: ElevenLabs → Fish Audio → Qwen3-TTS (Colab) → VoiceStudio → Colab F5-TTS. */
export async function cloneSpeak(v: VoiceRow, text: string, speed = 1): Promise<Audio> {
  const deadline = Date.now() + 125_000;
  const errs: string[] = [];
  const steps: [string, () => Promise<Audio>][] = [
    ["voice:el", () => elevenClone(v, text, speed)],
    ["voice:fish", () => fishClone(v, text, speed)],
    ["voice:qwen", () => qwenClone(v, stripCues(text), speed, deadline)],
    ["voice:vs", () => voiceStudioClone(v.audio_url, v.ref_text ?? "", stripCues(text), speed, deadline)],
    ["voice:colab", () => colabClone(v.audio_url, v.ref_text ?? "", stripCues(text), speed, deadline)],
  ];
  for (const [key, fn] of steps) {
    if (Date.now() > deadline - 8000) break;
    try { return await fn(); }
    catch (e) {
      const m = errText(e); errs.push(m);
      if (!/ulanmagan|chetda/.test(m)) coolDown(key, /401|402|403|missing_permission|quota|credit/i.test(m) ? "kvota tugagan" : /50\d|530|Tunnel|ECONN|fetch|timed out|kechikdi/i.test(m) ? "Tunnel Unavailable" : m);
    }
  }
  throw Object.assign(new Error("Klon ovoz serveri hozir ishlamayapti. " + errs.join(" | ").slice(0, 400)), { code: "clone_off" });
}

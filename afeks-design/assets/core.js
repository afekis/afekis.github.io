// AFEKS Design — umumiy yadro: sozlama, Supabase, router, yordamchilar
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.120.0";
import { marked } from "https://esm.sh/marked@15.0.12";
import DOMPurify from "https://esm.sh/dompurify@3.2.6";

// Eski brauzer / Android WebView / http sahifada crypto.randomUUID bo'lmaydi — zaxira (Study, prezentatsiya, ovoz shunga bog'liq)
if (typeof crypto !== "undefined" && typeof crypto.randomUUID !== "function") {
  crypto.randomUUID = () => {
    const b = new Uint8Array(16);
    if (crypto.getRandomValues) crypto.getRandomValues(b); else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
    b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
    const x = [...b].map((v) => v.toString(16).padStart(2, "0")).join("");
    return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
  };
}
import { CONFIG } from "./config.js";

export { CONFIG };
export const configured = !!(CONFIG.SUPABASE_URL && CONFIG.SUPABASE_ANON_KEY);
export const sb = configured ? createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: "pkce" },
}) : null;
export const API = configured ? `${CONFIG.SUPABASE_URL}/functions/v1/afeks` : "";

export const state = {
  session: null, user: null, profile: null, settings: {}, chats: [], appSettings: {},
  sidebarOpen: window.innerWidth > 860,
};

// ---------------------------------------------------------------- DOM
// null/false bolalar "null" matni bo'lib chiqmasin
for (const P of [Element.prototype]) {
  for (const m of ["append", "prepend", "replaceChildren", "after", "before", "replaceWith"]) {
    const orig = P[m];
    P[m] = function (...k) { return orig.apply(this, k.filter((x) => x !== null && x !== undefined && x !== false)); };
  }
}
export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "style" && typeof v === "object") { for (const [sk, sv] of Object.entries(v)) { if (sv == null) continue; if (sk.startsWith("--")) el.style.setProperty(sk, sv); else el.style[sk] = sv; } }
    else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === "html") el.innerHTML = v;
    else if (v === true) el.setAttribute(k, "");
    else el.setAttribute(k, v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid === null || kid === undefined || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}
export const $ = (s, r = document) => r.querySelector(s);
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const ICONS = {
  star: '<path d="M12 2c.6 4.8 3.2 7.4 8 8-4.8.6-7.4 3.2-8 8-.6-4.8-3.2-7.4-8-8 4.8-.6 7.4-3.2 8-8z" fill="currentColor" stroke="none"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  chat: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="2"/><path d="m21 15-5-5L5 21"/>',
  video: '<rect x="2" y="5" width="14" height="14" rx="3"/><path d="m22 8-6 4 6 4z"/>',
  slides: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z"/><path d="M8 7h8M8 11h6"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  wave: '<path d="M2 12h2M6 8v8M10 5v14M14 8v8M18 10v4M22 12h0"/>',
  send: '<path d="M12 19V5M5 12l7-7 7 7"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/>',
  copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>',
  speaker: '<path d="M11 5 6 9H2v6h4l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
  calendar: '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5"/><path d="M5 20h14"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  menu: '<path d="M3 6h18M3 12h18M3 18h18"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  clip: '<path d="m21 12-9 9a6 6 0 0 1-8.5-8.5l9-9a4 4 0 0 1 5.7 5.7l-9 9a2 2 0 0 1-2.8-2.8l8.5-8.5"/>',
  download: '<path d="M12 4v12M6 10l6 6 6-6M5 20h14"/>',
  play: '<path d="M7 5v14l11-7z" fill="currentColor"/>',
  left: '<path d="m15 18-6-6 6-6"/>', right: '<path d="m9 18 6-6-6-6"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  gift: '<rect x="3" y="8" width="18" height="13" rx="2"/><path d="M12 8v13M3 12h18M12 8S10 3 7.5 4 9 8 12 8zm0 0s2-5 4.5-4S15 8 12 8z"/>',
  globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15 15 0 0 1 0 20 15 15 0 0 1 0-20z"/>',
  code: '<path d="m16 18 6-6-6-6M8 6l-6 6 6 6"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8z"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>',
  tg: '<path d="M21 4 3 11l6 2 2 6 3-4 5 4z"/><path d="m9 13 8-6"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  bolt: '<path d="M13 2 3 14h8l-1 8 10-12h-8z"/>',
  translate: '<path d="M4 5h8M8 3v2M6 5c0 4 2 7 6 9M10 5c0 4-3 8-6 9"/><path d="m13 21 4-9 4 9M14.5 18h5"/>',
};
export function icon(name, cls = "i") {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  s.setAttribute("class", cls);
  s.setAttribute("aria-hidden", "true");
  s.innerHTML = ICONS[name] ?? "";
  return s;
}
const BASE = new URL("./", import.meta.url).href; // .../assets/
/** AFEKS belgisi "qayta chizilayotgan" ko'rinishda (javob kutilayotganda). */
export function drawMark(cls = "") {
  const id = "g" + Math.random().toString(36).slice(2, 7);
  return h("span", { class: "draw-mark " + cls, "aria-hidden": "true", html: `<svg viewBox="-2 -4 122 78" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="${id}" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#0B6B2E"/><stop offset=".55" stop-color="#22C55E"/><stop offset="1" stop-color="#86F2A6"/></linearGradient></defs><g fill="none" stroke="url(#${id})" stroke-linecap="round"><path class="p1" pathLength="1" stroke-width="15" d="M26 56 L57 4"/><path class="p2" pathLength="1" stroke-width="13" d="M66 3 L83 32"/><path class="p3" pathLength="1" stroke-width="13" d="M90 47 L104 68"/><path class="p4" pathLength="1" stroke-width="6" d="M18 44 C2 52 -2 66 22 68 C60 70 108 44 114 22 C116 12 100 10 89 13"/></g></svg>` });
}
export function starLogo(cls = "star") {
  return h("img", { class: "mark " + cls, src: BASE + "brand/mark-256.png", alt: "", "aria-hidden": "true" });
}
export function logo(href = "#/", tag = "Design") {
  return h("a", { class: "logo", href, "aria-label": "AFEKS Design" },
    h("img", { class: "only-dark", src: BASE + "brand/logo-on-dark.png", alt: "afeks" }),
    h("img", { class: "only-light", src: BASE + "brand/logo-on-light.png", alt: "afeks" }),
    tag ? h("span", { class: "tag" }, tag) : null);
}
let _authSettings = null;
export async function authSettings() {
  if (_authSettings) return _authSettings;
  try {
    const r = await fetch(`${CONFIG.SUPABASE_URL}/auth/v1/settings`, { headers: { apikey: CONFIG.SUPABASE_ANON_KEY } });
    _authSettings = await r.json();
  } catch { _authSettings = {}; }
  return _authSettings;
}

export function toast(msg, kind = "") {
  const t = h("div", { class: "toast " + kind, role: "status" }, msg);
  $("#toasts").append(t);
  setTimeout(() => t.remove(), kind === "bad" ? 7000 : 3500);
}

export function md(text) {
  const html = DOMPurify.sanitize(marked.parse(text ?? "", { breaks: true, gfm: true }), { ADD_ATTR: ["target"] });
  const div = h("div", { class: "md", html });
  div.querySelectorAll("a").forEach((a) => { a.target = "_blank"; a.rel = "noopener noreferrer"; });
  div.querySelectorAll("pre").forEach((pre) => {
    const b = h("button", { class: "copy", type: "button" }, "Nusxa");
    b.onclick = () => { navigator.clipboard.writeText(pre.innerText.replace(/^Nusxa/, "")); b.textContent = "✓"; setTimeout(() => (b.textContent = "Nusxa"), 1500); };
    pre.append(b);
  });
  return div;
}

export function modal(title, body, actions = []) {
  const bg = h("div", { class: "modal-bg", onclick: (e) => { if (e.target === bg) close(); } });
  const close = () => bg.remove();
  const box = h("div", { class: "modal", role: "dialog", "aria-modal": "true", "aria-label": title },
    h("div", { class: "row" }, h("h3", { style: { fontSize: "20px" } }, title), h("span", { class: "spacer" }),
      h("button", { class: "icon-btn", type: "button", "aria-label": "Yopish", onclick: close }, icon("x"))),
    body, actions.length ? h("div", { class: "row", style: { justifyContent: "flex-end" } }, actions) : null);
  bg.append(box);
  document.body.append(bg);
  return { close, box };
}

export function fmtDate(d) {
  if (!d) return "—";
  const x = new Date(d);
  return x.toLocaleString("uz-UZ", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}
export function ago(d) {
  const s = (Date.now() - new Date(d).getTime()) / 1000;
  if (s < 60) return "hozir";
  if (s < 3600) return Math.floor(s / 60) + " daq oldin";
  if (s < 86400) return Math.floor(s / 3600) + " soat oldin";
  return Math.floor(s / 86400) + " kun oldin";
}

// ---------------------------------------------------------------- API
async function token() {
  const { data } = await sb.auth.getSession();
  return data.session?.access_token ?? "";
}
/** Ichki xato matnlarini foydalanuvchiga tushunarli o'zbekcha xabarga aylantiradi (TZ-03, B20). */
export function humanError(e, stage = "") {
  const m = String(e?.message ?? e ?? "");
  const st = { text: "matn yozish", search: "internetdan izlash", image: "rasm chizish", render: "video render", plan: "reja tuzish", save: "saqlash", upload: "yuklash" }[stage] ?? "";
  if (/Failed to fetch|NetworkError|Load failed|network/i.test(m)) return `Server bilan aloqa uzildi${st ? ` (${st} bosqichida)` : ""}. Internetni tekshirib, qayta urinib ko‘ring — tayyor qismi saqlanadi.`;
  if (/AbortError|aborted/i.test(m)) return "To‘xtatildi.";
  if (/timeout|timed out/i.test(m)) return `Javob juda uzoq kutildi${st ? ` (${st})` : ""}. Qayta urinib ko‘ring.`;
  if (/^Xato \(5\d\d\)/.test(m)) return `Serverda vaqtinchalik nosozlik${st ? ` (${st} bosqichida)` : ""}. Qayta urinib ko‘ring.`;
  return m;
}
async function safeFetch(url, opts) {
  try { return await fetch(url, opts); }
  catch (e) { if (e?.name === "AbortError") throw e; const er = new Error(humanError(e)); er.code = "network"; throw er; }
}
export async function api(route, body, { form = false, signal } = {}) {
  const r = await safeFetch(`${API}/${route}`, {
    method: "POST", signal,
    headers: { Authorization: `Bearer ${await token()}`, apikey: CONFIG.SUPABASE_ANON_KEY, ...(form ? {} : { "Content-Type": "application/json" }) },
    body: form ? body : JSON.stringify(body ?? {}),
  });
  let data = {};
  try { data = await r.json(); } catch { /* */ }
  if (!r.ok) {
    const e = new Error(humanError(data.error || `Xato (${r.status})`, data.stage));
    e.code = data.code; e.status = r.status; e.details = data.details; e.stage = data.stage; e.retry = data.retry; e.state = data.state;
    throw e;
  }
  if (data.code === "no_sources" || data.error) { /* chaqiruvchi o'zi tekshiradi */ }
  return data;
}
export async function apiStream(route, body, onEvent, signal) {
  const r = await safeFetch(`${API}/${route}`, {
    method: "POST", signal,
    headers: { Authorization: `Bearer ${await token()}`, apikey: CONFIG.SUPABASE_ANON_KEY, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!r.ok) {
    let d = {}; try { d = await r.json(); } catch { /* */ }
    const e = new Error(humanError(d.error || `Xato (${r.status})`, d.stage)); e.code = d.code; e.state = d.state; throw e;
  }
  const reader = r.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  while (true) {
    let chunk;
    try { chunk = await reader.read(); }
    catch (e) { if (e?.name === "AbortError") throw e; const er = new Error(humanError(e)); er.code = "network"; throw er; }
    const { value, done } = chunk;
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const parts = buf.split("\n\n");
    buf = parts.pop() ?? "";
    for (const p of parts) {
      const line = p.trim();
      if (!line.startsWith("data:")) continue;
      let ev = null;
      try { ev = JSON.parse(line.slice(5)); } catch { continue; }
      onEvent(ev);
    }
  }
}

export function setCredits(n) {
  if (state.profile) state.profile.credits = n;
  document.querySelectorAll("[data-credits]").forEach((el) => (el.textContent = n));
}

// ---------------------------------------------------------------- profil
export async function loadProfile() {
  if (!state.user) return null;
  let { data } = await sb.from("profiles").select("*").eq("id", state.user.id).maybeSingle();
  if (!data) { // trigger kechiksa
    await new Promise((r) => setTimeout(r, 800));
    ({ data } = await sb.from("profiles").select("*").eq("id", state.user.id).maybeSingle());
  }
  state.profile = data;
  state.settings = { theme: "dark", model: "afeks-2.5", temperature: 0.7, instructions: "", language: "auto", autoSpeak: false, aiVoice: true, voiceRate: 1, voice: "Kore", sttLang: "uz", web: false, sendOnEnter: true, autoPublic: false, saveHistory: true, showThinking: true, ...(data?.settings ?? {}) };
  applyTheme();
  return data;
}
export async function saveSettings(patch) {
  Object.assign(state.settings, patch);
  applyTheme();
  if (state.user) await sb.from("profiles").update({ settings: state.settings }).eq("id", state.user.id);
}
export function applyTheme() {
  const t = state.settings.theme ?? localStorage.getItem("afeks-theme") ?? "dark";
  const dark = t === "dark" || (t === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  localStorage.setItem("afeks-theme", t);
}
export async function loadAppSettings() {
  if (!sb) return {};
  const { data } = await sb.from("app_settings").select("key,value");
  state.appSettings = Object.fromEntries((data ?? []).map((r) => [r.key, r.value]));
  return state.appSettings;
}
export const isAdmin = () => state.profile?.role === "admin";
export const displayName = () => {
  const n = String(state.profile?.full_name ?? "").trim();
  if (n.length >= 2) return n;
  const local = String(state.user?.email ?? "").split("@")[0];
  return /^[a-zA-Z][a-zA-Z._-]{2,}$/.test(local) && !/^p\d+/.test(local) ? local.replace(/[._-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()) : "";
};

// ---------------------------------------------------------------- ovoz
export const VOICES = [
  ["Kore", "Kore — ayol, aniq"], ["Aoede", "Aoede — ayol, yumshoq"], ["Leda", "Leda — ayol, yosh"], ["Zephyr", "Zephyr — ayol, yorqin"],
  ["Puck", "Puck — erkak, quvnoq"], ["Charon", "Charon — erkak, chuqur"], ["Fenrir", "Fenrir — erkak, kuchli"], ["Orus", "Orus — erkak, vazmin"],
];
function pcmToBuffer(ctx, bytes, rate) {
  const s = new Int16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 2));
  const buf = ctx.createBuffer(1, s.length, rate);
  const ch = buf.getChannelData(0);
  for (let i = 0; i < s.length; i++) ch[i] = s[i] / 32768;
  return buf;
}
/** Matnni ovozga aylantiradi va AudioBuffer qaytaradi (Gemini yoki klon ovoz). */
export async function synthBuffer(ctx, text, voice) {
  const v = voice ?? state.settings.voice ?? "Kore";
  let d = null;
  if (String(v).startsWith("clone:")) {
    try { d = await api("clone-tts", { voice_id: v.slice(6), text }); }
    catch (e) { if (!speech._cloneWarned) { toast("Klon ovoz serveri hozir o‘chiq — oddiy ovoz ishlatildi."); speech._cloneWarned = true; } }
  }
  if (!d) d = await api("tts", { text, voice: String(v).startsWith("clone:") ? "Kore" : v });
  const bytes = Uint8Array.from(atob(d.audio_base64), (c) => c.charCodeAt(0));
  const mime = d.mime ?? "";
  if (/wav|mpeg|mp3|ogg/.test(mime)) return await ctx.decodeAudioData(bytes.buffer.slice(0));
  const rate = Number((mime.match(/rate=(\d+)/) ?? [])[1] ?? 24000);
  return pcmToBuffer(ctx, bytes, rate);
}
function splitText(text) {
  const parts = text.match(/[^.!?…\n]+[.!?…]*\s*/g) ?? [text];
  const out = [];
  let cur = "";
  for (const p of parts) {
    if ((cur + p).length > 220 && cur) { out.push(cur.trim()); cur = p; } else cur += p;
    if (out.length === 0 && cur.length > 90) { out.push(cur.trim()); cur = ""; } // birinchi bo'lak qisqa — tez boshlansin
  }
  if (cur.trim()) out.push(cur.trim());
  return out.filter(Boolean);
}
export const speech = {
  ctx: null, src: null, token: 0, _cloneWarned: false,
  stop() {
    this.token++;
    speechSynthesis.cancel();
    if (this.src) { try { this.src.stop(); } catch { /* */ } this.src = null; }
  },
  clean(text) {
    // O'zbekcha talaffuz uchun qisqartma va belgilar (TZ-06.2)
    const SAY = [[/CO₂|CO2/g, "karbonat angidrid"], [/H₂O|H2O/g, "suv"], [/\bO₂\b|\bO2\b/g, "kislorod"], [/°C/g, " gradus Selsiy"], [/(\d)\s?%/g, "$1 foiz"], [/km\/soat/g, "kilometr soatiga"], [/\bmln\b/g, "million"], [/\bmlrd\b/g, "milliard"], [/\bva h\.k\./g, "va hokazo"], [/\bm\.\b/g, "masalan"], [/—/g, ", "]];
    for (const [re, to] of SAY) text = String(text).replace(re, to);
    return String(text).replace(/```[\s\S]*?```/g, " ").replace(/\[(\d+)\]/g, "").replace(/[#*_>`|]/g, "").replace(/\[(.*?)\]\(.*?\)/g, "$1").replace(/\n+/g, ". ").slice(0, 4000);
  },
  /** Bo'laklab o'qiydi: birinchi bo'lak darhol, keyingilari oldindan tayyorlanadi. */
  async speak(text, onEnd, onMode) {
    this.stop();
    const my = this.token;
    const chunks = splitText(this.clean(text));
    if (!chunks.length) { onEnd?.(); return; }
    const fallback = () => { onMode?.("browser"); if (!this._warned) { this._warned = true; toast("Neyron ovoz hozir ishlamadi — brauzer ovozi ishlatilmoqda.", ""); } return this.browser(chunks.join(" "), onEnd); };
    if (state.settings.aiVoice === false) return this.browser(chunks.join(" "), onEnd);
    this.ctx = this.ctx || new AudioContext();
    if (this.ctx.state === "suspended") await this.ctx.resume();
    const jobs = [];
    const get = (i) => (jobs[i] ??= synthBuffer(this.ctx, chunks[i]).catch(() => null));
    try {
      for (let i = 0; i < chunks.length; i++) {
        get(i); get(i + 1); get(i + 2);
        const buf = await get(i);
        if (my !== this.token) return;
        if (!buf) { if (i === 0) return fallback(); continue; }
        await new Promise((res) => {
          const src = this.ctx.createBufferSource();
          src.buffer = buf; src.playbackRate.value = state.settings.voiceRate || 1;
          src.connect(this.ctx.destination);
          src.onended = res; src.start(); this.src = src;
        });
        if (my !== this.token) return;
      }
      onEnd?.();
    } catch { if (my === this.token) fallback(); }
  },
  /** Oqimli o'qish: matn kelishi bilan gapma-gap ovozlashtiriladi (ChatGPT kabi tez). */
  stream(onEnd) {
    this.stop();
    const my = this.token;
    const useAI = state.settings.aiVoice !== false;
    if (useAI) { this.ctx = this.ctx || new AudioContext(); if (this.ctx.state === "suspended") this.ctx.resume(); }
    let buf = "", ended = false, playing = false, finished = false;
    const queue = [];
    const done = () => { if (!finished && my === this.token) { finished = true; onEnd?.(); } };
    const playBuf = (b) => new Promise((res) => {
      const src = this.ctx.createBufferSource();
      src.buffer = b; src.playbackRate.value = state.settings.voiceRate || 1;
      src.connect(this.ctx.destination); src.onended = res; src.start(); this.src = src;
    });
    const sayBrowser = (t) => new Promise((res) => { const u = new SpeechSynthesisUtterance(t); u.rate = state.settings.voiceRate || 1; const v = speechSynthesis.getVoices(); u.voice = v.find((x) => /^uz/i.test(x.lang)) || v.find((x) => /^tr|^ru/i.test(x.lang)) || null; u.onend = res; u.onerror = res; speechSynthesis.speak(u); });
    const pump = async () => {
      if (playing) return;
      playing = true;
      while (queue.length && my === this.token) {
        const it = queue.shift();
        if (useAI) { const b = await it.job; if (my !== this.token) return; if (b) await playBuf(b); else await sayBrowser(it.text); }
        else await sayBrowser(it.text);
      }
      playing = false;
      if (ended && !queue.length) done();
    };
    const enqueue = (raw) => {
      const t = this.clean(raw).trim();
      if (!t) return;
      queue.push({ text: t, job: useAI ? synthBuffer(this.ctx, t).catch(() => null) : null });
      pump();
    };
    return {
      push: (d) => {
        if (my !== this.token) return;
        buf += d;
        for (;;) {
          const min = queue.length ? 60 : 14;
          if (buf.length <= min) break;
          const i = buf.slice(min).search(/[.!?…\n](\s)/);
          if (i < 0) break;
          const cut = min + i + 1;
          enqueue(buf.slice(0, cut)); buf = buf.slice(cut);
        }
      },
      end: () => { if (buf.trim()) enqueue(buf); buf = ""; ended = true; if (!playing && !queue.length) done(); },
    };
  },
  browser(text, onEnd) {
    const u = new SpeechSynthesisUtterance(text);
    const voices = speechSynthesis.getVoices();
    u.voice = voices.find((v) => /^uz/i.test(v.lang)) || voices.find((v) => /^tr|^ru/i.test(v.lang)) || null;
    u.rate = state.settings.voiceRate || 1;
    u.onend = () => onEnd?.();
    speechSynthesis.speak(u);
  },
};

export class Recorder {
  constructor() { this.chunks = []; this.rec = null; this.stream = null; }
  async start(onSilence) {
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const mime = MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : "audio/mp4";
    this.rec = new MediaRecorder(this.stream, { mimeType: mime });
    this.chunks = [];
    this.rec.ondataavailable = (e) => e.data.size && this.chunks.push(e.data);
    this.rec.start(250);
    if (onSilence) this.watchSilence(onSilence);
  }
  watchSilence(cb) {
    const ctx = new AudioContext();
    const an = ctx.createAnalyser();
    ctx.createMediaStreamSource(this.stream).connect(an);
    const data = new Uint8Array(an.fftSize);
    let spoke = false, quietSince = 0;
    const t0 = Date.now();
    const tick = () => {
      if (!this.rec || this.rec.state !== "recording") { ctx.close(); return; }
      an.getByteTimeDomainData(data);
      let peak = 0; for (const v of data) peak = Math.max(peak, Math.abs(v - 128));
      if (peak > 12) { spoke = true; quietSince = 0; }
      else if (spoke) { quietSince ||= Date.now(); if (Date.now() - quietSince > 950) { ctx.close(); cb(); return; } }
      if (Date.now() - t0 > 60_000) { ctx.close(); cb(); return; }
      requestAnimationFrame(tick);
    };
    tick();
  }
  stop() {
    return new Promise((res) => {
      if (!this.rec) return res(null);
      this.rec.onstop = () => {
        this.stream.getTracks().forEach((t) => t.stop());
        res(new Blob(this.chunks, { type: this.rec.mimeType }));
        this.rec = null;
      };
      this.rec.stop();
    });
  }
}
export async function transcribe(blob, lang) {
  const f = new FormData();
  f.append("file", blob, blob.type.includes("mp4") ? "audio.mp4" : "audio.webm");
  f.append("language", lang ?? state.settings.sttLang ?? "uz");
  const d = await api("transcribe", f, { form: true });
  return d.text ?? "";
}

// ---------------------------------------------------------------- router
const routes = [];
export function route(pattern, handler) { routes.push({ pattern, handler }); }
export function go(path) { if (location.hash !== "#" + path) location.hash = path; else render(); }
export async function render() {
  const path = location.hash.replace(/^#/, "") || "/";
  for (const r of routes) {
    const m = path.match(r.pattern);
    if (m) { await r.handler(...m.slice(1)); return; }
  }
  go("/");
}
window.addEventListener("hashchange", render);

// ---------------------------------------------------------------- tariflar
export const PLAN_RANK = { free: 0, pro: 1, ultra: 2, business: 2 };
export const PLAN_NAME = { free: "Free", pro: "Pro", ultra: "Ultra", business: "Ultra" };
export const planOf = () => (state.profile?.plan ?? "free");
/** Free tarifda yopiq studiya bo'limlari (Pro va yuqorida ochiq). */
export const PRO_SECTIONS = { video: "Video", slides: "Prezentatsiya", assign: "Assignmentlar", study: "Study", voice: "Ovoz studiyasi" };
export const sectionLocked = (id) => !isAdmin() && planOf() === "free" && id in PRO_SECTIONS;
export const canUse = (minPlan) => isAdmin() || (PLAN_RANK[planOf()] ?? 0) >= (PLAN_RANK[minPlan] ?? 0);

// ---------------------------------------------------------------- 6 soat / 7 kun limitlari (TZ-04, TZ-30)
export async function myUsage() {
  const { data, error } = await sb.rpc("afeks_my_usage");
  if (error) throw error;
  return data;
}
export const usageOf = (u, f) => (u?.features ?? []).find((x) => x.feature === f);
export function leftOf(st) {
  if (!st) return null;
  if (st.admin) return Infinity;
  return Math.max(0, Math.min(Number(st.h6) - Number(st.used_h6), Number(st.d7) - Number(st.used_d7)));
}
/** Mahalliy vaqt + vaqt mintaqasi yorlig'i (B23). */
export function fmtLocal(iso, withDate = true) {
  if (!iso) return "—";
  const d = new Date(iso);
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const s = d.toLocaleString("uz-UZ", { hour: "2-digit", minute: "2-digit", ...(withDate ? { day: "numeric", month: "short", year: d.getFullYear() !== new Date().getFullYear() ? "numeric" : undefined } : {}) });
  return `${s} (${tz === "Asia/Tashkent" ? "Toshkent vaqti" : tz})`;
}

// ---------------------------------------------------------------- birinchi yuklanish: to'liq logo animatsiyasi (TZ-28)
export function splash() {
  try { if (sessionStorage.getItem("afeks-splash")) return; sessionStorage.setItem("afeks-splash", "1"); } catch { return; }
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches || state.settings?.reduceMotion;
  const el = h("div", { class: "splash" + (reduce ? " static" : ""), role: "status", "aria-label": "AFEKS yuklanmoqda" },
    h("div", { class: "splash-in" }, drawMark("splash-mark"), h("span", { class: "splash-word" }, "afeks"), h("small", {}, "Design")),
    h("button", { class: "splash-skip", type: "button", onclick: () => close() }, "O‘tkazib yuborish"));
  const close = () => { el.classList.add("out"); setTimeout(() => el.remove(), 400); };
  document.body.append(el);
  setTimeout(close, reduce ? 400 : 1700);
}

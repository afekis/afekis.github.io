// AFEKS Design — kirish nuqtasi
import { sb, state, route, render, go, configured, loadProfile, loadAppSettings, applyTheme, $, toast, h, sectionLocked } from "./core.js";
import { loadChats, toggleSide, lockedView } from "./shell.js";
import { landing, login, setupNeeded, legal } from "./landing.js";
import { chatView } from "./chat.js";
import { imageStudio } from "./images.js";
import { videoStudio } from "./video.js";
import { slidesStudio, publicDeck } from "./slides.js";
import { onboarding } from "./onboarding.js";
import { assignmentsView } from "./assign.js";
import { settingsView } from "./settings.js";
import { notifications } from "./notify.js";
import { studyView } from "./study.js";
import { libraryView } from "./library.js";
import { voiceView } from "./voice.js";
import { splash } from "./core.js";

applyTheme();

/** Free tarifda yopiq bo'lim — Pro sahifasi ko'rsatiladi. */
const pro = (id, fn) => (...a) => (sectionLocked(id) ? lockedView(id) : fn(...a));
const authed = (fn) => async (...a) => {
  if (!state.user) {
    const { data } = await sb.auth.getSession();
    if (data.session) await onSession(data.session);
  }
  if (!state.user) { go("/login"); return; }
  if (state.profile?.banned) { $("#app").innerHTML = '<div class="sec"><h1>Akkaunt bloklangan</h1><p class="muted">Savollar uchun: Telegram @amirhonsh</p></div>'; return; }
  const out = await fn(...a);
  if (!state.settings.onboarded) onboarding(); else notifications();
  return out;
};

route(/^\/$/, () => landing());
route(/^\/login(?:\?(.*))?$/, (q) => (state.user ? go("/app") : login(q)));
route(/^\/terms$/, () => legal("terms"));
route(/^\/privacy$/, () => legal("privacy"));
route(/^\/p\/([\w-]+)$/, (id) => publicDeck(id));
route(/^\/app(?:\?(.*))?$/, authed((q) => chatView(null, q ?? "")));
route(/^\/c\/([\w-]+)$/, authed((id) => chatView(id)));
route(/^\/image$/, authed(() => imageStudio()));
route(/^\/video$/, authed(pro("video", () => videoStudio())));
route(/^\/slides(?:\/([\w-]+))?$/, authed(pro("slides", (id) => slidesStudio(id))));
route(/^\/assignments(?:\/([\w-]+))?$/, authed(pro("assign", (id) => assignmentsView(id))));
route(/^\/settings(?:\/([\w-]+))?$/, authed((t) => settingsView(t ?? "general")));
route(/^\/admin(?:\/(\w+))?$/, () => go("/app"));
route(/^\/study(?:\/([\w-]+))?$/, authed(pro("study", (id) => studyView(id))));
route(/^\/library$/, authed(() => libraryView()));
route(/^\/voice(?:\/(\w+))?$/, authed(pro("voice", (t) => voiceView(t ?? "tts"))));
route(/^\/services$/, () => go("/app"));

async function onSession(session) {
  state.session = session;
  state.user = session?.user ?? null;
  if (state.user) {
    await loadProfile();
    await loadChats();
  } else {
    state.profile = null;
    state.chats = [];
  }
}

async function boot() {
  if (!configured) { setupNeeded(); return; }
  // OAuth / email havola xatolari
  const qs = new URLSearchParams(location.search);
  if (qs.get("error_description")) toast("Kirish xatosi: " + qs.get("error_description"), "bad");
  const { data } = await sb.auth.getSession();
  await Promise.all([onSession(data.session), loadAppSettings()]);
  if (location.search) history.replaceState(null, "", location.pathname + location.hash);
  if (state.user && (!location.hash || location.hash === "#/" || location.hash.startsWith("#/login"))) {
    if (qs.has("code") || sessionStorage.getItem("afeks-just-login")) location.hash = "/app";
  }
  sb.auth.onAuthStateChange(async (ev, session) => {
    if (ev === "SIGNED_IN" && session?.user?.id !== state.user?.id) { await onSession(session); if (!location.hash.startsWith("#/app")) go("/app"); }
    if (ev === "SIGNED_OUT") { await onSession(null); go("/"); }
  });
  await render();
}

// Klaviatura yorliqlari
document.addEventListener("keydown", (e) => {
  const mod = e.ctrlKey || e.metaKey;
  if (!mod || !state.user) return;
  if (e.key === "k") { e.preventDefault(); go("/app"); }
  else if (e.key === "b") { e.preventDefault(); toggleSide(); }
  else if (e.key === "/") { e.preventDefault(); document.querySelector(".composer textarea")?.focus(); }
  else if (e.key === ",") { e.preventDefault(); go("/settings"); }
});
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", applyTheme);

// Yangi versiya tekshiruvi: GitHub Pages fayllarni 10 daqiqagacha keshlaydi — eski kod ishlab qolmasin
async function checkVersion(atBoot = false) {
  try {
    const r = await fetch(`./assets/version.json?t=${Date.now()}`, { cache: "no-store" });
    const { v } = await r.json();
    if (!v || !window.AFEKS_VERSION || v === window.AFEKS_VERSION) return;
    const reload = () => { const u = new URL(location.href); u.searchParams.set("v", v); location.replace(u.toString()); };
    if (atBoot) {
      if (sessionStorage.getItem("afeks-reloaded-" + v)) return;   // cheksiz qayta yuklanishdan himoya
      sessionStorage.setItem("afeks-reloaded-" + v, "1");
      return reload();
    }
    if (document.querySelector(".update-bar")) return;
    document.body.append(h("div", { class: "update-bar", role: "status" }, h("span", {}, "AFEKS yangilandi."),
      h("button", { class: "btn primary sm", type: "button", onclick: reload }, "Yangilash")));
  } catch { /* tarmoq xatosi — keyingi safar */ }
}
checkVersion(true);
setInterval(() => checkVersion(false), 5 * 60_000);
addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") checkVersion(false); });

boot().catch((e) => { console.error(e); toast("Yuklashda xato: " + e.message, "bad"); });

// Birinchi tashrifda to'liq logo animatsiyasi (ichki navigatsiyada qayta chiqmaydi)
splash();
// Boshqa tabda promo/tarif o'zgarsa — shu tab ham yangilanadi (TZ-05)
addEventListener("storage", async (e) => {
  if (e.key !== "afeks-plan-ping" || !state.user) return;
  const { loadProfile } = await import("./core.js");
  const { renderSidebar } = await import("./shell.js");
  await loadProfile(); renderSidebar();
});

// AFEKS Design — kirish nuqtasi
import { sb, state, route, render, go, configured, loadProfile, loadAppSettings, applyTheme, $, toast } from "./core.js";
import { loadChats, toggleSide } from "./shell.js";
import { landing, login, setupNeeded, legal } from "./landing.js";
import { chatView } from "./chat.js";
import { imageStudio, videoStudio, slidesStudio } from "./studios.js";
import { assignmentsView } from "./assign.js";
import { settingsView } from "./settings.js";
import { adminView } from "./admin.js";

applyTheme();

const authed = (fn) => async (...a) => {
  if (!state.user) {
    const { data } = await sb.auth.getSession();
    if (data.session) await onSession(data.session);
  }
  if (!state.user) { go("/login"); return; }
  if (state.profile?.banned) { $("#app").innerHTML = '<div class="sec"><h1>Akkaunt bloklangan</h1><p class="muted">Savollar uchun: Telegram @amirhonsh</p></div>'; return; }
  return fn(...a);
};

route(/^\/$/, () => landing());
route(/^\/login(?:\?(.*))?$/, (q) => (state.user ? go("/app") : login(q)));
route(/^\/terms$/, () => legal("terms"));
route(/^\/privacy$/, () => legal("privacy"));
route(/^\/app(?:\?(.*))?$/, authed((q) => chatView(null, q ?? "")));
route(/^\/c\/([\w-]+)$/, authed((id) => chatView(id)));
route(/^\/image$/, authed(() => imageStudio()));
route(/^\/video$/, authed(() => videoStudio()));
route(/^\/slides(?:\/([\w-]+))?$/, authed((id) => slidesStudio(id)));
route(/^\/assignments(?:\/([\w-]+))?$/, authed((id) => assignmentsView(id)));
route(/^\/settings(?:\/(\w+))?$/, authed((t) => settingsView(t ?? "general")));
route(/^\/admin(?:\/(\w+))?$/, authed((t) => adminView(t ?? "overview")));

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

boot().catch((e) => { console.error(e); toast("Yuklashda xato: " + e.message, "bad"); });

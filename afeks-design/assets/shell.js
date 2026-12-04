// Ilova qobig'i: yon panel, yuqori panel, chat tarixi
import { h, $, icon, starLogo, state, sb, go, isAdmin, displayName, toast, saveSettings } from "./core.js";

export const CAPS = [
  { id: "chat", icon: "chat", t: "Aqlli chat", d: "Savol-javob, maslahat, matn yozish, tahlil — o‘zbek, rus, ingliz tillarida.", route: "/app", prompt: "" },
  { id: "image", icon: "image", t: "Rasm yasash", d: "Matndan sifatli rasm: logo, banner, mahsulot surati, illyustratsiya.", route: "/image", prompt: "" },
  { id: "video", icon: "video", t: "AI video", d: "Tavsif yoki rasmdan qisqa video (Seedance, Veo, Colab server).", route: "/video", prompt: "" },
  { id: "slides", icon: "slides", t: "Prezentatsiya", d: "Mavzu → slaydlar + rasmlar + diktor ovozi → Motion video. Gamma uslubida.", route: "/slides", prompt: "" },
  { id: "assign", icon: "book", t: "Assignment", d: "Referat, kurs ishi, maqola — internetdan izlanib, haqiqiy manbalar bilan.", route: "/assignments", prompt: "" },
  { id: "voice", icon: "wave", t: "Ovozli suhbat", d: "Gapiring — AFEKS eshitadi, o‘ylaydi va ovoz bilan javob beradi.", route: "/app?voice=1", prompt: "" },
  { id: "code", icon: "code", t: "Kod yozish", d: "Python, JS, Telegram bot, sayt — kod, tushuntirish va xatolarni tuzatish.", route: "/app", prompt: "Menga Python'da " },
  { id: "translate", icon: "translate", t: "Tarjima", d: "O‘zbek ⇄ rus ⇄ ingliz ⇄ xitoy — tabiiy va aniq tarjima.", route: "/app", prompt: "Quyidagi matnni ingliz tiliga tarjima qil:\n" },
];

export const MODELS = [
  { id: "afeks-2.5", name: "AFEKS 2.5", d: "Tez · kundalik ishlar uchun · bepul" },
  { id: "afeks-3.5-pro", name: "AFEKS 3.5 Pro", d: "Chuqur fikrlaydi · 2 model birga ishlaydi · 1 kredit" },
];

export async function loadChats() {
  if (!state.user) return [];
  const { data } = await sb.from("chats").select("id,title,mode,updated_at,pinned").order("pinned", { ascending: false }).order("updated_at", { ascending: false }).limit(60);
  state.chats = data ?? [];
  return state.chats;
}

function navItem(path, ic, label, active) {
  return h("a", { class: "nav-item" + (active ? " on" : ""), href: "#" + path }, icon(ic), h("span", { class: "t" }, label));
}

function sidebar(active) {
  const p = state.profile ?? {};
  const limits = state.appSettings.limits?.[p.plan ?? "free"] ?? {};
  const max = Math.max(limits.credits_month ?? 30, p.credits ?? 0, 1);
  const chatList = h("div", { class: "nav-sec" }, h("span", {}, "Oxirgi chatlar"));
  if (!state.chats.length) chatList.append(h("small", { class: "muted", style: { padding: "4px 12px" } }, "Hali chat yo‘q"));
  for (const c of state.chats) {
    const del = h("button", { class: "x", type: "button", "aria-label": "Chatni o‘chirish", onclick: async (e) => {
      e.preventDefault(); e.stopPropagation();
      if (!confirm("“" + c.title + "” chatini o‘chirasizmi?")) return;
      await sb.from("chats").delete().eq("id", c.id);
      await loadChats();
      if (location.hash.includes(c.id)) go("/app"); else renderSidebar(active);
    } }, icon("trash"));
    chatList.append(h("a", { class: "nav-item" + (active === "c:" + c.id ? " on" : ""), href: "#/c/" + c.id, title: c.title }, h("span", { class: "t" }, c.title), del));
  }

  return h("aside", { class: "side" + (state.sidebarOpen ? "" : " closed"), id: "side", "aria-label": "Yon panel" },
    h("div", { class: "row" },
      h("a", { class: "logo", href: "#/app" }, starLogo(), "AFEKS Design"),
      h("span", { class: "spacer" }),
      h("button", { class: "icon-btn", type: "button", "aria-label": "Panelni yopish", style: { background: "transparent" }, onclick: toggleSide }, icon("menu"))),
    h("button", { class: "new-chat", type: "button", onclick: () => go("/app") }, icon("plus"), "Yangi chat"),
    h("div", { class: "nav-sec" }, h("span", {}, "Studiyalar"),
      navItem("/app", "chat", "Chat", active === "chat"),
      navItem("/image", "image", "Rasm yasash", active === "image"),
      navItem("/video", "video", "Video", active === "video"),
      navItem("/slides", "slides", "Prezentatsiya", active === "slides"),
      navItem("/assignments", "book", "Assignmentlar", active === "assign")),
    chatList,
    h("div", { class: "credit-box" },
      h("div", { class: "row" }, h("b", {}, "Kreditlar"), h("span", { class: "spacer" }), h("span", {}, h("span", { "data-credits": "" }, p.credits ?? 0), " / ", max)),
      h("div", { class: "bar" }, h("i", { style: { width: Math.min(100, Math.round(((p.credits ?? 0) / max) * 100)) + "%" } })),
      h("div", { class: "row", style: { fontSize: "12px" } },
        h("span", { class: "badge acc" }, (p.plan ?? "free").toUpperCase()),
        p.plan_expires_at ? h("span", { class: "muted" }, "→ " + new Date(p.plan_expires_at).toLocaleDateString("uz-UZ")) : null,
        h("span", { class: "spacer" }),
        h("a", { href: "#/settings/account" }, "Promo-kod"))),
    h("button", { class: "me", type: "button", onclick: (e) => profileMenu(e.currentTarget) },
      h("span", { class: "avatar" }, p.avatar_url ? h("img", { src: p.avatar_url, alt: "" }) : displayName()[0]?.toUpperCase()),
      h("span", { class: "col", style: { gap: "0" } }, h("b", { style: { fontSize: "14px" } }, displayName()), h("small", { class: "muted" }, p.email?.endsWith("@telegram.afeks.uz") ? "Telegram" : p.email ?? ""))));
}

function profileMenu(anchor) {
  document.querySelectorAll(".menu").forEach((m) => m.remove());
  const r = anchor.getBoundingClientRect();
  const m = h("div", { class: "menu", style: { left: r.left + "px", bottom: window.innerHeight - r.top + 6 + "px" } },
    h("a", { href: "#/settings" }, icon("settings"), "Sozlamalar"),
    h("button", { type: "button", onclick: () => saveSettings({ theme: document.documentElement.dataset.theme === "dark" ? "light" : "dark" }) },
      icon(document.documentElement.dataset.theme === "dark" ? "sun" : "moon"), "Mavzuni almashtirish"),
    isAdmin() ? h("a", { href: "#/admin" }, icon("shield"), "Admin panel") : null,
    h("a", { href: "#/" }, icon("globe"), "Bosh sahifa"),
    h("button", { type: "button", onclick: async () => { await sb.auth.signOut(); location.hash = "/"; location.reload(); } }, icon("logout"), "Chiqish"));
  document.body.append(m);
  setTimeout(() => document.addEventListener("click", function off(e) { if (!m.contains(e.target)) { m.remove(); document.removeEventListener("click", off); } }), 0);
}

export function toggleSide() {
  state.sidebarOpen = !state.sidebarOpen;
  $("#side")?.classList.toggle("closed", !state.sidebarOpen);
}

let currentActive = "";
export function renderSidebar(active = currentActive) {
  currentActive = active;
  const old = $("#side");
  if (old) old.replaceWith(sidebar(active));
}

/** Qobiqni chizadi va asosiy maydonni qaytaradi */
export function shell(active, title, topRight = []) {
  currentActive = active;
  const app = $("#app");
  app.innerHTML = "";
  const main = h("main", { class: "main" },
    h("div", { class: "topbar" },
      h("button", { class: "icon-btn", type: "button", "aria-label": "Yon panel", style: { background: "transparent" }, onclick: toggleSide }, icon("menu")),
      h("span", { class: "title" }, title),
      h("span", { class: "spacer" }), topRight),
    state.appSettings.announcement ? h("div", { class: "notice", style: { margin: "0 20px" } }, state.appSettings.announcement) : null,
    h("div", { class: "view", id: "view" }));
  app.append(h("div", { class: "shell" }, sidebar(active), main));
  if (window.innerWidth <= 860 && state.sidebarOpen) { state.sidebarOpen = false; $("#side").classList.add("closed"); }
  return $("#view");
}

export function needCredits(e) {
  if (e?.code === "credits") toast(e.message + " — Sozlamalar → Hisob bo‘limida promo-kod kiriting.", "bad");
  else toast(e.message || String(e), "bad");
}

// Ilova qobig'i: yon panel (Claude uslubida), yuqori panel, chat tarixi
import { h, $, icon, logo, state, sb, go, isAdmin, displayName, saveSettings, toast, PLAN_NAME, planOf, sectionLocked, PRO_SECTIONS } from "./core.js";

export const CAPS = [
  { id: "chat", icon: "chat", t: "Aqlli chat", d: "Savol-javob, maslahat, matn, tahlil — o‘zbek, rus, ingliz tillarida.", route: "/app", prompt: "" },
  { id: "web", icon: "globe", t: "Veb-qidiruv", d: "Internetdan eng so‘nggi ma’lumotni manbalari bilan topadi.", route: "/app", prompt: "", web: true },
  { id: "image", icon: "image", t: "Rasm yasash", d: "Logo, banner, mahsulot surati, illyustratsiya.", route: "/image" },
  { id: "video", icon: "video", t: "Video", d: "Motion video kod orqali: rasmlar, animatsiya va ovoz bilan.", route: "/video" },
  { id: "slides", icon: "slides", t: "Prezentatsiya", d: "Gamma uslubida — ko‘z oldingizda tayyorlanadi.", route: "/slides" },
  { id: "assign", icon: "book", t: "Assignment", d: "Referat, kurs ishi — internetdan izlanib, manbalar bilan.", route: "/assignments" },
  { id: "voice", icon: "wave", t: "Ovozli suhbat", d: "Gapiring — AFEKS ovoz bilan javob beradi.", route: "/app?voice=1" },
  { id: "code", icon: "code", t: "Kod yozish", d: "Python, JS, bot, sayt — kod va tushuntirish.", route: "/app", prompt: "Menga Python'da " },
];

export const MODELS = [
  { id: "afeks-2.5", name: "AFEKS 2.5", d: "Kundalik ishlar uchun tezkor model", plan: "free" },
  { id: "afeks-3.1-pro", name: "AFEKS 3.1 Pro", d: "Chuqurroq fikrlaydi, murakkab vazifalar", plan: "pro" },
  { id: "afeks-3.5-pro", name: "AFEKS 3.5 Pro", d: "Eng kuchli: avval reja, keyin javob", plan: "ultra" },
  { id: "afeks-2.5-flash", name: "AFEKS 2.5 Flash", d: "Eng tez: qisqa savol-javoblar uchun", plan: "free" },
  { id: "afeks-kod", name: "AFEKS Kod", d: "Dasturlash: to‘liq kod va xatolarni topish", plan: "free" },
  { id: "afeks-tarjimon", name: "AFEKS Tarjimon", d: "Tarjima va tahrir: o‘zbek, rus, ingliz, xitoy…", plan: "free" },
  { id: "afeks-fikr", name: "AFEKS Fikr", d: "Matematika va mantiq: qadamma-qadam yechim", plan: "pro" },
  // Premium (OpenRouter) — har xabar ball oladi
  { id: "afeks-luna", name: "Afeks Luna", d: "Tezkor: savol-javob, qisqa matn, g‘oya", plan: "pro", ball: 1 },
  { id: "afeks-deepseek", name: "DeepSeek V4.1 Flash", d: "Tezkor va arzon: kundalik vazifalar", plan: "pro", ball: 1 },
  { id: "afeks-kimi", name: "Afeks Kimi Pro", d: "Murakkab kod, algoritm, texnik reja", plan: "pro", ball: 4 },
  { id: "afeks-sonnet", name: "Afeks Sonnet", d: "Tabiiy matn, esse, tahrir, Humanizer", plan: "pro", ball: 5 },
  { id: "afeks-sol", name: "Afeks Sol", d: "Chuqur tahlil, katta kontekst", plan: "pro", ball: 5 },
  { id: "afeks-neon", name: "Afeks Neon", d: "Chuqur tahlil (Gemini 4), katta hujjatlar", plan: "pro", ball: 5 },
  { id: "afeks-opus", name: "Afeks Opus", d: "Eng og‘ir va nozik tahlillar", plan: "ultra", ball: 10 },
];
/** Tanlash ro'yxatida tarif bo'yicha tartib */
export const MODELS_SORTED = () => [...MODELS].sort((a, b) => ({ free: 0, pro: 1, ultra: 2 }[a.plan] - { free: 0, pro: 1, ultra: 2 }[b.plan]));

export async function loadChats() {
  if (!state.user) return [];
  const { data } = await sb.from("chats").select("id,title,mode,updated_at,pinned").order("pinned", { ascending: false }).order("updated_at", { ascending: false }).limit(60);
  state.chats = data ?? [];
  return state.chats;
}

function navItem(path, ic, label, active, badge = null, id = null) {
  const lock = id && sectionLocked(id);
  return h("a", { class: "nav-item" + (active ? " on" : "") + (lock ? " locked" : ""), href: "#" + path, title: lock ? `${label} — Pro tarifda` : null }, icon(ic), h("span", { class: "t" }, label),
    lock ? h("span", { class: "nav-badge pro" }, icon("lock"), "Pro") : badge ? h("span", { class: "nav-badge" }, badge) : null);
}

function sidebar(active) {
  const p = state.profile ?? {};
  const plan = planOf();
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
    h("div", { class: "row", style: { flexWrap: "nowrap" } },
      logo("#/app", ""), h("span", { class: "spacer" }),
      h("button", { class: "icon-btn", type: "button", "aria-label": "Panelni yopish", style: { background: "transparent" }, onclick: toggleSide }, icon("menu"))),
    h("nav", { class: "nav-top", "aria-label": "Asosiy" },
      h("button", { class: "nav-item", type: "button", onclick: () => go("/app") }, icon("plus"), h("span", { class: "t" }, "Yangi")),
      h("button", { class: "nav-item", type: "button", onclick: () => quickSearch() }, icon("search"), h("span", { class: "t" }, "Qidirish")),
      navItem("/library", "folder", "Loyihalar", active === "library"),
      navItem("/app", "chat", "Chat", active === "chat"),
      navItem("/image", "image", "Rasmlar", active === "image"),
      navItem("/video", "video", "Video", active === "video", null, "video"),
      navItem("/slides", "slides", "Prezentatsiya", active === "slides", null, "slides"),
      navItem("/assignments", "book", "Assignmentlar", active === "assign", null, "assign"),
      navItem("/study", "star", "Study", active === "study", "Beta", "study"),
      navItem("/voice", "wave", "Ovoz studiyasi", active === "voice", "Yangi", "voice")),
    chatList,
    h("div", { class: "side-foot" },
      plan === "free" ? h("a", { class: "upgrade", href: "#/settings/billing" }, icon("bolt"), h("span", {}, h("b", {}, "Pro’ga o‘tish"), h("small", {}, "Kuchliroq modellar va ko‘proq limit"))) : null,
      h("button", { class: "me", type: "button", onclick: (e) => profileMenu(e.currentTarget) },
        h("span", { class: "avatar" }, p.avatar_url ? h("img", { src: p.avatar_url, alt: "" }) : (displayName()[0]?.toUpperCase() || icon("chat"))),
        h("span", { class: "col grow", style: { gap: "0", minWidth: 0 } },
          h("b", { style: { fontSize: "14px", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" } }, displayName() || p.phone || "Profil"),
          h("small", { class: "muted" }, `${PLAN_NAME[plan]} tarif`)),
        h("span", { class: "plan-badge plan-" + plan }, PLAN_NAME[plan]))));
}

/** Tezkor qidiruv: chatlar, xizmatlar va kutubxona bo'yicha. */
export function quickSearch() {
  const SERV = [["/app", "chat", "Chat"], ["/image", "image", "Rasmlar"], ["/video", "video", "Video"], ["/slides", "slides", "Prezentatsiya"], ["/assignments", "book", "Assignmentlar"], ["/study", "star", "Study"], ["/voice", "wave", "Ovoz studiyasi"], ["/library", "folder", "Loyihalar"], ["/settings", "settings", "Sozlamalar"]];
  const bg = h("div", { class: "modal-bg qs-bg", onclick: (e) => { if (e.target === bg) bg.remove(); } });
  const list = h("div", { class: "qs-list", role: "listbox" });
  const inp = h("input", { class: "qs-input", placeholder: "Chat, xizmat yoki loyihani qidiring…", "aria-label": "Qidirish" });
  const draw = () => {
    const q = inp.value.trim().toLowerCase();
    const sv = SERV.filter(([, , l]) => !q || l.toLowerCase().includes(q));
    const ch = state.chats.filter((c) => !q || String(c.title).toLowerCase().includes(q)).slice(0, 12);
    list.replaceChildren(
      ...(sv.length ? [h("small", { class: "qs-sec" }, "Xizmatlar"), ...sv.map(([p, ic, l]) => h("a", { class: "qs-item", href: "#" + p, onclick: () => bg.remove() }, icon(ic), l))] : []),
      ...(ch.length ? [h("small", { class: "qs-sec" }, "Chatlar"), ...ch.map((c) => h("a", { class: "qs-item", href: "#/c/" + c.id, onclick: () => bg.remove() }, icon("chat"), c.title))] : []),
      q ? h("a", { class: "qs-item", href: "#/library", onclick: () => { sessionStorage.setItem("afeks-lib-q", inp.value.trim()); bg.remove(); } }, icon("folder"), `Loyihalardan qidirish: «${inp.value.trim()}»`) : null);
  };
  inp.oninput = draw;
  inp.onkeydown = (e) => { if (e.key === "Escape") bg.remove(); if (e.key === "Enter") list.querySelector("a")?.click(); };
  bg.append(h("div", { class: "qs-box", role: "dialog", "aria-modal": "true", "aria-label": "Qidirish" }, h("div", { class: "row qs-head" }, icon("search"), inp), list));
  document.body.append(bg); draw(); inp.focus();
}

function profileMenu(anchor) {
  document.querySelectorAll(".menu").forEach((m) => m.remove());
  const r = anchor.getBoundingClientRect();
  const item = (href, ic, label) => h("a", { href, onclick: () => m.remove() }, icon(ic), label);
  const m = h("div", { class: "menu", style: { left: r.left + "px", bottom: window.innerHeight - r.top + 6 + "px", minWidth: Math.max(240, r.width) + "px" } },
    h("div", { class: "menu-head" }, h("b", {}, displayName() || state.profile?.phone || "Profil"), h("small", { class: "muted" }, state.profile?.email?.includes("@phone.afeks.uz") ? state.profile?.phone : state.profile?.email)),
    item("#/settings", "settings", "Sozlamalar"),
    item("#/settings/billing", "gift", "Tarif va hisobni to‘ldirish"),
    item("#/settings/usage", "bolt", "Foydalanish limiti"),
    item("#/settings/privacy", "shield", "Maxfiylik"),
    item("#/settings/security", "shield", "Xavfsizlik"),
    h("button", { type: "button", onclick: () => { saveSettings({ theme: document.documentElement.dataset.theme === "dark" ? "light" : "dark" }); m.remove(); } },
      icon(document.documentElement.dataset.theme === "dark" ? "sun" : "moon"), "Mavzuni almashtirish"),
    item("#/", "globe", "Bosh sahifa"),
    h("a", { href: "https://t.me/amirhonsh", target: "_blank", rel: "noopener" }, icon("tg"), "Yordam"),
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

/** Free tarifda yopiq bo'lim sahifasi. */
const LOCK_INFO = {
  video: ["video", "AI ssenariy, rasmlar, animatsiya va diktor ovozi bilan tayyor video."],
  slides: ["slides", "Faktlarga asoslangan, manbali va rasmli prezentatsiyalar, PPTX va video eksport."],
  assign: ["book", "Referat va kurs ishlari — internetdan izlanib, manbalar bilan."],
  study: ["star", "Imtihongacha shaxsiy reja, video darslar, testlar va AI bilan speaking mashqi."],
  voice: ["wave", "Hissiyotli AI ovoz, o‘z ovozingizni klonlash va matnni ovozga aylantirish."],
};
export function lockedView(id) {
  const [ic, d] = LOCK_INFO[id] ?? ["lock", ""];
  const view = shell(id, PRO_SECTIONS[id] ?? "");
  view.append(h("div", { class: "wrap" }, h("div", { class: "lock-page" },
    h("div", { class: "lock-ic" }, icon(ic), h("span", {}, icon("lock"))),
    h("h1", {}, `${PRO_SECTIONS[id]} — Pro tarifda`),
    h("p", { class: "muted" }, d),
    h("p", { class: "muted" }, "Free tarifda chat va rasm yaratish ochiq. Bu bo‘lim Pro yoki Ultra tarif ulanganda ishlaydi."),
    h("div", { class: "row", style: { justifyContent: "center" } },
      h("a", { class: "btn", href: "#/app" }, "Chatga qaytish"),
      h("a", { class: "btn primary", href: "#/settings/billing" }, icon("bolt"), "Pro’ni ochish")))));
}

/** Limit yoki tarif xatosi — aniq qaysi chegara, qancha qoldi va qachon bo'shashi (TZ-04). */
export function needCredits(e) {
  if (e?.code === "plan_section") { location.hash = "#/settings/billing"; toast(e.message, "bad"); return; }
  if (["limit_h6", "limit_d7", "plan"].includes(e?.code)) {
    import("./core.js").then(({ modal }) => {
      const st = e.state ?? {};
      const m = modal(e.code === "plan" ? "Tarifingizda mavjud emas" : "Limit yetdi", h("div", { class: "col" },
        h("p", { style: { margin: 0, lineHeight: 1.55 } }, e.message),
        st.h6 != null ? h("div", { class: "kpis" },
          h("div", { class: "kpi" }, h("span", {}, "So‘nggi 6 soat"), h("b", {}, `${st.used_h6}/${st.h6}`), h("small", { class: "muted" }, st.unit ?? "")),
          h("div", { class: "kpi" }, h("span", {}, "So‘nggi 7 kun"), h("b", {}, `${st.used_d7}/${st.d7}`), h("small", { class: "muted" }, st.unit ?? ""))) : null),
        [h("a", { class: "btn", href: "#/settings/usage", onclick: () => m.close() }, "Foydalanish"), h("a", { class: "btn primary", href: "#/settings/billing", onclick: () => m.close() }, "Tariflarni ko‘rish")]);
    });
  } else if (e?.name !== "AbortError") toast(e?.message || String(e), "bad");
}

export function upgradeModal(model) {
  import("./core.js").then(({ modal }) => {
    const need = model.plan === "ultra" ? "Ultra" : "Pro";
    const m = modal(`${model.name} — ${need} tarifda`, h("div", { class: "col" },
      h("p", { style: { margin: 0 } }, `${model.name} — ${model.d.toLowerCase()}. Bu model ${need} tarif ochilganda ishlaydi.`),
      h("ul", { class: "muted", style: { margin: 0, paddingLeft: "18px" } }, h("li", {}, "Kuchliroq va chuqurroq javoblar"), h("li", {}, "Har bir imkoniyat uchun kattaroq 6 soat / 7 kun limiti"), h("li", {}, "Ustuvor navbat"))),
      [h("button", { class: "btn", type: "button", onclick: () => m.close() }, "Keyinroq"), h("a", { class: "btn primary", href: "#/settings/billing", onclick: () => m.close() }, `${need}’ni ochish`)]);
  });
}

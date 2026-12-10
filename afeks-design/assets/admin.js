// AFEKS Design — alohida admin panel (maxfiy havola, parol + Telegram kod). Ilova ichidagi sessiyadan mustaqil.
import { h, icon, toast, modal, fmtDate, ago, CONFIG, applyTheme } from "./core.js";

const URL0 = `${CONFIG.SUPABASE_URL}/functions/v1/afeks-admin`;
const TK = "afeks-admin-token";
const som = (n) => Number(n ?? 0).toLocaleString("ru-RU") + " so‘m";
let root;

async function adm(action, body = {}) {
  const r = await fetch(`${URL0}/${action}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: CONFIG.SUPABASE_ANON_KEY, Authorization: `Bearer ${CONFIG.SUPABASE_ANON_KEY}`, "x-admin-token": sessionStorage.getItem(TK) ?? "" },
    body: JSON.stringify(body),
  });
  const d = await r.json().catch(() => ({}));
  if (r.status === 401 && d.code === "auth") { sessionStorage.removeItem(TK); loginView(); throw new Error(d.error); }
  if (!r.ok || d.error) throw new Error(d.error || `Xato ${r.status}`);
  return d;
}
const safe = (fn) => async (...a) => { try { return await fn(...a); } catch (e) { toast(e.message, "bad"); } };

// ================================================================ kirish
function loginView() {
  root.replaceChildren();
  const pw = h("input", { class: "input", type: "password", autocomplete: "current-password", placeholder: "Admin parol", "aria-label": "Admin parol" });
  const err = h("div", { class: "notice bad hidden", role: "alert" });
  const box = h("div", { class: "col", style: { gap: "12px" } });
  const showErr = (m) => { err.textContent = m; err.classList.remove("hidden"); };
  const btn = h("button", { class: "btn primary lg", type: "submit" }, "Davom etish");
  box.append(h("form", { class: "col", style: { gap: "12px" }, onsubmit: async (e) => {
    e.preventDefault(); err.classList.add("hidden"); btn.disabled = true;
    try {
      const d = await fetch(`${URL0}/login`, { method: "POST", headers: { "Content-Type": "application/json", apikey: CONFIG.SUPABASE_ANON_KEY, Authorization: `Bearer ${CONFIG.SUPABASE_ANON_KEY}` }, body: JSON.stringify({ password: pw.value }) }).then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error); return j; });
      codeStep(d);
    } catch (e2) { showErr(e2.message); btn.disabled = false; }
  } }, pw, btn));
  function codeStep(d) {
    const code = h("input", { class: "input otp", inputmode: "numeric", maxlength: "6", autocomplete: "one-time-code", placeholder: "• • • • • •", "aria-label": "Telegram kodi" });
    const vbtn = h("button", { class: "btn primary lg", type: "submit" }, "Kirish");
    box.replaceChildren(
      d.linking ? h("div", { class: "col" }, h("div", { class: "notice" }, "Birinchi kirish: Telegram akkauntingizni admin panelga bog‘lang. Bog‘langandan keyin kod faqat shu akkauntga keladi."),
        h("a", { class: "btn lg", href: d.link, target: "_blank", rel: "noopener" }, icon("tg"), "Telegram’da bog‘lash va kod olish"))
        : h("div", { class: "notice" }, "Kod Telegram’ingizga yuborildi."),
      h("form", { class: "col", style: { gap: "12px" }, onsubmit: async (e) => {
        e.preventDefault(); err.classList.add("hidden"); vbtn.disabled = true;
        try {
          const r = await fetch(`${URL0}/verify`, { method: "POST", headers: { "Content-Type": "application/json", apikey: CONFIG.SUPABASE_ANON_KEY, Authorization: `Bearer ${CONFIG.SUPABASE_ANON_KEY}` }, body: JSON.stringify({ nonce: d.nonce, code: code.value }) });
          const j = await r.json(); if (!r.ok) throw new Error(j.error);
          sessionStorage.setItem(TK, j.token); app();
        } catch (e2) { showErr(e2.message); vbtn.disabled = false; }
      } }, code, vbtn), err);
    code.addEventListener("input", () => { code.value = code.value.replace(/\D/g, "").slice(0, 6); if (code.value.length === 6) code.form.requestSubmit(); });
    code.focus();
  }
  root.append(h("div", { class: "auth2" }, h("div", { class: "card2" },
    h("div", { class: "adm-lock" }, icon("shield")), h("h1", {}, "AFEKS boshqaruv"), h("p", { class: "sub" }, "Parol va Telegram kodi bilan himoyalangan."), box, err)));
  pw.focus();
}

// ================================================================ asosiy
const TABS = [["overview", "Umumiy", "bolt"], ["users", "Foydalanuvchilar", "chat"], ["messages", "Xabar va takliflar", "mail"], ["ads", "Reklama", "star"], ["payments", "To‘lovlar", "gift"], ["promo", "Promo-kodlar", "gift"], ["pricing", "Narx va tariflar", "settings"], ["api", "API va modellar", "code"], ["issues", "Muammolar", "shield"], ["gens", "Generatsiyalar", "image"], ["config", "Sozlamalar", "settings"], ["security", "Xavfsizlik", "shield"]];
let tab = "overview";
const selected = new Set();

function app() {
  root.replaceChildren();
  const body = h("main", { class: "adm-body" });
  const nav = h("nav", { class: "adm-nav" },
    h("div", { class: "adm-brand" }, h("img", { src: "assets/brand/mark-256.png", alt: "" }), h("b", {}, "AFEKS"), h("span", { class: "plan-badge" }, "Admin")),
    TABS.map(([id, l, ic]) => h("button", { type: "button", class: id === tab ? "on" : "", onclick: () => { tab = id; app(); } }, icon(ic), l)),
    h("button", { type: "button", class: "adm-out", onclick: safe(async () => { await adm("logout"); sessionStorage.removeItem(TK); loginView(); }) }, icon("logout"), "Chiqish"));
  root.append(h("div", { class: "adm" }, nav, body));
  const title = TABS.find((t) => t[0] === tab)?.[1];
  body.append(h("h1", { class: "adm-title" }, title));
  ({ overview, users, messages, ads, payments, promo, pricing, api, issues, gens, config, security }[tab])(body);
}

// ---------------------------------------------------------------- Umumiy
async function overview(b) {
  const s = await adm("stats").catch((e) => toast(e.message, "bad"));
  if (!s) return;
  const k = (l, v, sub) => h("div", { class: "kpi" }, h("span", {}, l), h("b", {}, v), sub ? h("small", { class: "muted" }, sub) : null);
  const max = Math.max(1, ...(s.by_day ?? []).map((x) => x.n));
  b.append(
    h("div", { class: "kpis" }, k("Foydalanuvchilar", s.users, `+${s.users_today} bugun · +${s.users_week} hafta`), k("Pullik", s.paid), k("Bu oy tushum", som(s.revenue_month)), k("Kutilayotgan to‘lov", s.pending_payments),
      k("Bugungi xabarlar", s.messages_today), k("Bugungi generatsiya", s.gens_today, `${s.errors_today} xato`), k("Ochiq muammolar", s.open_issues)),
    h("h3", { class: "set-sub" }, "Yangi foydalanuvchilar (14 kun)"),
    h("div", { class: "adm-chart" }, (s.by_day ?? []).map((x) => h("div", { title: `${x.d}: ${x.n}` }, h("i", { style: { height: Math.round((x.n / max) * 100) + "%" } }), h("small", {}, String(x.d).slice(5))))),
    h("h3", { class: "set-sub" }, "7 kunlik generatsiyalar"),
    h("div", { class: "kpis" }, Object.entries(s.by_kind ?? {}).map(([kk, n]) => k(kk, n))));
}

// ---------------------------------------------------------------- Foydalanuvchilar
async function users(b) {
  let page = 0, q = "", plan = "";
  const box = h("div", {});
  const bulk = h("div", { class: "row" });
  const search = h("input", { class: "input", placeholder: "Email, ism yoki telefon…", style: { maxWidth: "320px" }, oninput: (e) => { q = e.target.value; clearTimeout(search._t); search._t = setTimeout(() => { page = 0; load(); }, 350); } });
  const planSel = h("select", { class: "select", style: { width: "auto" }, onchange: (e) => { plan = e.target.value; page = 0; load(); } }, [["", "Barcha tariflar"], ["free", "Free"], ["pro", "Pro"], ["ultra", "Ultra"]].map(([v, l]) => h("option", { value: v }, l)));
  const drawBulk = () => bulk.replaceChildren(selected.size ? h("span", { class: "badge acc" }, `${selected.size} ta tanlandi`) : null,
    selected.size ? h("button", { class: "btn primary sm", type: "button", onclick: () => { tab = "messages"; app(); } }, icon("mail"), "Tanlanganlarga xabar / taklif") : null,
    selected.size ? h("button", { class: "btn sm", type: "button", onclick: () => { selected.clear(); load(); } }, "Tozalash") : null);
  async function load() {
    const d = await adm("users", { page, q, plan }).catch((e) => toast(e.message, "bad"));
    if (!d) return;
    drawBulk();
    box.replaceChildren(h("div", { class: "tbl-wrap" }, h("table", { class: "tbl" },
      h("thead", {}, h("tr", {}, ["", "Foydalanuvchi", "Tarif", "Kredit", "Faollik (30 kun)", "Oxirgi faollik", "Qo‘shilgan", ""].map((t) => h("th", {}, t)))),
      h("tbody", {}, d.users.map((u) => {
        const cb = h("input", { type: "checkbox", checked: selected.has(u.id), "aria-label": "Tanlash", onchange: (e) => { e.target.checked ? selected.add(u.id) : selected.delete(u.id); drawBulk(); } });
        return h("tr", { class: u.banned ? "muted" : "" }, h("td", {}, cb),
          h("td", {}, h("b", {}, u.full_name || "—"), h("br"), h("small", { class: "muted" }, u.email?.endsWith(".afeks.uz") ? (u.phone ?? "Telegram") : u.email), u.telegram_id ? h("span", { class: "badge", style: { marginLeft: "6px" } }, "TG") : null, u.role === "admin" ? h("span", { class: "badge acc", style: { marginLeft: "6px" } }, "admin") : null),
          h("td", {}, h("span", { class: "plan-badge plan-" + u.plan }, u.plan), u.plan_expires_at ? h("small", { class: "muted", style: { display: "block" } }, "→ " + fmtDate(u.plan_expires_at).slice(0, 10)) : null),
          h("td", {}, h("b", {}, u.credits)), h("td", {}, u.requests_30d), h("td", { class: "muted" }, u.last_active ? ago(u.last_active) : "—"), h("td", { class: "muted" }, fmtDate(u.created_at).slice(0, 10)),
          h("td", {}, h("div", { class: "row", style: { flexWrap: "nowrap" } },
            h("button", { class: "btn sm", type: "button", onclick: () => editUser(u, load) }, "Tahrirlash"),
            h("button", { class: "btn sm", type: "button", title: "Shaxsiy xabar", onclick: () => { selected.clear(); selected.add(u.id); tab = "messages"; app(); } }, icon("mail")))));
      })))),
      h("div", { class: "row", style: { marginTop: "12px" } }, h("span", { class: "muted" }, `Jami: ${d.count}`), h("span", { class: "spacer" }),
        h("button", { class: "btn sm", type: "button", disabled: page === 0, onclick: () => { page--; load(); } }, icon("left")), h("span", {}, `${page + 1}`),
        h("button", { class: "btn sm", type: "button", disabled: (page + 1) * 50 >= d.count, onclick: () => { page++; load(); } }, icon("right"))));
  }
  b.append(h("div", { class: "row", style: { marginBottom: "12px" } }, search, planSel, h("span", { class: "spacer" }), bulk), box);
  load();
}

function editUser(u, reload) {
  const credits = h("input", { class: "input", type: "number", value: u.credits });
  const plan = h("select", { class: "select" }, ["free", "pro", "ultra"].map((p) => h("option", { selected: p === u.plan }, p)));
  const exp = h("input", { class: "input", type: "date", value: u.plan_expires_at ? u.plan_expires_at.slice(0, 10) : "" });
  const banned = h("input", { type: "checkbox", checked: u.banned });
  const info = h("div", { class: "muted", style: { fontSize: "13px" } }, "Yuklanmoqda…");
  adm("user-detail", { id: u.id }).then((d) => info.replaceChildren(
    h("div", {}, `Chatlar: ${d.chats ?? 0} · Generatsiyalar (oxirgi 30): ${d.gens?.length ?? 0} · To‘lovlar: ${d.payments?.length ?? 0}`),
    ...(d.gens ?? []).slice(0, 6).map((g) => h("div", { class: "ell" }, `${ago(g.created_at)} · ${g.kind} · ${g.status} · ${g.prompt ?? ""}`)))).catch(() => {});
  const m = modal(u.full_name || u.email, h("div", { class: "col" },
    h("small", { class: "muted" }, u.email, u.phone ? " · " + u.phone : ""),
    h("label", { class: "field" }, "Kreditlar", credits), h("label", { class: "field" }, "Tarif", plan), h("label", { class: "field" }, "Tarif tugash sanasi", exp),
    h("label", { class: "row" }, h("span", { class: "switch" }, banned, h("span", {})), "Bloklangan"), info),
  [h("button", { class: "btn primary", type: "button", onclick: safe(async () => {
    await adm("user-update", { id: u.id, credits: Number(credits.value), plan: plan.value, plan_expires_at: exp.value ? new Date(exp.value + "T23:59:59").toISOString() : null, banned: banned.checked });
    toast("Saqlandi"); m.close(); reload();
  }) }, "Saqlash")]);
}

// ---------------------------------------------------------------- Xabar va takliflar
async function messages(b) {
  const f = { kind: "offer", title: "", body: "", cta_label: "", cta_url: "", promo_code: "", app: true, telegram: true, when: "", expires: "", target: selected.size ? "selected" : "all", plan: "" };
  const inp = (k, ph, type = "text") => { const el = h(type === "textarea" ? "textarea" : "input", { class: type === "textarea" ? "textarea" : "input", rows: "4", type, placeholder: ph, oninput: (e) => (f[k] = e.target.value) }); el.value = f[k]; return el; };
  const chk = (k, l) => h("label", { class: "row", style: { fontSize: "14px" } }, h("input", { type: "checkbox", checked: f[k], onchange: (e) => (f[k] = e.target.checked) }), l);
  const targetSel = h("select", { class: "select", onchange: (e) => (f.target = e.target.value) },
    [["selected", `Tanlangan foydalanuvchilar (${selected.size})`], ["all", "Hammaga"], ["plan", "Tarif bo‘yicha"]].map(([v, l]) => h("option", { value: v, selected: v === f.target, disabled: v === "selected" && !selected.size }, l)));
  const planSel = h("select", { class: "select", onchange: (e) => (f.plan = e.target.value) }, ["free", "pro", "ultra"].map((p) => h("option", {}, p)));
  f.plan = "free";
  const list = h("div", {});
  const sendBtn = h("button", { class: "btn primary", type: "button" }, icon("send"), "Yuborish");
  sendBtn.onclick = safe(async () => {
    if (!f.title.trim()) return toast("Sarlavha yozing", "bad");
    const channels = [f.app && "app", f.telegram && "telegram"].filter(Boolean);
    const payload = { kind: f.kind, title: f.title, body: f.body, cta_label: f.cta_label, cta_url: f.cta_url, promo_code: f.promo_code, channels,
      send_at: f.when ? new Date(f.when).toISOString() : null, expires_at: f.expires ? new Date(f.expires).toISOString() : null };
    if (f.target === "selected") payload.user_ids = [...selected];
    if (f.target === "plan") payload.audience_plan = f.plan;
    if (f.target !== "selected" && !confirm(f.target === "all" ? "Barcha foydalanuvchilarga yuborilsinmi?" : `${f.plan} tarifidagi hammaga yuborilsinmi?`)) return;
    sendBtn.disabled = true;
    const d = await adm("notify", payload).finally(() => (sendBtn.disabled = false));
    toast(`Yaratildi: ${d.created}${d.tg_sent ? ` · Telegram: ${d.tg_sent}` : ""}${f.when ? " · rejalashtirildi" : ""}`);
    if (f.target === "selected") selected.clear();
    load();
  });
  b.append(h("div", { class: "adm-grid" },
    h("div", { class: "card col" },
      h("b", {}, "Yangi xabar yoki taklif"),
      h("div", { class: "row" }, h("label", { class: "field grow" }, "Kimga", targetSel), h("label", { class: "field" }, "Tarif", planSel),
        h("label", { class: "field" }, "Turi", h("select", { class: "select", onchange: (e) => (f.kind = e.target.value) }, [["offer", "Taklif"], ["message", "Xabar"], ["update", "Yangilik"]].map(([v, l]) => h("option", { value: v }, l))))),
      h("label", { class: "field" }, "Sarlavha", inp("title", "Masalan: Siz uchun Pro tarifga 50% chegirma")),
      h("label", { class: "field" }, "Matn", inp("body", "Taklif tafsilotlari…", "textarea")),
      h("div", { class: "row" }, h("label", { class: "field grow" }, "Tugma matni", inp("cta_label", "Pro’ni ochish")), h("label", { class: "field grow" }, "Tugma havolasi", inp("cta_url", "https://afekis.github.io/afeks-design/#/settings/billing"))),
      h("label", { class: "field" }, "Promo-kod (ixtiyoriy)", inp("promo_code", "PRO50")),
      h("div", { class: "row" }, h("label", { class: "field grow" }, "Qachon (bo‘sh — hozir)", inp("when", "", "datetime-local")), h("label", { class: "field grow" }, "Amal qilish muddati", inp("expires", "", "datetime-local"))),
      h("div", { class: "row" }, h("span", { class: "muted" }, "Qayerda:"), chk("app", "Saytda (oyna)"), chk("telegram", "Telegram bot orqali")),
      h("small", { class: "muted" }, "Telegram — faqat telefon/Telegram orqali kirgan foydalanuvchilarga boradi. Rejalashtirilgan xabarlar har 5 daqiqada yuboriladi."),
      h("div", {}, sendBtn)),
    h("div", {}, h("b", {}, "Yuborilganlar"), list)));
  async function load() {
    const d = await adm("notifications").catch(() => []);
    list.replaceChildren(...(d.length ? d.map((n) => h("div", { class: "adm-msg" },
      h("div", { class: "row" }, h("span", { class: "badge acc" }, n.kind), h("b", { class: "grow ell" }, n.title),
        h("button", { class: "icon-btn sm danger", type: "button", "aria-label": "O‘chirish", onclick: safe(async () => { if (confirm("O‘chirilsinmi?")) { await adm("notification-delete", { id: n.id }); load(); } }) }, icon("trash"))),
      h("small", { class: "muted" }, `${n.user_id ? (n.profiles?.full_name || n.profiles?.email || "1 foydalanuvchi") : n.audience_plan ? n.audience_plan + " tarifi" : "Hammaga"} · ${n.channels.join("+")} · ${new Date(n.send_at) > new Date() ? "⏰ " + fmtDate(n.send_at) : ago(n.send_at)}`),
      h("small", {}, `👁 ${n.reads} o‘qildi · 🖱 ${n.clicks} bosildi${n.channels.includes("telegram") ? ` · TG: ${n.tg_sent_at ? n.tg_sent_count : "kutilmoqda"}` : ""}`))) : [h("p", { class: "muted" }, "Hali yo‘q.")]));
  }
  load();
}

// ---------------------------------------------------------------- Reklama
async function ads(b) {
  const list = h("div", {});
  b.append(h("div", { class: "row", style: { marginBottom: "12px" } }, h("p", { class: "muted grow", style: { margin: 0 } }, "Reklama faqat tanlangan tariflarda (odatda Free) javob ostida “Homiy” kartasi bo‘lib chiqadi. Har foydalanuvchi bir marta ko‘radi; karta 2–3 daqiqadan keyin o‘zi yo‘qoladi."),
    h("button", { class: "btn primary", type: "button", onclick: () => editAd({}, load) }, icon("plus"), "Yangi reklama")), list);
  async function load() {
    const d = await adm("ads").catch(() => []);
    list.replaceChildren(!d.length ? h("p", { class: "muted" }, "Reklama yo‘q — Free foydalanuvchilar oddiy dizaynni ko‘radi.") : h("div", { class: "tbl-wrap" }, h("table", { class: "tbl" },
      h("thead", {}, h("tr", {}, ["", "Reklama", "Tariflar", "Ko‘rildi", "Bosildi", "CTR", "Holat", ""].map((t) => h("th", {}, t)))),
      h("tbody", {}, d.map((a) => h("tr", {},
        h("td", {}, a.image_url ? h("img", { src: a.image_url, alt: "", style: { width: "56px", height: "40px", objectFit: "cover", borderRadius: "8px" } }) : ""),
        h("td", {}, h("b", {}, a.title), h("br"), h("small", { class: "muted" }, a.advertiser, " · ", a.url)),
        h("td", {}, a.plans.join(", ")), h("td", {}, a.views), h("td", {}, a.clicks), h("td", {}, a.views ? ((a.clicks / a.views) * 100).toFixed(1) + "%" : "—"),
        h("td", {}, h("span", { class: "badge " + (a.active ? "ok" : "") }, a.active ? "faol" : "o‘chiq")),
        h("td", {}, h("div", { class: "row", style: { flexWrap: "nowrap" } },
          h("button", { class: "btn sm", type: "button", onclick: () => editAd(a, load) }, "Tahrirlash"),
          h("button", { class: "btn sm", type: "button", onclick: safe(async () => { await adm("ad-save", { id: a.id, title: a.title, url: a.url, active: !a.active }); load(); }) }, a.active ? "O‘chirish" : "Yoqish"),
          h("button", { class: "icon-btn sm danger", type: "button", "aria-label": "O‘chirish", onclick: safe(async () => { if (confirm("Reklama butunlay o‘chirilsinmi?")) { await adm("ad-delete", { id: a.id }); load(); } }) }, icon("trash"))))))))));
  }
  load();
}
function editAd(a, reload) {
  const f = { advertiser: "", title: "", body: "", image_url: "", cta_label: "Batafsil", url: "", plans: ["free"], active: true, display_seconds: 150, ends_at: "", ...a };
  const inp = (k, l, ph, type = "text") => { const el = h(type === "textarea" ? "textarea" : "input", { class: type === "textarea" ? "textarea" : "input", rows: "3", type, placeholder: ph, oninput: (e) => (f[k] = type === "number" ? Number(e.target.value) : e.target.value) }); el.value = k === "ends_at" && f[k] ? String(f[k]).slice(0, 16) : (f[k] ?? ""); return h("label", { class: "field" }, l, el); };
  const prev = h("div", {});
  const drawPrev = () => prev.replaceChildren(adCard(f, true));
  const m = modal(a.id ? "Reklamani tahrirlash" : "Yangi reklama", h("div", { class: "col", oninput: drawPrev },
    inp("advertiser", "Reklama beruvchi", "Kompaniya nomi"), inp("title", "Sarlavha", "Qisqa va aniq"), inp("body", "Matn", "1–2 gap", "textarea"),
    inp("image_url", "Rasm havolasi (ixtiyoriy)", "https://…"), h("div", { class: "row" }, inp("cta_label", "Tugma", "Batafsil"), inp("url", "Havola", "https://…")),
    h("div", { class: "row" }, h("span", { class: "muted" }, "Tariflar:"), ["free", "pro", "ultra"].map((p) => h("label", { class: "row", style: { fontSize: "14px" } }, h("input", { type: "checkbox", checked: f.plans.includes(p), onchange: (e) => { f.plans = e.target.checked ? [...new Set([...f.plans, p])] : f.plans.filter((x) => x !== p); } }), p))),
    h("div", { class: "row" }, inp("display_seconds", "Ko‘rinish vaqti (soniya)", "150", "number"), inp("ends_at", "Tugash sanasi", "", "datetime-local")),
    h("b", {}, "Ko‘rinishi:"), prev),
  [h("button", { class: "btn primary", type: "button", onclick: safe(async () => {
    await adm("ad-save", { ...f, ends_at: f.ends_at ? new Date(f.ends_at).toISOString() : null, display_seconds: Math.min(600, Math.max(60, Number(f.display_seconds) || 150)) });
    toast("Saqlandi"); m.close(); reload();
  }) }, "Saqlash")]);
  m.box.style.width = "min(640px,100%)";
  drawPrev();
}
export function adCard(a, preview = false) {
  return h("div", { class: "ad-card" + (preview ? " preview" : "") },
    h("div", { class: "ad-head" }, h("span", {}, "Homiy"), a.advertiser ? h("span", { class: "muted" }, "· " + a.advertiser) : null),
    h("a", { class: "ad-main", href: a.url || "#", target: "_blank", rel: "noopener sponsored" },
      a.image_url ? h("img", { src: a.image_url, alt: "" }) : null,
      h("div", { class: "ad-txt" }, h("b", {}, a.title || "Sarlavha"), a.body ? h("p", {}, a.body) : null, h("span", { class: "ad-cta" }, a.cta_label || "Batafsil", " →"))));
}

// ---------------------------------------------------------------- To'lovlar
async function payments(b) {
  let status = "pending";
  const box = h("div", {});
  const seg = h("div", { class: "seg" });
  const drawSeg = () => seg.replaceChildren(...[["pending", "Kutilmoqda"], ["approved", "Tasdiqlangan"], ["rejected", "Rad etilgan"], ["all", "Hammasi"]].map(([v, l]) => h("button", { type: "button", class: v === status ? "on" : "", onclick: () => { status = v; drawSeg(); load(); } }, l)));
  const decide = safe(async (r, approve) => {
    const note = approve ? null : prompt("Rad etish sababi (foydalanuvchi ko‘radi):");
    if (!approve && note === null) return;
    const d = await adm("payment-decide", { id: r.id, approve, note });
    if (d.ok === false) return toast(d.error, "bad");
    toast(approve ? "Tasdiqlandi — foydalanuvchiga xabar ketdi" : "Rad etildi"); load();
  });
  async function load() {
    const d = await adm("payments", { status }).catch(() => []);
    box.replaceChildren(!d.length ? h("p", { class: "muted" }, "So‘rov yo‘q.") : h("div", { class: "tbl-wrap" }, h("table", { class: "tbl" },
      h("thead", {}, h("tr", {}, ["Vaqt", "Foydalanuvchi", "Paket", "Summa", "Chek", "Izoh", "Holat", ""].map((t) => h("th", {}, t)))),
      h("tbody", {}, d.map((r) => h("tr", {},
        h("td", { class: "muted" }, fmtDate(r.created_at)), h("td", {}, r.profiles?.full_name ?? "", h("br"), h("small", { class: "muted" }, r.profiles?.email ?? "")),
        h("td", {}, r.title), h("td", {}, h("b", {}, som(r.amount_uzs))),
        h("td", {}, r.receipt_url ? h("a", { href: r.receipt_url, target: "_blank", rel: "noopener" }, "ko‘rish") : "—"), h("td", { style: { maxWidth: "200px", fontSize: "13px" } }, r.note ?? ""),
        h("td", {}, h("span", { class: "badge " + ({ approved: "ok", rejected: "bad" }[r.status] ?? "acc") }, r.status)),
        h("td", {}, r.status === "pending" ? h("div", { class: "row", style: { flexWrap: "nowrap" } }, h("button", { class: "btn sm primary", type: "button", onclick: () => decide(r, true) }, icon("check"), "Tasdiqlash"), h("button", { class: "btn sm danger", type: "button", onclick: () => decide(r, false) }, "Rad")) : h("small", { class: "muted" }, r.admin_note ?? ""))))))));
  }
  b.append(seg, h("div", { style: { marginTop: "12px" } }, box));
  drawSeg(); load();
}

// ---------------------------------------------------------------- Promo
async function promo(b) {
  const f = { code: "", credits: 0, plan: "", plan_days: 0, bonus_feature: "", bonus_units: 0, bonus_days: 7, max_uses: 100, expires_at: "", note: "" };
  const FEATS = Object.entries((await adm("settings-get").catch(() => ({}))).plan_limits?.features ?? {});
  const inp = (k, l, type = "text") => { const el = h("input", { class: "input", type, oninput: (e) => (f[k] = type === "number" ? Number(e.target.value) : e.target.value) }); el.value = f[k]; return h("label", { class: "field" }, l, el); };
  const list = h("div", {});
  b.append(h("div", { class: "card col" }, h("b", {}, "Yangi promo-kod"),
    h("div", { class: "row" }, inp("code", "Kod (bo‘sh — avtomatik)"), h("label", { class: "field" }, "Tarif", h("select", { class: "select", onchange: (e) => (f.plan = e.target.value) }, [["", "—"], ["pro", "Pro"], ["ultra", "Ultra"]].map(([v, l]) => h("option", { value: v }, l)))),
      inp("plan_days", "Tarif kunlari", "number"), inp("max_uses", "Necha marta", "number"), inp("expires_at", "Tugash vaqti", "datetime-local")),
    h("div", { class: "row" }, h("label", { class: "field" }, "Qo‘shimcha limit (imkoniyat)", h("select", { class: "select", onchange: (e) => (f.bonus_feature = e.target.value) }, [["", "—"], ...FEATS.map(([k, v]) => [k, v?.label ?? k])].map(([v, l]) => h("option", { value: v }, l)))),
      inp("bonus_units", "Qo‘shimcha birlik", "number"), inp("bonus_days", "Bonus amal qilish kunlari", "number")),
    inp("note", "Izoh"),
    h("div", {}, h("button", { class: "btn primary", type: "button", onclick: safe(async () => {
      const code = f.code.trim() || "AFEKS-" + Math.random().toString(36).slice(2, 8).toUpperCase();
      await adm("promo-save", { ...f, code, plan: f.plan || null, bonus_feature: f.bonus_feature || null, bonus_units: f.bonus_feature ? f.bonus_units : null, bonus_days: f.bonus_feature ? f.bonus_days : null, expires_at: f.expires_at ? new Date(f.expires_at).toISOString() : null });
      toast("Yaratildi: " + code); load();
    }) }, icon("plus"), "Yaratish"))), h("div", { style: { marginTop: "16px" } }, list));
  async function load() {
    const d = await adm("promos").catch(() => []);
    list.replaceChildren(h("div", { class: "tbl-wrap" }, h("table", { class: "tbl" },
      h("thead", {}, h("tr", {}, ["Kod", "Beradi", "Ishlatilgan", "Muddat", "Holat", ""].map((t) => h("th", {}, t)))),
      h("tbody", {}, d.map((c) => h("tr", {}, h("td", { class: "mono" }, h("b", {}, c.code)), h("td", {}, [c.plan ? `${c.plan} ${c.plan_days} kun` : "", c.bonus_feature ? `+${c.bonus_units} ${c.bonus_feature} (${c.bonus_days} kun)` : ""].filter(Boolean).join(" · ") || "—"),
        h("td", {}, `${c.used_count}/${c.max_uses ?? "∞"}`), h("td", { class: "muted" }, c.expires_at ? fmtDate(c.expires_at) : "—"),
        h("td", {}, h("span", { class: "badge " + (c.active ? "ok" : "") }, c.active ? "faol" : "o‘chiq")),
        h("td", {}, h("div", { class: "row", style: { flexWrap: "nowrap" } },
          h("button", { class: "btn sm", type: "button", onclick: () => { navigator.clipboard.writeText(c.code); toast("Nusxalandi"); } }, icon("copy")),
          h("button", { class: "btn sm", type: "button", onclick: safe(async () => { await adm("promo-save", { id: c.id, active: !c.active }); load(); }) }, c.active ? "O‘chirish" : "Yoqish"),
          h("button", { class: "icon-btn sm danger", type: "button", "aria-label": "O‘chirish", onclick: safe(async () => { if (confirm(c.code + " o‘chirilsinmi?")) { await adm("promo-delete", { id: c.id }); load(); } }) }, icon("trash"))))))))));
  }
  load();
}

// ---------------------------------------------------------------- Narx va tariflar
async function pricing(b) {
  const s = await adm("settings-get").catch(() => ({}));
  const save = (key, value) => safe(async () => { await adm("settings-set", { key, value }); toast("Saqlandi"); })();
  const COSTS = [["chat_2_5", "AFEKS 2.5 javobi"], ["chat_3_1_pro", "AFEKS 3.1 Pro javobi"], ["chat_3_5_pro", "AFEKS 3.5 Pro javobi"], ["web_search", "Internet qidiruvi"], ["image", "Rasm (1 ta)"], ["slides", "Prezentatsiya"], ["slide_image", "Slayd/sahna rasmi"], ["motion", "Motion video ssenariy"], ["video", "AI video"], ["research", "Assignment"], ["voice", "Ovozni matnga"], ["clone_tts", "Klon ovoz (bo‘lak)"]];
  const costs = { ...(s.costs ?? {}) };
  const limits = JSON.parse(JSON.stringify(s.limits ?? {}));
  let topup = JSON.parse(JSON.stringify(s.topup ?? []));
  const plans = JSON.parse(JSON.stringify(s.plans ?? {}));
  const PLc = JSON.parse(JSON.stringify(s.plan_limits ?? { version: 1, features: {}, plans: {} }));
  PLc.plans ??= {}; PLc.voice ??= { free_session_minutes: 15 };
  const featRows = Object.entries(PLc.features ?? {});
  const limCell = (p, f, k) => { PLc.plans[p] ??= {}; PLc.plans[p][f] ??= { h6: 0, d7: 0 }; return num(PLc.plans[p][f], k, "70px"); };
  const limitsCard = h("div", { class: "card col" }, h("b", {}, "Limitlar: 6 soat / 7 kun (har imkoniyat alohida)"),
    h("small", { class: "muted" }, "0 / 0 — shu tarifda yopiq. Birliklar: video va motion — soniya, qolganlari — dona."),
    h("div", { class: "tbl-wrap" }, h("table", { class: "tbl limits-tbl" },
      h("thead", {}, h("tr", {}, h("th", {}, "Imkoniyat"), ...["free", "pro", "ultra"].map((p) => h("th", { colspan: "2" }, p + " (6 soat · 7 kun)")))),
      h("tbody", {}, featRows.map(([f, meta]) => h("tr", {}, h("td", {}, meta?.label ?? f, meta?.unit ? h("small", { class: "muted" }, ` (${meta.unit})`) : null),
        ...["free", "pro", "ultra"].flatMap((p) => [h("td", {}, limCell(p, f, "h6")), h("td", {}, limCell(p, f, "d7"))])))))),
    h("label", { class: "field", style: { maxWidth: "260px" } }, "Bepul ovozli sessiya (daqiqa)", num(PLc.voice, "free_session_minutes")),
    h("div", {}, h("button", { class: "btn primary", type: "button", onclick: () => { PLc.version = Number(PLc.version ?? 1) + 1; save("plan_limits", PLc); } }, "Limitlarni saqlash")));
  const num = (obj, k, w = "90px") => { const el = h("input", { class: "input", type: "number", min: "0", value: obj[k] ?? 0, style: { width: w }, oninput: (e) => (obj[k] = Number(e.target.value)) }); return el; };
  const tbox = h("div", {});
  const drawTopup = () => tbox.replaceChildren(h("div", { class: "tbl-wrap" }, h("table", { class: "tbl" },
    h("thead", {}, h("tr", {}, ["ID", "Nomi", "Kredit", "Narx (so‘m)", "Tarif", "Kun", ""].map((t) => h("th", {}, t)))),
    h("tbody", {}, topup.map((t, i) => h("tr", {},
      h("td", {}, h("input", { class: "input", value: t.id, style: { width: "90px" }, oninput: (e) => (t.id = e.target.value) })),
      h("td", {}, h("input", { class: "input", value: t.title, oninput: (e) => (t.title = e.target.value) })),
      h("td", {}, num(t, "credits")), h("td", {}, num(t, "amount_uzs", "120px")),
      h("td", {}, h("select", { class: "select", style: { width: "auto" }, onchange: (e) => { t.plan = e.target.value || undefined; } }, [["", "—"], ["pro", "pro"], ["ultra", "ultra"]].map(([v, l]) => h("option", { value: v, selected: (t.plan ?? "") === v }, l)))),
      h("td", {}, num(t, "plan_days", "70px")),
      h("td", {}, h("button", { class: "icon-btn sm danger", type: "button", "aria-label": "O‘chirish", onclick: () => { topup.splice(i, 1); drawTopup(); } }, icon("trash")))))))),
    h("div", { class: "row", style: { marginTop: "8px" } }, h("button", { class: "btn sm", type: "button", onclick: () => { topup.push({ id: "c" + Date.now().toString(36).slice(-4), title: "Yangi paket", credits: 100, amount_uzs: 10000 }); drawTopup(); } }, icon("plus"), "Paket qo‘shish"),
      h("button", { class: "btn primary sm", type: "button", onclick: () => save("topup", topup.map((t) => ({ ...t, plan: t.plan || undefined, plan_days: t.plan ? t.plan_days || 30 : undefined }))) }, "Saqlash")));
  drawTopup();
  const pinfo = h("textarea", { class: "textarea", rows: "4" }); pinfo.value = typeof s.payment_info === "string" ? s.payment_info : "";
  b.append(limitsCard,
    h("div", { class: "card col", style: { marginTop: "14px" } }, h("b", {}, "Eski kredit narxlari (faqat tarix uchun)"),
      h("div", { class: "adm-costs" }, COSTS.map(([k, l]) => h("label", { class: "field" }, l, num(costs, k)))),
      h("div", {}, h("button", { class: "btn primary", type: "button", onclick: () => save("costs", costs) }, "Saqlash"))),
    h("div", { class: "card col", style: { marginTop: "14px" } }, h("b", {}, "Texnik cheklovlar va narx matni"),
      h("div", { class: "tbl-wrap" }, h("table", { class: "tbl" }, h("thead", {}, h("tr", {}, ["Tarif", "Daqiqasiga", "Kuniga", "Kredit/oy", "Narx matni"].map((t) => h("th", {}, t)))),
        h("tbody", {}, ["free", "pro", "ultra"].map((p) => { limits[p] ??= {}; plans[p] ??= {}; return h("tr", {}, h("td", {}, h("span", { class: "plan-badge plan-" + p }, p)), h("td", {}, num(limits[p], "per_minute")), h("td", {}, num(limits[p], "per_day")), h("td", {}, num(limits[p], "credits_month")),
          h("td", {}, h("input", { class: "input", value: plans[p].price ?? "", oninput: (e) => (plans[p].price = e.target.value) }))); })))),
      h("div", {}, h("button", { class: "btn primary", type: "button", onclick: () => { save("limits", { ...limits, business: limits.ultra }); save("plans", plans); } }, "Saqlash"))),
    h("div", { class: "card col", style: { marginTop: "14px" } }, h("b", {}, "Kredit paketlari va oylik tarif narxlari"), tbox),
    h("div", { class: "card col", style: { marginTop: "14px" } }, h("b", {}, "To‘lov rekvizitlari"), h("small", { class: "muted" }, "Foydalanuvchi to‘lov oynasida ko‘radi."), pinfo,
      h("div", {}, h("button", { class: "btn primary", type: "button", onclick: () => save("payment_info", pinfo.value) }, "Saqlash"))));
}

// ---------------------------------------------------------------- API va modellar
async function api(b) {
  const s = await adm("settings-get").catch(() => ({}));
  const list = h("div", {});
  const KNOWN = ["GROQ_API_KEY", "GEMINI_API_KEY", "OPENROUTER_API_KEY", "POLLINATIONS_API_KEY", "HF_TOKEN", "TELEGRAM_BOT_TOKEN", "BREVO_API_KEY", "SAMBANOVA_API_KEY", "MISTRAL_API_KEY", "CF_WORKER_KEY"];
  const name = h("input", { class: "input mono", placeholder: "KALIT_NOMI", list: "known-keys", style: { textTransform: "uppercase" } });
  const val = h("input", { class: "input mono", type: "password", autocomplete: "off", placeholder: "Kalit qiymati" });
  async function load() {
    const d = await adm("secrets").catch(() => []);
    list.replaceChildren(h("div", { class: "tbl-wrap" }, h("table", { class: "tbl" }, h("thead", {}, h("tr", {}, ["Nomi", "Oxiri", "Yangilangan", ""].map((t) => h("th", {}, t)))),
      h("tbody", {}, d.map((k) => h("tr", {}, h("td", { class: "mono" }, k.name), h("td", { class: "mono muted" }, k.tail), h("td", { class: "muted" }, fmtDate(k.updated_at)),
        h("td", {}, h("button", { class: "btn sm", type: "button", onclick: () => { name.value = k.name; val.focus(); } }, "Almashtirish"))))))));
  }
  const prov = h("textarea", { class: "textarea mono", rows: "5", spellcheck: "false" }); prov.value = JSON.stringify(s.providers ?? {}, null, 2);
  const chains = h("textarea", { class: "textarea mono", rows: "18", spellcheck: "false" }); chains.value = JSON.stringify(s.models ?? {}, null, 2);
  const health = h("div", {});
  const saveJson = (key, ta) => safe(async () => { let v; try { v = JSON.parse(ta.value); } catch (e) { return toast("JSON xato: " + e.message, "bad"); } await adm("settings-set", { key, value: v }); toast("Saqlandi"); })();
  b.append(
    h("div", { class: "card col" }, h("b", {}, "API kalitlar (Supabase Vault’da shifrlangan)"),
      h("small", { class: "muted" }, "Yangi kalit qo‘shing yoki eskisini almashtiring. Qiymat brauzerga qaytarilmaydi — faqat oxirgi 4 belgi ko‘rinadi."),
      h("datalist", { id: "known-keys" }, KNOWN.map((k) => h("option", { value: k }))),
      h("form", { class: "row", onsubmit: safe(async (e) => { e.preventDefault(); await adm("secret-set", { name: name.value, value: val.value }); val.value = ""; toast("Kalit saqlandi (1 daqiqada kuchga kiradi)"); load(); }) },
        h("div", { style: { width: "260px" } }, name), h("div", { class: "grow" }, val), h("button", { class: "btn primary", type: "submit" }, "Saqlash")), list),
    h("div", { class: "card col", style: { marginTop: "14px" } }, h("b", {}, "Yangi provayder (OpenAI-mos API)"),
      h("small", { class: "muted" }, 'Masalan: {"deepseek":{"base":"https://api.deepseek.com/v1","key":"DEEPSEEK_API_KEY"}}. Keyin kalitni yuqorida qo‘shing va pastdagi zanjirlarga {"provider":"deepseek","model":"deepseek-chat"} deb yozing.'),
      prov, h("div", {}, h("button", { class: "btn primary", type: "button", onclick: () => saveJson("providers", prov) }, "Saqlash"))),
    h("div", { class: "card col", style: { marginTop: "14px" } }, h("div", { class: "row" }, h("b", { class: "grow" }, "Model zanjirlari"),
      h("button", { class: "btn", type: "button", onclick: safe(async (e) => {
        const btn = e.currentTarget; btn.disabled = true; health.replaceChildren(h("div", { class: "loading-box" }, h("div", { class: "spinner" }), "Tekshirilmoqda…"));
        const d = await adm("health").finally(() => (btn.disabled = false));
        health.replaceChildren(h("div", { class: "tbl-wrap" }, h("table", { class: "tbl" }, h("tbody", {}, d.results.map((r) => h("tr", {}, h("td", {}, r.provider), h("td", { class: "mono" }, r.model), h("td", {}, h("span", { class: "badge " + (r.ok ? "ok" : "bad") }, r.ok ? "ishlaydi" : "xato")), h("td", { class: "muted" }, r.ms ? r.ms + " ms" : ""), h("td", { style: { fontSize: "12px", color: "var(--bad)" } }, r.error ?? "")))))));
      }) }, icon("bolt"), "Hammasini tekshirish")),
      health, h("small", { class: "muted" }, "Tartib muhim: birinchisi ishlamasa keyingisi. Foydalanuvchilar faqat AFEKS nomlarini ko‘radi."), chains,
      h("div", {}, h("button", { class: "btn primary", type: "button", onclick: () => saveJson("models", chains) }, "Saqlash"))));
  load();
}

// ---------------------------------------------------------------- Muammolar / generatsiyalar
async function issues(b) {
  let all = false;
  const box = h("div", {});
  async function load() {
    const d = await adm("issues", { all }).catch(() => []);
    box.replaceChildren(!d.length ? h("p", { class: "muted" }, "Muammo yo‘q 🎉") : h("div", { class: "list" }, d.map((it) => h("div", { class: "list-row", style: { alignItems: "flex-start" } },
      h("span", { class: "badge " + (it.level === "error" ? "bad" : it.level === "warn" ? "warn" : "acc") }, it.level),
      h("div", { class: "grow" }, h("b", {}, it.title), h("small", { class: "muted" }, `${ago(it.created_at)} · ${it.source ?? ""}`), it.details ? h("pre", { class: "adm-pre" }, it.details) : null),
      it.resolved ? h("span", { class: "badge ok" }, "hal qilingan") : h("button", { class: "btn sm", type: "button", onclick: safe(async () => { await adm("issue-resolve", { id: it.id }); load(); }) }, icon("check"))))));
  }
  b.append(h("div", { class: "row", style: { marginBottom: "12px" } }, h("label", { class: "row" }, h("input", { type: "checkbox", onchange: (e) => { all = e.target.checked; load(); } }), "Hal qilinganlarni ham ko‘rsatish"), h("span", { class: "spacer" }),
    h("button", { class: "btn", type: "button", onclick: safe(async () => { await adm("issue-resolve", { all: true }); load(); }) }, "Hammasini yopish")), box);
  load();
}
async function gens(b) {
  let errors = false;
  const box = h("div", {});
  async function load() {
    const d = await adm("gens", { errors }).catch(() => []);
    box.replaceChildren(h("div", { class: "tbl-wrap" }, h("table", { class: "tbl" },
      h("thead", {}, h("tr", {}, ["Vaqt", "Foydalanuvchi", "Tur", "Provayder", "Holat", "Kredit", "Natija / xato"].map((t) => h("th", {}, t)))),
      h("tbody", {}, d.map((g) => h("tr", {}, h("td", { class: "muted" }, ago(g.created_at)), h("td", {}, g.profiles?.email ?? "—"), h("td", {}, g.kind), h("td", { class: "mono", style: { fontSize: "12px" } }, `${g.provider ?? ""} ${g.model ?? ""}`),
        h("td", {}, h("span", { class: "badge " + (g.status === "ok" ? "ok" : "bad") }, g.status)), h("td", {}, g.credits ?? 0),
        h("td", { style: { maxWidth: "340px", fontSize: "12px" } }, g.result_url ? h("a", { href: g.result_url, target: "_blank", rel: "noopener" }, "ochish") : h("span", { style: { color: "var(--bad)" } }, (g.error ?? "").slice(0, 200)))))))));
  }
  b.append(h("label", { class: "row", style: { marginBottom: "12px" } }, h("input", { type: "checkbox", onchange: (e) => { errors = e.target.checked; load(); } }), "Faqat xatolar"), box);
  load();
}

// ---------------------------------------------------------------- Sozlamalar / xavfsizlik
async function config(b) {
  const s = await adm("settings-get").catch(() => ({}));
  const field = (key, label, hint) => {
    const inp = h("input", { class: "input" }); inp.value = typeof s[key] === "string" ? s[key] : "";
    return h("div", { class: "card col" }, h("b", {}, label), h("small", { class: "muted" }, hint), inp,
      h("div", {}, h("button", { class: "btn primary sm", type: "button", onclick: safe(async () => { await adm("settings-set", { key, value: inp.value.trim() }); toast("Saqlandi"); }) }, "Saqlash")));
  };
  b.append(h("div", { class: "adm-grid" },
    field("announcement", "E’lon (hammaga yuqorida)", "Bo‘sh — ko‘rinmaydi."),
    field("voicestudio_url", "Ovoz studiyasi serveri (VoiceStudio / OmniVoice)", "Docker: ghcr.io/debpalash/omnivoice-studio · https://….trycloudflare.com (kalit: API kalitlarida OMNIVOICE_API_KEY)"),
    field("voicestudio_engine", "VoiceStudio klon dvigateli (ixtiyoriy)", "Bo‘sh — server tanlaganini ishlatadi. Masalan: omnivoice, indextts, f5"),
    field("clone_url", "Ovoz klonlash serveri", "Colab F5-TTS: https://…trycloudflare.com"),
    field("colab_url", "Colab GPU server (Wan 2.2 video + FLUX rasm)", "colab/afeks_gpu_server.ipynb bergan https://…trycloudflare.com (kalit: API kalitlarida COLAB_KEY)"),
    field("render_url", "Motion render serveri (Remotion · Blender · Python)", "Colab yoki HF Space: https://…  (kalit: API kalitlarida RENDER_KEY)"),
    field("searx_url", "SearXNG qidiruv serveri", "https://… (docker: searxng/searxng; settings.yml da formats: json). Ixtiyoriy kalit: API kalitlarida SEARX_KEY"),
    field("google_client_id", "Google Client ID", "…apps.googleusercontent.com (secret kerak emas)"),
    field("mail_from", "Email jo‘natuvchi", "Brevo’da tasdiqlangan email"),
    field("cloudflare_worker_url", "Cloudflare FLUX Worker", "https://….workers.dev")));
}
async function security(b) {
  const old = h("input", { class: "input", type: "password", autocomplete: "current-password", placeholder: "Joriy parol" });
  const nw = h("input", { class: "input", type: "password", autocomplete: "new-password", placeholder: "Yangi parol (16+ belgi)" });
  const sess = h("div", {});
  b.append(h("div", { class: "adm-grid" },
    h("div", { class: "card col" }, h("b", {}, "Parolni almashtirish"), old, nw,
      h("button", { class: "btn primary", type: "button", onclick: safe(async () => { await adm("change-password", { old: old.value, new: nw.value }); toast("Parol almashtirildi. Qaytadan kiring."); sessionStorage.removeItem(TK); loginView(); }) }, "Almashtirish")),
    h("div", { class: "card col" }, h("b", {}, "Faol admin sessiyalari"), sess,
      h("button", { class: "btn danger", type: "button", onclick: safe(async () => { if (!confirm("Barcha qurilmalardagi admin sessiyalari yopilsinmi?")) return; await adm("logout-all"); sessionStorage.removeItem(TK); loginView(); }) }, "Hammasidan chiqish"))));
  const d = await adm("sessions").catch(() => []);
  sess.replaceChildren(...d.map((x) => h("div", { class: "list-row" }, icon("shield"), h("div", { class: "grow" }, h("b", {}, x.ip ?? "?"), h("small", { class: "muted" }, `kirdi ${ago(x.created_at)} · oxirgi ${ago(x.last_seen)}`)))));
}

// ================================================================ boshlash
export function bootAdmin(el) {
  root = el;
  applyTheme();
  if (sessionStorage.getItem(TK)) app(); else loginView();
}

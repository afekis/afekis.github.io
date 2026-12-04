// Admin panel: holat, muammolar, foydalanuvchilar, promo-kodlar, generatsiyalar, modellar, sozlamalar
import { h, icon, state, sb, toast, api, fmtDate, ago, isAdmin, go, modal, loadAppSettings } from "./core.js";
import { shell } from "./shell.js";

const TABS = [["overview", "Umumiy holat"], ["issues", "Muammolar"], ["users", "Foydalanuvchilar"], ["payments", "To‘lovlar"], ["promo", "Promo-kodlar"], ["gens", "Generatsiyalar"], ["models", "Modellar va API"], ["config", "Sozlamalar"]];

export async function adminView(tab = "overview") {
  if (!isAdmin()) { toast("Bu bo‘lim faqat admin uchun", "bad"); go("/app"); return; }
  const view = shell("admin", "Admin panel");
  const body = h("div", { class: "col", style: { gap: "16px" } });
  view.append(h("div", { class: "wrap wide" },
    h("div", { class: "studio-head" }, h("h1", {}, "Admin panel")),
    h("div", { class: "tabs", role: "tablist" }, TABS.map(([id, l]) => h("button", { type: "button", role: "tab", class: id === tab ? "on" : "", onclick: () => go("/admin/" + id) }, l))),
    body));
  await ({ overview, issues, users, payments, promo, gens, models, config }[tab] ?? overview)(body);
}

async function overview(body) {
  const { data: s, error } = await sb.rpc("afeks_admin_stats");
  if (error) return body.append(h("div", { class: "notice bad" }, error.message));
  body.append(
    h("div", { class: "kpis" },
      [["Foydalanuvchilar", s.users], ["Bugun qo‘shilgan", s.users_today], ["Pullik tarifda", s.paid], ["Bugungi generatsiyalar", s.gens_today], ["Bugungi xatolar", s.errors_today], ["Ochiq muammolar", s.open_issues]]
        .map(([l, v]) => h("div", { class: "kpi" }, h("span", {}, l), h("b", { style: l.includes("xato") || l.includes("muammo") ? { color: v ? "var(--bad)" : "var(--ok)" } : {} }, v ?? 0)))),
    h("div", { class: "grid" },
      h("div", { class: "card col" }, h("b", {}, "Bugun — turlar bo‘yicha"),
        Object.keys(s.by_kind ?? {}).length ? Object.entries(s.by_kind).map(([k, n]) => h("div", { class: "row" }, h("span", { class: "grow" }, k), h("b", {}, n))) : h("span", { class: "muted" }, "Hali yo‘q")),
      h("div", { class: "card col" }, h("b", {}, "Bugun — provayderlar"),
        (s.by_provider ?? []).length ? s.by_provider.map((p) => {
          const tot = p.ok + p.err;
          return h("div", { class: "col", style: { gap: "4px" } }, h("div", { class: "row" }, h("span", { class: "grow" }, p.provider), h("span", { class: "badge ok" }, p.ok + " ok"), p.err ? h("span", { class: "badge bad" }, p.err + " xato") : null),
            h("div", { class: "bar" }, h("i", { style: { width: Math.round((p.ok / tot) * 100) + "%", background: p.err / tot > 0.3 ? "var(--warn)" : "var(--ok)" } })));
        }) : h("span", { class: "muted" }, "Hali yo‘q"))));
  const box = h("div", {});
  body.append(h("h3", { style: { fontSize: "18px" } }, "Oxirgi ochiq muammolar"), box);
  await issuesList(box, "open", 5);
}

async function issuesList(box, filter, limit = 100) {
  let q = sb.from("issues").select("*").order("created_at", { ascending: false }).limit(limit);
  if (filter === "open") q = q.eq("resolved", false);
  else if (filter !== "all") q = q.eq("level", filter).eq("resolved", false);
  const { data } = await q;
  box.innerHTML = "";
  if (!data?.length) return box.append(h("div", { class: "notice" }, "Muammo yo‘q — hammasi ishlayapti."));
  const L = { error: ["Xato", "bad"], warn: ["Ogohlantirish", "warn"], user: ["Shikoyat", "acc"] };
  for (const it of data) {
    box.append(h("div", { class: "issue", style: { marginBottom: "8px", opacity: it.resolved ? 0.55 : 1 } },
      h("span", { class: "badge " + L[it.level][1] }, L[it.level][0]),
      h("div", { class: "grow col", style: { gap: "4px", flexBasis: "300px" } },
        h("b", {}, it.title), it.details ? h("pre", { class: "mono", style: { margin: 0, whiteSpace: "pre-wrap", fontSize: "12px", color: "var(--ink2)", maxHeight: "120px", overflow: "auto" } }, it.details) : null,
        h("small", { class: "muted" }, `${it.source ?? ""} · ${ago(it.created_at)}`)),
      it.resolved ? h("span", { class: "badge ok" }, "Hal qilingan") : h("button", { class: "btn sm", type: "button", onclick: async () => { await sb.from("issues").update({ resolved: true }).eq("id", it.id); issuesList(box, filter, limit); } }, icon("check"), "Hal qilindi")));
  }
}

async function issues(body) {
  let f = "open";
  const box = h("div", {});
  const seg = h("div", { class: "seg" });
  const draw = () => {
    seg.innerHTML = "";
    [["open", "Ochiq"], ["error", "Xatolar"], ["warn", "Ogohlantirish"], ["user", "Shikoyatlar"], ["all", "Hammasi"]].forEach(([v, l]) => seg.append(h("button", { type: "button", class: v === f ? "on" : "", onclick: () => { f = v; draw(); issuesList(box, f); } }, l)));
  };
  draw();
  body.append(h("div", { class: "row" }, seg, h("span", { class: "spacer" }),
    h("button", { class: "btn", type: "button", onclick: async () => { await sb.from("issues").update({ resolved: true }).eq("resolved", false); issuesList(box, f); toast("Hammasi hal qilindi deb belgilandi"); } }, "Hammasini yopish")), box);
  issuesList(box, f);
}

async function users(body) {
  const search = h("input", { class: "input", type: "search", placeholder: "Email yoki ism bo‘yicha qidirish…", style: { maxWidth: "360px" } });
  const box = h("div", {});
  const load = async () => {
    let q = sb.from("profiles").select("*").order("created_at", { ascending: false }).limit(100);
    if (search.value.trim()) q = q.or(`email.ilike.%${search.value.trim()}%,full_name.ilike.%${search.value.trim()}%`);
    const { data } = await q;
    box.replaceChildren(h("div", { class: "tbl-wrap" }, h("table", { class: "tbl" },
      h("thead", {}, h("tr", {}, ["Foydalanuvchi", "Kirish", "Tarif", "Kredit", "Rol", "Oxirgi faollik", ""].map((t) => h("th", {}, t)))),
      h("tbody", {}, (data ?? []).map((u) => h("tr", {},
        h("td", {}, h("b", {}, u.full_name ?? "—"), h("br"), h("small", { class: "muted" }, u.email)),
        h("td", {}, u.telegram_id ? "Telegram" : "Email/Google"),
        h("td", {}, h("span", { class: "badge acc" }, u.plan), u.plan_expires_at ? h("small", { class: "muted" }, " → " + new Date(u.plan_expires_at).toLocaleDateString("uz-UZ")) : null),
        h("td", {}, h("b", {}, u.credits)),
        h("td", {}, u.role === "admin" ? h("span", { class: "badge warn" }, "admin") : "user", u.banned ? h("span", { class: "badge bad" }, " bloklangan") : null),
        h("td", { class: "muted" }, u.last_seen_at ? ago(u.last_seen_at) : "—"),
        h("td", {}, h("button", { class: "btn sm", type: "button", onclick: () => editUser(u, load) }, "Tahrirlash"))))))));
  };
  let t;
  search.oninput = () => { clearTimeout(t); t = setTimeout(load, 350); };
  body.append(search, box);
  load();
}

function editUser(u, reload) {
  const credits = h("input", { class: "input", type: "number", value: u.credits });
  const plan = h("select", { class: "select" }, ["free", "pro", "ultra"].map((p) => h("option", { selected: p === u.plan }, p)));
  const exp = h("input", { class: "input", type: "date", value: u.plan_expires_at ? u.plan_expires_at.slice(0, 10) : "" });
  const role = h("select", { class: "select" }, ["user", "admin"].map((p) => h("option", { selected: p === u.role }, p)));
  const banned = h("input", { type: "checkbox", checked: u.banned });
  const m = modal(u.email ?? "Foydalanuvchi", h("div", { class: "col" },
    h("label", { class: "field" }, "Kreditlar", credits), h("label", { class: "field" }, "Tarif", plan),
    h("label", { class: "field" }, "Tarif tugash sanasi", exp), h("label", { class: "field" }, "Rol", role),
    h("label", { class: "row" }, h("span", { class: "switch" }, banned, h("span", {})), "Bloklangan")),
  [h("button", { class: "btn primary", type: "button", onclick: async () => {
    const { error } = await sb.from("profiles").update({ credits: Number(credits.value), plan: plan.value, plan_expires_at: exp.value ? new Date(exp.value + "T23:59:59").toISOString() : null, role: role.value, banned: banned.checked }).eq("id", u.id);
    if (error) return toast(error.message, "bad");
    toast("Saqlandi"); m.close(); reload();
  } }, "Saqlash")]);
}

async function payments(body) {
  const box = h("div", {});
  let filter = "pending";
  const seg = h("div", { class: "seg" });
  const drawSeg = () => seg.replaceChildren(...[["pending", "Kutilmoqda"], ["approved", "Tasdiqlangan"], ["rejected", "Rad etilgan"], ["all", "Hammasi"]].map(([v, l]) => h("button", { type: "button", class: v === filter ? "on" : "", onclick: () => { filter = v; drawSeg(); load(); } }, l)));
  const decide = async (r, approve) => {
    const note = approve ? "" : (prompt("Rad etish sababi (foydalanuvchi ko‘radi):") ?? "");
    if (!approve && note === null) return;
    const { data, error } = await sb.rpc("afeks_decide_payment", { p_id: r.id, p_approve: approve, p_note: note || null });
    if (error || data?.ok === false) return toast(error?.message ?? data?.error ?? "Xato", "bad");
    toast(approve ? `Tasdiqlandi: +${r.credits} kredit` : "Rad etildi"); load();
  };
  async function load() {
    let q = sb.from("payment_requests").select("*, profiles(email,full_name)").order("created_at", { ascending: false }).limit(200);
    if (filter !== "all") q = q.eq("status", filter);
    const { data, error } = await q;
    if (error) return box.replaceChildren(h("div", { class: "notice bad" }, error.message));
    const sum = (data ?? []).filter((r) => r.status === "approved").reduce((a, r) => a + (r.amount_uzs ?? 0), 0);
    box.replaceChildren(
      filter === "approved" ? h("div", { class: "kpi", style: { marginBottom: "12px" } }, h("span", {}, "Tasdiqlangan tushum"), h("b", {}, sum.toLocaleString("ru-RU") + " so‘m")) : null,
      !data?.length ? h("p", { class: "muted" }, "So‘rov yo‘q.") : h("div", { class: "tbl-wrap" }, h("table", { class: "tbl" },
        h("thead", {}, h("tr", {}, ["Vaqt", "Foydalanuvchi", "Paket", "Summa", "Chek", "Izoh", "Holat", ""].map((t) => h("th", {}, t)))),
        h("tbody", {}, data.map((r) => h("tr", {},
          h("td", { class: "muted" }, fmtDate(r.created_at)), h("td", {}, r.profiles?.full_name ?? "", h("br"), h("small", { class: "muted" }, r.profiles?.email ?? "")),
          h("td", {}, r.title), h("td", {}, h("b", {}, (r.amount_uzs ?? 0).toLocaleString("ru-RU"))),
          h("td", {}, r.receipt_url ? h("a", { href: r.receipt_url, target: "_blank", rel: "noopener" }, "ko‘rish") : "—"),
          h("td", { style: { maxWidth: "220px", fontSize: "13px" } }, r.note ?? ""),
          h("td", {}, h("span", { class: "badge " + ({ approved: "ok", rejected: "bad" }[r.status] ?? "acc") }, r.status)),
          h("td", {}, r.status === "pending" ? h("div", { class: "row" }, h("button", { class: "btn sm primary", type: "button", onclick: () => decide(r, true) }, icon("check"), "Tasdiqlash"), h("button", { class: "btn sm danger", type: "button", onclick: () => decide(r, false) }, "Rad")) : h("small", { class: "muted" }, r.admin_note ?? ""))))))));
  }
  body.append(h("div", { class: "row" }, h("h2", { style: { fontSize: "20px", margin: 0 } }, "To‘lov so‘rovlari"), h("span", { class: "spacer" }), seg), box);
  drawSeg(); load();
}

function randCode() {
  const a = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return "AFEKS-" + Array.from({ length: 6 }, () => a[Math.floor(Math.random() * a.length)]).join("");
}

async function promo(body) {
  const code = h("input", { class: "input mono", value: randCode() });
  const credits = h("input", { class: "input", type: "number", min: "0", value: "100" });
  const plan = h("select", { class: "select" }, h("option", { value: "" }, "Tarif bermaydi"), h("option", { value: "pro" }, "Pro"), h("option", { value: "business" }, "Biznes"));
  const planDays = h("input", { class: "input", type: "number", min: "0", value: "30" });
  const maxUses = h("input", { class: "input", type: "number", min: "1", placeholder: "Cheksiz" });
  const starts = h("input", { class: "input", type: "datetime-local" });
  const durSel = h("select", { class: "select" }, [["", "Muddatsiz"], ["1", "1 kun"], ["3", "3 kun"], ["7", "7 kun"], ["14", "14 kun"], ["30", "30 kun"], ["90", "90 kun"], ["custom", "Aniq sana…"]].map(([v, l]) => h("option", { value: v }, l)));
  const expires = h("input", { class: "input hidden", type: "datetime-local" });
  durSel.onchange = () => expires.classList.toggle("hidden", durSel.value !== "custom");
  const note = h("input", { class: "input", placeholder: "Izoh: masalan, Instagram konkursi" });
  const list = h("div", {});

  body.append(h("form", { class: "card col", onsubmit: async (e) => {
    e.preventDefault();
    const st = starts.value ? new Date(starts.value) : new Date();
    let ex = null;
    if (durSel.value === "custom") ex = expires.value ? new Date(expires.value).toISOString() : null;
    else if (durSel.value) ex = new Date(st.getTime() + Number(durSel.value) * 86400_000).toISOString();
    const { error } = await sb.from("promo_codes").insert({
      code: code.value.trim().toUpperCase(), credits: Number(credits.value) || 0, plan: plan.value || null, plan_days: plan.value ? Number(planDays.value) || 0 : 0,
      max_uses: maxUses.value ? Number(maxUses.value) : null, starts_at: st.toISOString(), expires_at: ex, note: note.value || null, created_by: state.user.id,
    });
    if (error) return toast(/duplicate/.test(error.message) ? "Bu kod allaqachon bor" : error.message, "bad");
    toast("Promo-kod yaratildi: " + code.value);
    navigator.clipboard?.writeText(code.value.trim().toUpperCase());
    code.value = randCode();
    load();
  } },
    h("b", { style: { fontSize: "17px" } }, "Yangi promo-kod"),
    h("div", { class: "grid", style: { gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))" } },
      h("label", { class: "field" }, "Kod", h("div", { class: "row", style: { flexWrap: "nowrap" } }, code, h("button", { class: "icon-btn", type: "button", "aria-label": "Yangi kod", onclick: () => (code.value = randCode()) }, icon("refresh")))),
      h("label", { class: "field" }, "Kredit", credits),
      h("label", { class: "field" }, "Tarif", plan),
      h("label", { class: "field" }, "Tarif necha kunga", planDays),
      h("label", { class: "field" }, "Necha marta ishlatiladi", maxUses),
      h("label", { class: "field" }, "Boshlanish (bo‘sh — hozir)", starts),
      h("label", { class: "field" }, "Amal qilish muddati", durSel, expires),
      h("label", { class: "field" }, "Izoh", note)),
    h("div", {}, h("button", { class: "btn primary", type: "submit" }, icon("gift"), "Yaratish"))),
  h("h3", { style: { fontSize: "18px" } }, "Barcha promo-kodlar"), list);

  async function load() {
    const { data } = await sb.from("promo_codes").select("*").order("created_at", { ascending: false });
    const now = Date.now();
    list.replaceChildren(h("div", { class: "tbl-wrap" }, h("table", { class: "tbl" },
      h("thead", {}, h("tr", {}, ["Kod", "Beradi", "Ishlatilgan", "Muddat", "Holat", ""].map((t) => h("th", {}, t)))),
      h("tbody", {}, (data ?? []).map((c) => {
        const expired = c.expires_at && new Date(c.expires_at).getTime() < now;
        const full = c.max_uses && c.used_count >= c.max_uses;
        const notYet = new Date(c.starts_at).getTime() > now;
        const st = !c.active ? ["O‘chirilgan", ""] : expired ? ["Muddati tugagan", "bad"] : full ? ["Limit tugagan", "warn"] : notYet ? ["Kutilmoqda", "acc"] : ["Faol", "ok"];
        return h("tr", {},
          h("td", {}, h("b", { class: "mono" }, c.code), c.note ? h("div", { class: "muted", style: { fontSize: "12px" } }, c.note) : null),
          h("td", {}, `+${c.credits} kredit`, c.plan ? h("div", { class: "muted", style: { fontSize: "12px" } }, `${c.plan} · ${c.plan_days} kun`) : null),
          h("td", {}, `${c.used_count} / ${c.max_uses ?? "∞"}`),
          h("td", { style: { fontSize: "13px" } }, fmtDate(c.starts_at), h("br"), "→ ", c.expires_at ? fmtDate(c.expires_at) : "muddatsiz",
            c.expires_at && !expired ? h("div", { class: "muted" }, "qoldi: " + Math.ceil((new Date(c.expires_at).getTime() - now) / 86400_000) + " kun") : null),
          h("td", {}, h("span", { class: "badge " + st[1] }, st[0])),
          h("td", {}, h("div", { class: "row", style: { flexWrap: "nowrap" } },
            h("button", { class: "btn sm", type: "button", onclick: () => { navigator.clipboard.writeText(c.code); toast("Nusxa olindi"); } }, icon("copy")),
            h("button", { class: "btn sm", type: "button", onclick: async () => { await sb.from("promo_codes").update({ active: !c.active }).eq("id", c.id); load(); } }, c.active ? "O‘chirish" : "Yoqish"),
            h("button", { class: "btn sm danger", type: "button", "aria-label": "Butunlay o‘chirish", onclick: async () => { if (!confirm(c.code + " butunlay o‘chirilsinmi?")) return; await sb.from("promo_codes").delete().eq("id", c.id); load(); } }, icon("trash")))));
      })))));
  }
  load();
}

async function gens(body) {
  const box = h("div", {});
  let onlyErr = false;
  const load = async () => {
    let q = sb.from("generations").select("*, profiles(email)").order("created_at", { ascending: false }).limit(150);
    if (onlyErr) q = q.eq("status", "error");
    const { data } = await q;
    box.replaceChildren(h("div", { class: "tbl-wrap" }, h("table", { class: "tbl" },
      h("thead", {}, h("tr", {}, ["Vaqt", "Foydalanuvchi", "Turi", "Provayder / model", "Holat", "Davom.", "Natija / xato"].map((t) => h("th", {}, t)))),
      h("tbody", {}, (data ?? []).map((g) => h("tr", {},
        h("td", { class: "muted", style: { whiteSpace: "nowrap" } }, ago(g.created_at)),
        h("td", { style: { fontSize: "13px" } }, g.profiles?.email ?? "—"),
        h("td", {}, g.kind),
        h("td", { class: "mono" }, `${g.provider ?? ""}`, h("br"), h("small", { class: "muted" }, g.model ?? "")),
        h("td", {}, h("span", { class: "badge " + (g.status === "ok" ? "ok" : "bad") }, g.status)),
        h("td", { class: "muted" }, g.duration_ms ? (g.duration_ms / 1000).toFixed(1) + "s" : ""),
        h("td", { style: { maxWidth: "360px", fontSize: "12px" } }, g.result_url ? h("a", { href: g.result_url, target: "_blank", rel: "noopener" }, "ochish") : h("span", { style: { color: "var(--bad)" } }, (g.error ?? "").slice(0, 220)))))))));
  };
  body.append(h("label", { class: "row" }, h("span", { class: "switch" }, h("input", { type: "checkbox", onchange: (e) => { onlyErr = e.target.checked; load(); } }), h("span", {})), "Faqat xatolar"), box);
  load();
}

async function models(body) {
  const s = await loadAppSettings();
  const ta = h("textarea", { class: "textarea mono", rows: "22", spellcheck: "false" });
  ta.value = JSON.stringify(s.models ?? {}, null, 2);
  const out = h("div", {});
  const checkBtn = h("button", { class: "btn primary", type: "button", onclick: async () => {
    checkBtn.disabled = true;
    out.replaceChildren(h("div", { class: "loading-box" }, h("div", { class: "spinner" }), "Har bir provayder tekshirilmoqda… (20 soniyagacha)"));
    try {
      const d = await api("health", {});
      out.replaceChildren(
        h("b", {}, "API kalitlar (Supabase Secrets)"),
        h("div", { class: "row", style: { margin: "8px 0 16px" } }, d.keys.map((k) => h("span", { class: "badge " + (k.set ? "ok" : "bad") }, (k.set ? "✓ " : "✗ ") + k.name))),
        h("div", { class: "tbl-wrap" }, h("table", { class: "tbl" },
          h("thead", {}, h("tr", {}, ["Provayder", "Model", "Holat", "Tezlik", "Xato"].map((t) => h("th", {}, t)))),
          h("tbody", {}, d.results.map((r) => h("tr", {}, h("td", {}, r.provider), h("td", { class: "mono" }, r.model), h("td", {}, h("span", { class: "badge " + (r.ok ? "ok" : "bad") }, r.ok ? "ishlayapti" : "ishlamayapti")),
            h("td", { class: "muted" }, r.ms ? r.ms + " ms" : ""), h("td", { style: { fontSize: "12px", color: "var(--bad)" } }, r.error ?? "")))))));
    } catch (e) { out.replaceChildren(h("div", { class: "notice bad" }, e.message)); }
    finally { checkBtn.disabled = false; }
  } }, icon("bolt"), "Barcha modellarni tekshirish");

  body.append(
    h("div", { class: "card col" }, h("div", { class: "row" }, h("b", { style: { fontSize: "17px" } }, "Provayderlar holati"), h("span", { class: "spacer" }), checkBtn), out),
    h("div", { class: "card col" },
      h("b", { style: { fontSize: "17px" } }, "Model zanjirlari"),
      h("p", { class: "muted", style: { margin: 0, fontSize: "14px" } }, "Tartib muhim: birinchisi ishlamasa keyingisi ishlaydi. provider: groq | gemini | sambanova | mistral | openrouter | pollinations | huggingface | cloudflare | colab. Model nomi eskirsa — shu yerda yangisini yozing, kod o‘zgartirish shart emas."),
      ta,
      h("div", {}, h("button", { class: "btn primary", type: "button", onclick: async () => {
        let v; try { v = JSON.parse(ta.value); } catch (e) { return toast("JSON xato: " + e.message, "bad"); }
        const { error } = await sb.from("app_settings").upsert({ key: "models", value: v, updated_at: new Date().toISOString() });
        toast(error ? error.message : "Saqlandi (30 soniyada kuchga kiradi)", error ? "bad" : "");
      } }, "Saqlash"))));
}

async function config(body) {
  const s = await loadAppSettings();
  const field = (key, label, hint, type = "text") => {
    const isJson = typeof s[key] === "object";
    const inp = isJson ? h("textarea", { class: "textarea mono", rows: "8", spellcheck: "false" }) : h("input", { class: "input", type });
    inp.value = isJson ? JSON.stringify(s[key], null, 2) : (s[key] ?? "");
    return h("div", { class: "card col" }, h("b", {}, label), h("span", { class: "muted", style: { fontSize: "14px" } }, hint), inp,
      h("div", {}, h("button", { class: "btn primary", type: "button", onclick: async () => {
        let v = inp.value;
        if (isJson) { try { v = JSON.parse(v); } catch (e) { return toast("JSON xato: " + e.message, "bad"); } }
        const { error } = await sb.from("app_settings").upsert({ key, value: v, updated_at: new Date().toISOString() });
        toast(error ? error.message : "Saqlandi", error ? "bad" : "");
        loadAppSettings();
      } }, "Saqlash")));
  };
  body.append(
    field("colab_url", "Google Colab video server URL", "Masalan: https://silver-cooks-hope.loca.lt — Colab har qayta ishga tushganda URL o‘zgaradi, shu yerga yangisini qo‘ying. Server POST /generate {prompt, image_url, duration} qabul qilib, video (mp4) yoki {url} qaytarishi kerak.", "url"),
    field("cloudflare_worker_url", "Cloudflare FLUX Worker URL", "Siz yozgan Worker’ni deploy qilgandan keyingi manzil (…workers.dev). Worker’dagi API_KEY ni Supabase’da CF_WORKER_KEY secret sifatida saqlang.", "url"),
    field("clone_url", "Ovoz klonlash serveri (Colab F5-TTS) URL", "colab/afeks_voice_server.ipynb ni ishga tushiring va chiqgan https://…trycloudflare.com manzilini shu yerga qo‘ying. Bo‘sh bo‘lsa — klon ovoz o‘rniga oddiy AI ovoz ishlaydi.", "url"),
    field("google_client_id", "Google Client ID", "Ommaviy ID (…apps.googleusercontent.com). Client secret bu yerga kiritilmaydi va kerak emas."),
    field("payment_info", "To‘lov rekvizitlari", "Foydalanuvchi to‘lov oynasida ko‘radi: karta raqami (Uzcard/Humo), egasi, Click/Payme havolasi."),
    field("topup", "Kredit paketlari va oylik tariflar narxi", "id, title, credits, amount_uzs; tarif uchun qo‘shimcha plan va plan_days."),
    field("plans", "Tarif tavsiflari", "Har tarifdagi modellar ro‘yxati va narx matni."),
    field("announcement", "E’lon", "Barcha foydalanuvchilarga yuqorida ko‘rinadigan xabar. Bo‘sh — ko‘rinmaydi."),
    field("limits", "Rate limit va oylik kreditlar (tarif bo‘yicha)", "per_minute — daqiqadagi so‘rov, per_day — kunlik, credits_month — oylik kredit (ma’lumot uchun)."),
    field("costs", "Narxlar (kredit)", "Har bir amal necha kredit turadi. 0 — bepul."));
}

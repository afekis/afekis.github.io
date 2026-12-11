// Sozlamalar — Claude uslubida: chap menyu, aniq izohlar, darhol saqlanadi
import { h, icon, state, sb, toast, saveSettings, loadProfile, speech, fmtDate, fmtLocal, myUsage, go, VOICES, Recorder, PLAN_NAME, planOf, displayName, modal } from "./core.js";
import { shell, MODELS, renderSidebar } from "./shell.js";

const TABS = [["general", "Umumiy", "settings"], ["model", "Model", "star"], ["voice", "Ovoz", "speaker"], ["billing", "Tarif va to‘lov", "gift"], ["usage", "Foydalanish", "bolt"], ["privacy", "Maxfiylik", "shield"], ["security", "Xavfsizlik", "shield"], ["keys", "Tugmalar", "code"]];
const som = (n) => Number(n ?? 0).toLocaleString("ru-RU").replace(/,/g, " ") + " so‘m";

function row(title, desc, control) {
  return h("div", { class: "set-row" }, h("div", { class: "l" }, h("b", {}, title), desc ? h("span", {}, desc) : null), control);
}
function toggle(key, onChange) {
  return h("label", { class: "switch" }, h("input", { type: "checkbox", checked: !!state.settings[key], "aria-label": key, onchange: async (e) => { await saveSettings({ [key]: e.target.checked }); onChange?.(e.target.checked); toast("Saqlandi"); } }), h("span", {}));
}
function select(key, options, onChange) {
  return h("select", { class: "select", style: { width: "auto", minWidth: "200px" }, onchange: async (e) => { await saveSettings({ [key]: e.target.value }); onChange?.(e.target.value); toast("Saqlandi"); } },
    options.map(([v, l, dis]) => h("option", { value: v, disabled: !!dis, selected: String(state.settings[key]) === String(v) }, l)));
}
const H = (t, sub) => h("div", { class: "set-h" }, h("h2", {}, t), sub ? h("p", { class: "muted" }, sub) : null);

export async function settingsView(tab = "general") {
  if (tab === "account") tab = "billing";
  if (tab === "data") tab = "privacy";
  const view = shell("settings", "Sozlamalar");
  const body = h("div", { class: "set-body" });
  const nav = h("nav", { class: "set-nav", "aria-label": "Sozlamalar bo‘limlari" }, TABS.map(([id, l, ic]) => h("a", { href: "#/settings/" + id, class: id === tab ? "on" : "", "aria-current": id === tab ? "page" : null }, icon(ic), l)));
  view.append(h("div", { class: "wrap" }, h("h1", { class: "set-title" }, "Sozlamalar"), h("div", { class: "set-layout" }, nav, body)));
  const p = state.profile ?? {};

  // ------------------------------------------------ Umumiy
  if (tab === "general") {
    const name = h("input", { class: "input", value: p.full_name ?? "", style: { width: "240px" }, "aria-label": "Ism" });
    body.append(H("Umumiy", "Ko‘rinish va asosiy xulq."),
      row("Ism", "AFEKS sizga shu ism bilan murojaat qiladi.", h("div", { class: "row" }, name, h("button", { class: "btn", type: "button", onclick: async () => {
        const { error } = await sb.from("profiles").update({ full_name: name.value.trim() }).eq("id", state.user.id);
        if (error) return toast(error.message, "bad");
        await loadProfile(); renderSidebar(); toast("Saqlandi");
      } }, "Saqlash"))),
      row("Mavzu", "Yorug‘, qorong‘i yoki tizimga mos.", select("theme", [["dark", "Qorong‘i"], ["light", "Yorug‘"], ["system", "Tizim bo‘yicha"]], () => location.reload())),
      row("Javob tili", "AFEKS qaysi tilda javob bersin.", select("language", [["auto", "Men yozgan tilda"], ["o'zbek (lotin)", "O‘zbek (lotin)"], ["o'zbek (kirill)", "O‘zbek (kirill)"], ["rus", "Rus"], ["ingliz", "Ingliz"]])),
      row("Enter bilan yuborish", "O‘chirilsa — Ctrl+Enter bilan yuboriladi.", toggle("sendOnEnter")),
      row("Fikrlashni ko‘rsatish", "Javob paytida modelning fikrlash jarayoni xira matnda ko‘rinadi.", toggle("showThinking")),
      row("Internetdan qidiruv (standart)", "Yangi xabarlarda veb-qidiruv yoqilgan bo‘lsin.", toggle("web")));
  }

  // ------------------------------------------------ Model
  if (tab === "model") {
    const temp = h("input", { type: "range", min: "0", max: "1.2", step: "0.1", value: state.settings.temperature ?? 0.7, "aria-label": "Ijodkorlik" });
    const tv = h("b", { style: { width: "34px" } }, String(state.settings.temperature ?? 0.7));
    temp.oninput = () => (tv.textContent = temp.value);
    temp.onchange = async () => { await saveSettings({ temperature: Number(temp.value) }); toast("Saqlandi"); };
    const instr = h("textarea", { class: "textarea", rows: "6", placeholder: "Masalan: Men dizaynerman. Javoblarni qisqa, ro‘yxat ko‘rinishida yoz." });
    instr.value = state.settings.instructions ?? "";
    const canUse = (m) => state.profile?.role === "admin" || ({ free: 0, pro: 1, ultra: 2 }[planOf()] ?? 0) >= ({ free: 0, pro: 1, ultra: 2 }[m.plan] ?? 0);
    body.append(H("Model", "Qaysi AFEKS modeli bilan ishlashni tanlang."),
      h("div", { class: "model-cards" }, MODELS.map((m) => h("button", { type: "button", class: "model-card" + (state.settings.model === m.id ? " on" : "") + (canUse(m) ? "" : " locked"), onclick: async () => {
        if (!canUse(m)) return go("/settings/billing");
        await saveSettings({ model: m.id }); settingsView("model");
      } }, h("div", { class: "row" }, h("b", {}, m.name), h("span", { class: "plan-badge plan-" + m.plan }, PLAN_NAME[m.plan])), h("p", {}, m.d), canUse(m) ? null : h("small", {}, "🔒 ", PLAN_NAME[m.plan], " tarifida ochiladi")))),
      row("Ijodkorlik", "0 — aniq va barqaror, 1+ — ijodiy.", h("div", { class: "row" }, temp, tv)),
      h("div", { class: "set-row col-row" },
        h("div", { class: "l" }, h("b", {}, "Shaxsiy ko‘rsatmalar"), h("span", {}, "Har bir chatda AFEKS shularni hisobga oladi.")),
        instr, h("div", {}, h("button", { class: "btn primary", type: "button", onclick: async () => { await saveSettings({ instructions: instr.value }); toast("Saqlandi"); } }, "Saqlash"))));
  }

  // ------------------------------------------------ Ovoz (+ klonlash)
  if (tab === "voice") {
    const rate = h("input", { type: "range", min: "0.7", max: "1.5", step: "0.05", value: state.settings.voiceRate ?? 1, "aria-label": "Tezlik" });
    rate.onchange = async () => { await saveSettings({ voiceRate: Number(rate.value) }); toast("Saqlandi"); };
    const { data: myVoices } = await sb.from("voices").select("*").order("created_at", { ascending: false });
    const cloneOn = !!(!!state.appSettings.clone_cloud || String(state.appSettings.clone_url ?? "").trim() || String(state.appSettings.voicestudio_url ?? "").trim());
    // Klon server ulanmaguncha klon ovoz tanlovda ko'rinmaydi (TZ-06/19, B10)
    const voiceOpts = [...VOICES, ...(cloneOn ? (myVoices ?? []).map((v) => ["clone:" + v.id, "🎙 " + v.name + " (klon)"]) : [])];
    body.append(H("Ovoz", "Javoblarni o‘qish, ovozli suhbat va videolardagi diktor ovozi."),
      row("Ovoz", "Chat, ovozli suhbat va motion videolarda ishlatiladi.", select("voice", voiceOpts)),
      row("Sinab ko‘rish", "", h("button", { class: "btn", type: "button", onclick: () => speech.speak(`Salom, ${displayName()}! Men AFEKS. Bugun nima qilamiz?`) }, icon("speaker"), "Eshitish")),
      row("Tezlik", "Gapirish tezligi.", rate),
      row("AI ovoz", "Tabiiy neyron ovoz. U ishlamay qolsa, brauzer ovoziga o‘tilganini ekranda aytamiz.", toggle("aiVoice")),
      row("Javoblarni avtomatik o‘qish", "Har javob tugagach ovoz bilan o‘qiladi.", toggle("autoSpeak")),
      row("Mikrofon tili", "Nutqni tanish aniqroq bo‘ladi.", select("sttLang", [["uz", "O‘zbek"], ["ru", "Rus"], ["en", "Ingliz"], ["auto", "Avtomatik"]])),
      H("Ovozni klonlash", cloneOn ? "O‘z ovozingizni yozing — AFEKS keyin sizning ovozingizda gapiradi. Yozuv faqat sizning ruxsatingiz bilan olinadi va istalgan vaqtda o‘chiriladi." : "Tez orada. Bu imkoniyat hozircha ishga tushirilmagan."),
      cloneOn ? cloneRecorder() : null,
      (myVoices ?? []).length ? h("div", { class: "list" }, myVoices.map((v) => h("div", { class: "list-row" }, icon("mic"), h("div", { class: "grow" }, h("b", {}, v.name), h("small", { class: "muted" }, fmtDate(v.created_at))),
        h("audio", { src: v.audio_url, controls: true, preload: "none", style: { height: "34px" } }),
        h("button", { class: "icon-btn danger", type: "button", "aria-label": "O‘chirish", onclick: async () => { if (!confirm("Ovoz o‘chirilsinmi?")) return; await sb.from("voices").delete().eq("id", v.id); settingsView("voice"); } }, icon("trash"))))) : null);
  }

  // ------------------------------------------------ Tarif (TZ-30): kredit yo'q — har amal uchun 6 soat / 7 kun
  if (tab === "billing") {
    const plans = state.appSettings.plans ?? {};
    const topup = (state.appSettings.topup ?? []).filter((t) => t.plan);
    const cfg = state.appSettings.plan_limits ?? {};
    const cur = planOf();
    const { data: reqs } = await sb.from("payment_requests").select("*").order("created_at", { ascending: false }).limit(20);
    const feats = Object.entries(cfg.features ?? {});
    const cell = (pl, f) => { const v = cfg.plans?.[pl]?.[f]; return !v || (!v.h6 && !v.d7) ? h("span", { class: "muted" }, "—") : h("span", {}, `${v.h6} / ${v.d7}`); };
    body.append(H("Tarif", "Har bir imkoniyat alohida hisoblanadi: so‘nggi 6 soat va so‘nggi 7 kun ichida qancha ishlatish mumkinligi. Obuna muddati — alohida."),
      h("div", { class: "kpis" },
        h("div", { class: "kpi" }, h("span", {}, "Joriy tarif"), h("b", {}, PLAN_NAME[cur] ?? cur)),
        h("div", { class: "kpi" }, h("span", {}, "Obuna tugashi"), h("b", { style: { fontSize: "16px" } }, p.plan_expires_at && cur !== "free" ? fmtLocal(p.plan_expires_at) : "—"))),
      h("div", { class: "plan-cards" }, ["free", "pro", "ultra"].map((k) => {
        const pl = plans[k] ?? {}; const pk = topup.find((t) => t.plan === k);
        return h("div", { class: "plan-card" + (k === cur ? " on" : "") + (k === "pro" ? " hot" : "") },
          h("span", { class: "plan-badge plan-" + k }, PLAN_NAME[k]),
          h("b", { class: "plan-price" }, pk ? Number(pk.amount_uzs).toLocaleString("ru-RU") + " so‘m" : (pl.price ?? "0 so‘m"), pk ? h("small", {}, ` / ${pk.plan_days ?? 30} kun`) : null),
          h("ul", {}, (pl.models ?? []).map((m) => h("li", {}, MODELS.find((x) => x.id === m)?.name ?? m)),
            h("li", {}, k === "free" ? `Ovozli suhbat: har suhbat ${cfg.voice?.free_session_minutes ?? 15} daqiqagacha` : "Ovozli suhbat: suhbat uzunligi cheklanmagan")),
          k === cur ? h("button", { class: "btn", type: "button", disabled: true }, "Joriy tarif") : pk ? h("button", { class: "btn primary", type: "button", onclick: () => buy(pk) }, `${PLAN_NAME[k]}ga o‘tish`) : null);
      })),
      h("h3", { class: "set-sub" }, "Limitlar jadvali (6 soat / 7 kun)"),
      h("div", { class: "tbl-wrap" }, h("table", { class: "tbl limits-tbl" },
        h("thead", {}, h("tr", {}, h("th", {}, "Imkoniyat"), h("th", {}, "Birlik"), ...["free", "pro", "ultra"].map((k) => h("th", { class: k === cur ? "cur" : "" }, PLAN_NAME[k])))),
        h("tbody", {}, feats.map(([f, d]) => h("tr", {}, h("td", {}, d.label), h("td", { class: "muted" }, d.unit), ...["free", "pro", "ultra"].map((k) => h("td", { class: k === cur ? "cur" : "" }, cell(k, f)))))))),
      h("small", { class: "muted" }, `Limitlar versiyasi: ${cfg.version ?? 1}. Ovozli suhbat xabarlari limitdan yechilmaydi. Sonlar mahsulot egasi tomonidan tasdiqlangach e’lon qilinadi.`),
      h("h3", { class: "set-sub" }, "Promo kod"), promoForm(),
      reqs?.length ? h("div", {}, h("h3", { class: "set-sub" }, "To‘lov so‘rovlarim"), h("div", { class: "tbl-wrap" }, h("table", { class: "tbl" }, h("tbody", {}, reqs.map((r) => h("tr", {},
        h("td", {}, r.title), h("td", {}, som(r.amount_uzs)), h("td", {}, h("span", { class: "badge " + ({ approved: "ok", rejected: "bad" }[r.status] ?? "") }, { pending: "Kutilmoqda", approved: "Tasdiqlandi", rejected: "Rad etildi" }[r.status] ?? r.status)), h("td", { class: "muted" }, r.admin_note ?? ""), h("td", { class: "muted" }, fmtLocal(r.created_at)))))))) : null);
  }

  // ------------------------------------------------ Foydalanish (TZ-30.3)
  if (tab === "usage") {
    const box = h("div", {}, h("div", { class: "loading-box" }, h("div", { class: "spinner" }), "Yuklanmoqda…"));
    body.append(H("Foydalanish", "Har bir imkoniyat bo‘yicha: so‘nggi 6 soat va so‘nggi 7 kun. Eski sarflar vaqt o‘tishi bilan asta-sekin bo‘shaydi."), box);
    const bar = (used, lim) => { const pct = lim ? Math.min(100, Math.round((used / lim) * 100)) : 0; return h("div", { class: "bar" + (pct > 85 ? " hot" : ""), role: "progressbar", "aria-valuenow": String(used), "aria-valuemax": String(lim) }, h("i", { style: { width: pct + "%" } })); };
    try {
      const u = await myUsage();
      box.replaceChildren(...(u.features ?? []).map((f) => {
        const off = !f.admin && Number(f.h6) <= 0 && Number(f.d7) <= 0;
        return h("div", { class: "usage-row" },
          h("div", { class: "row" }, h("b", {}, f.label), h("span", { class: "spacer" }), off ? h("span", { class: "badge" }, "tarifda yo‘q") : f.admin ? h("span", { class: "badge acc" }, "admin — cheklanmagan") : null),
          off ? null : h("div", { class: "usage-2" },
            h("div", {}, h("small", { class: "muted" }, `So‘nggi 6 soat: ${f.used_h6} / ${f.h6} ${f.unit}`), bar(Number(f.used_h6), Number(f.h6)), f.next_h6 && Number(f.used_h6) > 0 ? h("small", { class: "muted" }, `Bo‘shay boshlaydi: ${fmtLocal(f.next_h6)}`) : null),
            h("div", {}, h("small", { class: "muted" }, `So‘nggi 7 kun: ${f.used_d7} / ${f.d7} ${f.unit}`), bar(Number(f.used_d7), Number(f.d7)), f.next_d7 && Number(f.used_d7) > 0 ? h("small", { class: "muted" }, `Bo‘shay boshlaydi: ${fmtLocal(f.next_d7)}`) : null)),
          Number(f.reserved) > 0 ? h("small", { class: "muted" }, `Jarayondagi ishlar uchun rezerv: ${f.reserved} ${f.unit} (natija chiqmasa qaytadi)`) : null);
      }), h("p", { class: "muted small-note" }, "Ovozli suhbat xabarlari limitdan yechilmaydi. Free tarifda bitta ovozli suhbat 15 daqiqagacha davom etadi."));
    } catch (e) { box.replaceChildren(h("div", { class: "notice bad" }, "Hisobni yuklab bo‘lmadi: " + e.message)); }
    const { data: snap } = await sb.from("credit_snapshot").select("*").maybeSingle();
    if (snap && (snap.credits > 0 || snap.purchased_credits > 0)) body.append(h("div", { class: "notice", style: { marginTop: "16px" } },
      `Eski kredit tizimidan o‘tish: hisobingizda ${snap.credits} kredit qolgan edi (${fmtLocal(snap.taken_at)}). `, snap.purchased_credits > 0 ? "Sotib olingan qism va faol obunangiz saqlanadi — ekvivalent haqida alohida xabar beramiz." : "Bepul kreditlar yangi limitlar bilan almashtirildi."));
  }

  // ------------------------------------------------ Maxfiylik
  if (tab === "privacy") {
    body.append(H("Maxfiylik", "Ma’lumotlaringiz qanday saqlanishini boshqaring."),
      row("Chat tarixini saqlash", "O‘chirilsa — yangi chatlar saqlanmaydi (vaqtinchalik rejim).", toggle("saveHistory")),
      row("Rasmlarni lentaga avtomatik qo‘yish", "Yangi rasmlaringiz Ilhom lentasida boshqalarga ko‘rinadi.", toggle("autoPublic")),
      row("Ma’lumotlarni yuklab olish", "Chatlar, prezentatsiyalar va assignmentlar — JSON.", h("button", { class: "btn", type: "button", onclick: async () => {
        const [c, d, a] = await Promise.all([sb.from("chats").select("*, messages(role,content,created_at)"), sb.from("decks").select("*"), sb.from("assignments").select("*")]);
        h("a", { href: URL.createObjectURL(new Blob([JSON.stringify({ profile: state.profile, chats: c.data, decks: d.data, assignments: a.data }, null, 2)], { type: "application/json" })), download: "afeks-malumotlarim.json" }).click();
      } }, icon("download"), "Yuklab olish")),
      row("Barcha chatlarni o‘chirish", "Qaytarib bo‘lmaydi.", h("button", { class: "btn danger", type: "button", onclick: async () => {
        if (!confirm("Barcha chatlaringiz butunlay o‘chiriladi. Davom etasizmi?")) return;
        await sb.from("chats").delete().eq("user_id", state.user.id);
        state.chats = []; renderSidebar(); toast("O‘chirildi");
      } }, icon("trash"), "O‘chirish")),
      row("Hisobni o‘chirish", "Hisob va barcha ma’lumotlarni o‘chirish uchun so‘rov yuboriladi.", h("button", { class: "btn danger", type: "button", onclick: async () => {
        if (!confirm("Hisobingizni o‘chirish so‘rovi yuborilsinmi?")) return;
        const { error } = await sb.from("issues").insert({ level: "user", source: "hisobni o‘chirish", title: "Hisobni o‘chirish so‘rovi", details: `${state.profile?.email ?? ""} (${state.user.id})`, user_id: state.user.id });
        toast(error ? error.message : "So‘rov yuborildi. 3 kun ichida o‘chiriladi.");
      } }, "So‘rov yuborish")),
      h("p", { class: "muted small-note" }, "AFEKS sizning chatlaringizni boshqa foydalanuvchilarga ko‘rsatmaydi va reklama uchun sotmaydi. ", h("a", { href: "#/privacy" }, "Maxfiylik siyosati")));
  }

  // ------------------------------------------------ Xavfsizlik
  if (tab === "security") {
    const pw1 = h("input", { class: "input", type: "password", autocomplete: "new-password", placeholder: "Yangi parol (kamida 8 belgi)", style: { width: "260px" } });
    const ids = state.user?.identities ?? [];
    const provs = new Set([state.user?.app_metadata?.provider, ...ids.map((i) => i.provider)].filter(Boolean));
    const em = state.user?.email ?? "";
    const methods = [
      ["Google", !!state.user?.user_metadata?.google_sub || provs.has("google")],
      ["Email", !em.endsWith("@phone.afeks.uz") && !em.endsWith("@telegram.afeks.uz")],
      ["Telefon (Telegram kod)", em.endsWith("@phone.afeks.uz") || !!state.profile?.phone],
      ["Telegram", !!state.user?.user_metadata?.telegram_id],
    ];
    body.append(H("Xavfsizlik", "Hisobingizni himoya qiling."),
      row("Hisob", em.endsWith(".afeks.uz") ? (state.profile?.phone ?? "Telefon/Telegram hisobi") : em, h("span", { class: "badge ok" }, "Faol")),
      row("Kirish usullari", "Hisobingizga ulangan usullar.", h("div", { class: "row" }, methods.map(([n, on]) => h("span", { class: "badge" + (on ? " ok" : "") }, (on ? "✓ " : "") + n)))),
      row("Parolni o‘rnatish / o‘zgartirish", "Email va parol bilan kirish uchun.", h("form", { class: "row", onsubmit: async (e) => {
        e.preventDefault();
        if (pw1.value.length < 8) return toast("Kamida 8 belgi", "bad");
        const { error } = await sb.auth.updateUser({ password: pw1.value });
        pw1.value = "";
        toast(error ? error.message : "Parol yangilandi", error ? "bad" : "");
      } }, pw1, h("button", { class: "btn", type: "submit" }, "Saqlash"))),
      row("Oxirgi kirish", "", h("span", { class: "muted" }, fmtLocal(state.user?.last_sign_in_at))),
      row("Barcha qurilmalardan chiqish", "Boshqa telefon va kompyuterlardagi seanslar ham yopiladi.", h("button", { class: "btn danger", type: "button", onclick: async () => {
        if (!confirm("Barcha qurilmalardan chiqilsinmi?")) return;
        await sb.auth.signOut({ scope: "global" }); location.hash = "/"; location.reload();
      } }, icon("logout"), "Hammasidan chiqish")),
      row("Shu qurilmadan chiqish", "", h("button", { class: "btn", type: "button", onclick: async () => { await sb.auth.signOut(); location.hash = "/"; location.reload(); } }, icon("logout"), "Chiqish")),
      row("Muammo haqida xabar", "Shubhali faollik yoki xato — admin ko‘radi.", h("button", { class: "btn", type: "button", onclick: async () => {
        const t = prompt("Muammoni qisqacha yozing:");
        if (!t) return;
        const { error } = await sb.from("issues").insert({ level: "user", source: "foydalanuvchi", title: t.slice(0, 200), details: `${em}\n${navigator.userAgent}`, user_id: state.user.id });
        toast(error ? error.message : "Rahmat! Yuborildi.");
      } }, "Xabar yuborish")));
  }

  // ------------------------------------------------ Tugmalar
  if (tab === "keys") {
    const K = [["Enter", "Xabar yuborish"], ["Shift + Enter", "Yangi qator"], ["Esc", "Javobni to‘xtatish / taqdimotdan chiqish"], ["Ctrl/⌘ + K", "Yangi chat"], ["Ctrl/⌘ + B", "Yon panel"], ["Ctrl/⌘ + /", "Xabar maydoni"], ["Ctrl/⌘ + ,", "Sozlamalar"], ["→ / ← / Probel", "Taqdimotda slayd almashtirish"],
      ["/rasm …", "Chatda rasm yasash"], ["/video …", "Video studiyasini ochish"], ["/slayd …", "Prezentatsiya"], ["/assignment …", "Assignment"]];
    body.append(H("Klaviatura tugmalari"), h("div", { class: "tbl-wrap" }, h("table", { class: "tbl" }, h("tbody", {}, K.map(([k, d]) => h("tr", {}, h("td", { style: { width: "200px" } }, h("span", { class: "kbd" }, k)), h("td", {}, d)))))));
  }
}

// ------------------------------------------------ To'lov so'rovi
async function buy(pk) {
  const info = String(state.appSettings.payment_info ?? "");
  let file = null;
  const fileIn = h("input", { type: "file", accept: "image/*,application/pdf", onchange: (e) => (file = e.target.files[0]) });
  const note = h("input", { class: "input", placeholder: "Izoh (ixtiyoriy): karta oxirgi 4 raqami, vaqt…" });
  const send = h("button", { class: "btn primary", type: "button" }, "So‘rov yuborish");
  const m = modal(pk.title, h("div", { class: "col" },
    h("div", { class: "kpi" }, h("span", {}, "To‘lov summasi"), h("b", {}, som(pk.amount_uzs))),
    h("div", { class: "notice", style: { whiteSpace: "pre-wrap" } }, info),
    h("label", { class: "field" }, "Chek (skrinshot)", fileIn), note,
    h("small", { class: "muted" }, "Admin chekni tekshirib tasdiqlaydi — tarif avtomatik yoqiladi. Odatda 5–30 daqiqa.")), [send]);
  send.onclick = async () => {
    if (!file) return toast("Chek rasmini yuklang", "bad");
    send.disabled = true;
    const path = `${state.user.id}/receipts/${Date.now()}.${file.name.split(".").pop()}`;
    const up = await sb.storage.from("media").upload(path, file, { contentType: file.type });
    if (up.error) { send.disabled = false; return toast(up.error.message, "bad"); }
    const { error } = await sb.from("payment_requests").insert({ user_id: state.user.id, package_id: pk.id, title: pk.title, amount_uzs: pk.amount_uzs, credits: pk.credits, plan: pk.plan ?? null, plan_days: pk.plan_days ?? null, method: "karta", receipt_url: sb.storage.from("media").getPublicUrl(path).data.publicUrl, note: note.value });
    if (error) { send.disabled = false; return toast(error.message, "bad"); }
    m.close(); toast("So‘rov yuborildi! Tasdiqlangach xabar beramiz."); settingsView("billing");
  };
}

// ------------------------------------------------ Ovoz klonlash yozuvchisi
const CLONE_TEXT = "Assalomu alaykum! Men bugun o‘z ovozimni yozib olyapman. Bu matnni sekin va aniq o‘qiyman, shunda sun’iy intellekt ovozimni yaxshi o‘rganadi. Rahmat va omad!";
function cloneRecorder() {
  const rec = new Recorder();
  let blob = null, timer = null, sec = 0;
  const name = h("input", { class: "input", placeholder: "Ovoz nomi: masalan, Mening ovozim", style: { maxWidth: "300px" } });
  const time = h("b", { class: "mono" }, "0:00");
  const preview = h("div", {});
  const recBtn = h("button", { class: "btn", type: "button" }, icon("mic"), "Yozishni boshlash");
  const saveBtn = h("button", { class: "btn primary", type: "button", disabled: true }, "Saqlash");
  recBtn.onclick = async () => {
    if (rec.rec?.state === "recording") {
      blob = await rec.stop(); clearInterval(timer);
      recBtn.replaceChildren(icon("mic"), "Qayta yozish"); recBtn.classList.remove("danger");
      preview.replaceChildren(h("audio", { src: URL.createObjectURL(blob), controls: true }));
      saveBtn.disabled = sec < 5;
      if (sec < 5) toast("Kamida 6–15 soniya yozing", "bad");
      return;
    }
    try { await rec.start(); } catch { return toast("Mikrofonga ruxsat bering", "bad"); }
    sec = 0; time.textContent = "0:00";
    timer = setInterval(() => { sec++; time.textContent = `0:${String(sec).padStart(2, "0")}`; if (sec >= 25) recBtn.click(); }, 1000);
    recBtn.replaceChildren(icon("stop"), "To‘xtatish"); recBtn.classList.add("danger");
  };
  saveBtn.onclick = async () => {
    if (!blob) return;
    saveBtn.disabled = true;
    const ext = blob.type.includes("mp4") ? "m4a" : "webm";
    const path = `${state.user.id}/voices/${Date.now()}.${ext}`;
    const up = await sb.storage.from("media").upload(path, blob, { contentType: blob.type });
    if (up.error) { saveBtn.disabled = false; return toast(up.error.message, "bad"); }
    const { data, error } = await sb.from("voices").insert({ user_id: state.user.id, name: name.value.trim() || "Mening ovozim", audio_url: sb.storage.from("media").getPublicUrl(path).data.publicUrl, ref_text: CLONE_TEXT }).select("id").single();
    if (error) { saveBtn.disabled = false; return toast(error.message, "bad"); }
    await saveSettings({ voice: "clone:" + data.id });
    toast("Ovoz saqlandi va tanlandi!"); settingsView("voice");
  };
  return h("div", { class: "card col" },
    h("small", { class: "muted" }, "Quyidagi matnni tinch joyda, tabiiy ovozda o‘qing (10–20 soniya):"),
    h("blockquote", { class: "clone-text" }, CLONE_TEXT),
    h("div", { class: "row" }, recBtn, time, h("span", { class: "spacer" }), name, saveBtn), preview);
}

// ------------------------------------------------ Promo kod (TZ-05): bo'sh maydon, oldindan ko'rish, aniq holatlar, ikki marta bosilmaydi
const FEAT_LABEL = () => Object.fromEntries(Object.entries(state.appSettings.plan_limits?.features ?? {}).map(([k, v]) => [k, v]));
function promoDescribe(d) {
  const parts = [];
  if (d.plan && d.plan_days) parts.push(`${PLAN_NAME[d.plan] ?? d.plan} tarif ${d.plan_days} kunga`);
  if (d.bonus_feature && d.bonus_units) { const f = FEAT_LABEL()[d.bonus_feature]; parts.push(`${f?.label ?? d.bonus_feature}: +${d.bonus_units} ${f?.unit ?? ""} (6 soatlik va 7 kunlik limitga, ${d.bonus_days} kun amal qiladi)`); }
  return parts.join(" va ") || "imtiyoz";
}
export function promoForm(onDone) {
  const code = h("input", { class: "input", placeholder: "PROMO KOD", autocomplete: "off", style: { textTransform: "uppercase", width: "220px" }, "aria-label": "Promo kod", "aria-describedby": "promo-msg" });
  const msg = h("div", { id: "promo-msg", role: "status" });
  const btn = h("button", { class: "btn primary", type: "submit" }, icon("gift"), "Tekshirish");
  let preview = null;
  code.addEventListener("input", () => { preview = null; btn.replaceChildren(icon("gift"), "Tekshirish"); msg.replaceChildren(); });
  const form = h("form", { class: "col", style: { gap: "8px" }, onsubmit: async (e) => {
    e.preventDefault();
    const v = code.value.trim();
    if (!v) { msg.replaceChildren(h("div", { class: "notice bad" }, "Promo kodni kiriting")); code.focus(); return; }
    btn.disabled = true; const old = [...btn.childNodes]; btn.textContent = "Tekshirilmoqda…";
    try {
      if (!preview) {
        const { data } = await sb.rpc("afeks_promo_preview", { p_code: v });
        if (!data?.ok) { msg.replaceChildren(h("div", { class: "notice bad" }, "Bunday promo kod mavjud emas")); btn.replaceChildren(...old); return; }
        preview = data;
        msg.replaceChildren(h("div", { class: "notice" }, `Bu kod beradi: ${promoDescribe(data)}${data.expires_at ? `. Kod amal qiladi: ${fmtLocal(data.expires_at)} gacha` : ""}. Faollashtirasizmi?`));
        btn.replaceChildren(icon("check"), "Faollashtirish");
        return;
      }
      const { data, error } = await sb.rpc("afeks_redeem_promo", { p_code: v });
      if (error || !data?.ok) { msg.replaceChildren(h("div", { class: "notice bad" }, error?.message ?? data?.error ?? "Xato")); preview = null; btn.replaceChildren(icon("gift"), "Tekshirish"); return; }
      msg.replaceChildren(h("div", { class: "notice" }, `Faollashtirildi: ${promoDescribe(data)}.`));
      code.value = ""; preview = null; btn.replaceChildren(icon("gift"), "Tekshirish");
      await loadProfile(); const { renderSidebar } = await import("./shell.js"); renderSidebar();
      try { localStorage.setItem("afeks-plan-ping", String(Date.now())); } catch { /* */ }
      onDone?.(data);
    } finally { btn.disabled = false; if (btn.textContent === "Tekshirilmoqda…") btn.replaceChildren(icon("gift"), "Tekshirish"); }
  } }, h("div", { class: "row" }, code, btn), msg);
  return form;
}

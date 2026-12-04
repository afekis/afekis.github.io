// Sozlamalar (Claude Code uslubida: bo'limlar, aniq izohlar, darhol saqlanadi)
import { h, icon, state, sb, toast, saveSettings, loadProfile, speech, fmtDate, go } from "./core.js";
import { shell, MODELS, renderSidebar } from "./shell.js";

const TABS = [["general", "Umumiy"], ["model", "Model"], ["voice", "Ovoz"], ["account", "Hisob va promo-kod"], ["usage", "Limitlar"], ["keys", "Tugmalar"], ["data", "Ma’lumotlar"]];

function row(title, desc, control) {
  return h("div", { class: "set-row" }, h("div", { class: "l" }, h("b", {}, title), desc ? h("span", {}, desc) : null), control);
}
function toggle(key, onChange) {
  return h("label", { class: "switch" }, h("input", { type: "checkbox", checked: !!state.settings[key], "aria-label": key, onchange: async (e) => { await saveSettings({ [key]: e.target.checked }); onChange?.(e.target.checked); toast("Saqlandi"); } }), h("span", {}));
}
function select(key, options) {
  return h("select", { class: "select", style: { width: "auto", minWidth: "200px" }, onchange: async (e) => { await saveSettings({ [key]: e.target.value }); toast("Saqlandi"); } },
    options.map(([v, l]) => h("option", { value: v, selected: String(state.settings[key]) === String(v) }, l)));
}

export async function settingsView(tab = "general") {
  const view = shell("settings", "Sozlamalar");
  const body = h("div", {});
  const tabs = h("div", { class: "tabs", role: "tablist" }, TABS.map(([id, l]) => h("button", { type: "button", role: "tab", class: id === tab ? "on" : "", "aria-selected": String(id === tab), onclick: () => go("/settings/" + id) }, l)));
  view.append(h("div", { class: "wrap" }, h("div", { class: "studio-head" }, h("h1", {}, "Sozlamalar")), tabs, body));
  const p = state.profile ?? {};

  if (tab === "general") {
    body.append(
      row("Mavzu", "Yorug‘, qorong‘i yoki tizimga mos.", select("theme", [["system", "Tizim bo‘yicha"], ["light", "Yorug‘"], ["dark", "Qorong‘i"]])),
      row("Javob tili", "AFEKS qaysi tilda javob bersin.", select("language", [["auto", "Men yozgan tilda"], ["o'zbek (lotin)", "O‘zbek (lotin)"], ["o'zbek (kirill)", "O‘zbek (kirill)"], ["rus", "Rus"], ["ingliz", "Ingliz"]])),
      row("Enter bilan yuborish", "O‘chirilsa — Ctrl+Enter bilan yuboriladi, Enter yangi qator.", toggle("sendOnEnter")),
      row("Ism", "Sidebar va salomlashuvda ko‘rinadi.", (() => {
        const inp = h("input", { class: "input", value: p.full_name ?? "", style: { width: "240px" } });
        return h("div", { class: "row" }, inp, h("button", { class: "btn", type: "button", onclick: async () => {
          const { error } = await sb.from("profiles").update({ full_name: inp.value }).eq("id", state.user.id);
          if (error) return toast(error.message, "bad");
          await loadProfile(); renderSidebar(); toast("Saqlandi");
        } }, "Saqlash"));
      })()));
  }

  if (tab === "model") {
    const temp = h("input", { type: "range", min: "0", max: "1.2", step: "0.1", value: state.settings.temperature ?? 0.7, "aria-label": "Ijodkorlik" });
    const tv = h("b", { style: { width: "34px" } }, String(state.settings.temperature ?? 0.7));
    temp.oninput = () => (tv.textContent = temp.value);
    temp.onchange = async () => { await saveSettings({ temperature: Number(temp.value) }); toast("Saqlandi"); };
    const instr = h("textarea", { class: "textarea", rows: "6", placeholder: "Masalan: Men dizaynerman. Javoblarni qisqa, ro‘yxat ko‘rinishida yoz. Kod misollarini Python’da ber." });
    instr.value = state.settings.instructions ?? "";
    body.append(
      row("Standart model", "Yangi chatlar shu model bilan boshlanadi.", select("model", MODELS.map((m) => [m.id, m.name]))),
      h("div", { class: "grid", style: { margin: "16px 0" } }, MODELS.map((m) => h("div", { class: "card" }, h("b", {}, m.name), h("p", { class: "muted", style: { margin: "6px 0 0", fontSize: "14px" } }, m.d)))),
      row("Ijodkorlik (temperature)", "0 — aniq va barqaror, 1+ — ijodiy va xilma-xil.", h("div", { class: "row" }, temp, tv)),
      h("div", { class: "set-row", style: { flexDirection: "column", alignItems: "stretch" } },
        h("div", { class: "l" }, h("b", {}, "Shaxsiy ko‘rsatmalar"), h("span", {}, "Har bir chatda AFEKS shu ko‘rsatmalarni hisobga oladi (CLAUDE.md kabi).")),
        instr, h("div", {}, h("button", { class: "btn primary", type: "button", onclick: async () => { await saveSettings({ instructions: instr.value }); toast("Ko‘rsatmalar saqlandi"); } }, "Saqlash"))));
  }

  if (tab === "voice") {
    const voices = speechSynthesis.getVoices();
    const rate = h("input", { type: "range", min: "0.6", max: "1.6", step: "0.1", value: state.settings.voiceRate ?? 1, "aria-label": "Tezlik" });
    rate.onchange = async () => { await saveSettings({ voiceRate: Number(rate.value) }); toast("Saqlandi"); };
    body.append(
      row("AI ovoz (Gemini TTS)", "Tabiiyroq ovoz. O‘chirilsa yoki ishlamasa — brauzer ovozi.", toggle("aiVoice")),
      row("Javoblarni avtomatik o‘qish", "Har bir javob tugagach ovoz bilan o‘qiladi.", toggle("autoSpeak")),
      row("Brauzer ovozi", "Zaxira ovoz.", h("select", { class: "select", style: { width: "auto", maxWidth: "280px" }, onchange: async (e) => { await saveSettings({ voiceName: e.target.value }); } },
        h("option", { value: "" }, "Avtomatik"), voices.map((v) => h("option", { value: v.name, selected: v.name === state.settings.voiceName }, `${v.name} (${v.lang})`)))),
      row("Tezlik", "Gapirish tezligi.", rate),
      row("Sinab ko‘rish", "", h("button", { class: "btn", type: "button", onclick: () => speech.speak("Salom! Men AFEKS. Sizga qanday yordam bera olaman?") }, icon("speaker"), "Eshitish")),
      row("Ovozli suhbat", "Chatdagi to‘lqin tugmasi yoki bu yerdan.", h("a", { class: "btn primary", href: "#/app?voice=1" }, icon("wave"), "Boshlash")));
  }

  if (tab === "account") {
    const code = h("input", { class: "input", placeholder: "PROMO-KOD", style: { textTransform: "uppercase", width: "220px" }, "aria-label": "Promo-kod" });
    const msg = h("div", {});
    const { data: reds } = await sb.from("promo_redemptions").select("created_at, promo_codes(code,credits,plan,plan_days)").eq("user_id", state.user.id).order("created_at", { ascending: false });
    body.append(
      h("div", { class: "kpis", style: { marginBottom: "16px" } },
        h("div", { class: "kpi" }, h("span", {}, "Tarif"), h("b", {}, (p.plan ?? "free").toUpperCase())),
        h("div", { class: "kpi" }, h("span", {}, "Kreditlar"), h("b", { "data-credits": "" }, p.credits ?? 0)),
        h("div", { class: "kpi" }, h("span", {}, "Tarif muddati"), h("b", { style: { fontSize: "18px" } }, p.plan_expires_at ? fmtDate(p.plan_expires_at) : "—"))),
      h("div", { class: "card col" },
        h("b", {}, "Promo-kod"),
        h("form", { class: "row", onsubmit: async (e) => {
          e.preventDefault();
          if (!code.value.trim()) return;
          const { data, error } = await sb.rpc("afeks_redeem_promo", { p_code: code.value.trim() });
          if (error || !data?.ok) { msg.replaceChildren(h("div", { class: "notice bad" }, error?.message ?? data.error)); return; }
          msg.replaceChildren(h("div", { class: "notice" }, `Qabul qilindi! +${data.credits} kredit${data.plan ? `, ${data.plan.toUpperCase()} tarif ${data.plan_days} kunga` : ""}.`));
          code.value = "";
          await loadProfile(); renderSidebar();
          setTimeout(() => settingsView("account"), 1500);
        } }, code, h("button", { class: "btn primary", type: "submit" }, icon("gift"), "Faollashtirish")),
        msg),
      reds?.length ? h("div", { style: { marginTop: "16px" } }, h("b", {}, "Ishlatilgan kodlar"),
        h("div", { class: "tbl-wrap", style: { marginTop: "8px" } }, h("table", { class: "tbl" }, h("tbody", {}, reds.map((r) => h("tr", {},
          h("td", { class: "mono" }, r.promo_codes?.code), h("td", {}, `+${r.promo_codes?.credits ?? 0} kredit`), h("td", {}, r.promo_codes?.plan ? `${r.promo_codes.plan} · ${r.promo_codes.plan_days} kun` : ""), h("td", { class: "muted" }, fmtDate(r.created_at)))))))) : null,
      h("p", { class: "muted", style: { fontSize: "14px", marginTop: "18px" } }, "Pro yoki Biznes tarif sotib olish uchun: ", h("a", { href: "https://t.me/amirhonsh", target: "_blank", rel: "noopener" }, "Telegram @amirhonsh")));
  }

  if (tab === "usage") {
    const lim = state.appSettings.limits ?? {};
    const costs = state.appSettings.costs ?? {};
    const since = new Date(Date.now() - 7 * 86400_000).toISOString();
    const { data: gens } = await sb.from("generations").select("kind,status,created_at").eq("user_id", state.user.id).gte("created_at", since);
    const byKind = {};
    for (const g of gens ?? []) if (g.status === "ok") byKind[g.kind] = (byKind[g.kind] ?? 0) + 1;
    const names = { chat: "Chat javoblari", image: "Rasmlar", video: "Videolar", slides: "Prezentatsiyalar", research: "Assignment izlanishlari", voice: "Ovoz" };
    body.append(
      h("h3", { style: { fontSize: "18px", margin: "0 0 10px" } }, "Sizning tarif limitlaringiz"),
      h("div", { class: "kpis" }, ["free", "pro", "business"].map((pl) => h("div", { class: "kpi", style: pl === (p.plan ?? "free") ? { borderColor: "var(--accent)" } : {} },
        h("span", {}, pl.toUpperCase() + (pl === (p.plan ?? "free") ? " · sizniki" : "")),
        h("small", {}, `Daqiqasiga: ${lim[pl]?.per_minute ?? "—"}`), h("small", {}, `Kuniga: ${lim[pl]?.per_day ?? "—"}`), h("small", {}, `Kredit/oy: ${lim[pl]?.credits_month ?? "—"}`)))),
      h("h3", { style: { fontSize: "18px", margin: "22px 0 10px" } }, "Narxlar (kredit)"),
      h("div", { class: "tbl-wrap" }, h("table", { class: "tbl" }, h("tbody", {},
        [["AFEKS 2.5 javobi", costs.chat_2_5], ["AFEKS 3.5 Pro javobi", costs.chat_3_5_pro], ["1 ta rasm", costs.image], ["AI video", costs.video], ["Prezentatsiya (+ har slayd rasmi)", costs.slides], ["Assignment", costs.research], ["Ovozni matnga", costs.voice]]
          .map(([k, v]) => h("tr", {}, h("td", {}, k), h("td", {}, h("b", {}, String(v ?? 0)))))))),
      h("h3", { style: { fontSize: "18px", margin: "22px 0 10px" } }, "Oxirgi 7 kun"),
      Object.keys(byKind).length ? h("div", { class: "kpis" }, Object.entries(byKind).map(([k, n]) => h("div", { class: "kpi" }, h("span", {}, names[k] ?? k), h("b", {}, n)))) : h("p", { class: "muted" }, "Hali foydalanilmagan."));
  }

  if (tab === "keys") {
    const K = [["Enter", "Xabar yuborish"], ["Shift + Enter", "Yangi qator"], ["Esc", "Javobni to‘xtatish / oynani yopish"], ["Ctrl/⌘ + K", "Yangi chat"], ["Ctrl/⌘ + B", "Yon panelni yopish/ochish"], ["Ctrl/⌘ + /", "Xabar maydoniga o‘tish"], ["Ctrl/⌘ + ,", "Sozlamalar"], ["→ / ←", "Taqdimotda slayd almashtirish"],
      ["/rasm …", "Chatda rasm yasash"], ["/video …", "Chatda video yasash"], ["/slayd …", "Prezentatsiya studiyasini mavzu bilan ochish"], ["/assignment …", "Assignment studiyasini ochish"]];
    body.append(h("div", { class: "tbl-wrap" }, h("table", { class: "tbl" }, h("tbody", {}, K.map(([k, d]) => h("tr", {}, h("td", { style: { width: "200px" } }, h("span", { class: "kbd" }, k)), h("td", {}, d)))))));
  }

  if (tab === "data") {
    body.append(
      row("Chatlarni yuklab olish", "Barcha chat va xabarlar JSON faylida.", h("button", { class: "btn", type: "button", onclick: async () => {
        const { data: chats } = await sb.from("chats").select("*, messages(role,content,created_at)").order("created_at");
        const a = h("a", { href: URL.createObjectURL(new Blob([JSON.stringify(chats, null, 2)], { type: "application/json" })), download: "afeks-chatlar.json" });
        a.click();
      } }, icon("download"), "Yuklab olish")),
      row("Barcha chatlarni o‘chirish", "Qaytarib bo‘lmaydi.", h("button", { class: "btn danger", type: "button", onclick: async () => {
        if (!confirm("Barcha chatlaringiz butunlay o‘chiriladi. Davom etasizmi?")) return;
        await sb.from("chats").delete().eq("user_id", state.user.id);
        state.chats = []; renderSidebar(); toast("O‘chirildi");
      } }, icon("trash"), "O‘chirish")),
      row("Muammo haqida xabar berish", "Admin ko‘radi va javob beradi.", h("button", { class: "btn", type: "button", onclick: async () => {
        const t = prompt("Muammoni qisqacha yozing:");
        if (!t) return;
        const { error } = await sb.from("issues").insert({ level: "user", source: "foydalanuvchi", title: t.slice(0, 200), details: `${state.profile?.email ?? ""}\n${navigator.userAgent}`, user_id: state.user.id });
        toast(error ? error.message : "Rahmat! Xabaringiz yuborildi.");
      } }, "Xabar yuborish")),
      row("Chiqish", "", h("button", { class: "btn", type: "button", onclick: async () => { await sb.auth.signOut(); location.hash = "/"; location.reload(); } }, icon("logout"), "Chiqish")));
  }
}

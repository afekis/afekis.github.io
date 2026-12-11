// AFEKS Study — shaxsiy mustaqil o'quv tizimi (5 bosqich): manbali maqola → Remotion video dars → AI kurator → test → natijalar tahlili.
import { askIntake } from "./intake.js";
import { h, icon, state, sb, toast, api, md, go, ago, myUsage, usageOf } from "./core.js";
import { shell, needCredits } from "./shell.js";
import { narrationTrack } from "./motion.js";

const LEVELS = [["1-4", "1–4 sinf"], ["5-9", "5–9 sinf"], ["10-11", "10–11 sinf"], ["talaba", "Talaba"], ["kattalar", "Kattalar"]];
const STYLES = [["qattiq", "Qattiqqo‘l"], ["dostona", "Do‘stona"], ["amaliy", "Amaliy"]];
const TIMES = [["15", "15 daq"], ["30", "30 daq"], ["45", "45 daq"], ["60", "60 daq"]];
const STAGES = ["Maqola", "Video dars", "Kurator", "Test", "Natija"];
const TYPE_NAME = { oddiy: "Oddiy", vaziyatli: "Vaziyatli", xato_topish: "Xatoni toping" };
const LIMIT_CODES = ["limit_h6", "limit_d7", "plan"];
const PLAYER_URL = "./vendor/afeks-study-player.js";

async function limitText() {
  try {
    const st = usageOf(await myUsage(), "study");
    if (!st) return "";
    if (st.admin) return "Admin — cheklanmagan";
    return `Har dars 1 ta limit. Qoldi: 6 soatda ${Math.max(0, st.h6 - st.used_h6)}, 7 kunda ${Math.max(0, st.d7 - st.used_d7)} ta dars.`;
  } catch { return ""; }
}

function seg(items, value, onChange, label) {
  const box = h("div", { class: "seg", role: "radiogroup", "aria-label": label });
  const draw = () => box.replaceChildren(...items.map(([v, l]) => h("button", { type: "button", role: "radio", "aria-checked": String(v === value), class: v === value ? "on" : "",
    onclick: () => { value = v; onChange(v); draw(); } }, l)));
  draw();
  return box;
}

const fail = (e, box) => { if (LIMIT_CODES.includes(e.code)) needCredits(e); else if (box) box.replaceChildren(h("div", { class: "retry-box" }, h("span", {}, e.message))); else toast(e.message, "bad"); };
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));


/** Katta jarayon kartasi: bosqichlar ro'yxati, aylanuvchi belgi va o'tgan vaqt — foydalanuvchi ish ketayotganini aniq ko'rsin. */
function progressCard(title, steps, { every = 12000, note = "Sahifani yopmang — tayyor bo‘lishi bilan o‘zi ochiladi." } = {}) {
  let cur = 0, sec = 0;
  const list = h("ol", { class: "sp-steps" });
  const time = h("span", { class: "sp-time" }, "0:00");
  const draw = () => list.replaceChildren(...steps.map((t, k) => h("li", { class: k < cur ? "done" : k === cur ? "on" : "" },
    h("span", { class: "sp-dot", "aria-hidden": "true" }, k < cur ? "✓" : k === cur ? h("span", { class: "spinner sm" }) : String(k + 1)), h("span", {}, t))));
  const el = h("div", { class: "study-progress", role: "status", "aria-live": "polite" },
    h("div", { class: "row", style: { gap: "10px" } }, h("span", { class: "spinner" }), h("b", { class: "grow" }, title), time),
    list, h("small", { class: "muted" }, note));
  draw();
  const t1 = setInterval(() => { sec++; time.textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`; }, 1000);
  const t2 = setInterval(() => { if (cur < steps.length - 1) { cur++; draw(); } }, every);
  return { el, stop() { clearInterval(t1); clearInterval(t2); el.remove(); }, step(k) { cur = k; draw(); } };
}

// [n] havolalarni bosiladigan manbaga aylantiradi; "Manbada aniq tasdiqlanmadi" ni belgilaydi
function citeHtml(text, sources) {
  let html = md(String(text ?? "")).innerHTML;  // md() element qaytaradi — bizga uning HTML matni kerak
  html = html.replace(/\[(\d{1,2})\]/g, (m, n) => { const s = sources?.find((x) => x.n === Number(n)); return s && /^https?:\/\//.test(s.url) ? `<a class="cite" href="${esc(s.url)}" target="_blank" rel="noopener" title="${esc(s.title)}">[${n}]</a>` : m; });
  return html.replace(/\(?Manbada aniq tasdiqlanmadi\)?/g, '<span class="unverified" title="Bu fikr topilgan manbalarda tasdiqlanmadi">⚠ Manbada aniq tasdiqlanmadi</span>');
}

// ---------------------------------------------------------------- Boshlash sahifasi
export async function studyView(id) {
  if (id) return lessonView(id);
  const view = shell("study", "Study");
  const f = { topic: "", level: state.settings.studyLevel ?? "5-9", style: "dostona", goal: "85%+ o‘zlashtirish", minutes: "45", notes: "" };
  const lim = h("small", { class: "muted" });
  limitText().then((t) => (lim.textContent = t));
  const topic = h("input", { class: "input lg", placeholder: "Mavzu yoki fan: masalan, Pifagor teoremasi, Fotosintez, Amir Temur davri…", maxlength: "300", "aria-label": "Mavzu", oninput: (e) => (f.topic = e.target.value), onkeydown: (e) => { if (e.key === "Enter") start.click(); } });
  const goal = h("input", { class: "input", value: f.goal, maxlength: "160", "aria-label": "Maqsad", oninput: (e) => (f.goal = e.target.value), placeholder: "Masalan: 85%+ o‘zlashtirish yoki imtihonga tayyorlanish" });
  const notes = h("textarea", { class: "textarea", rows: "4", placeholder: "Ixtiyoriy: o‘qituvchi bergan reja, konspekt yoki savollar.", oninput: (e) => (f.notes = e.target.value) });
  const stat = h("div", { class: "muted", "aria-live": "polite" });
  const start = h("button", { class: "btn primary lg", type: "button", onclick: async () => {
    if (f.topic.trim().length < 3) { topic.focus(); return toast("Mavzuni yozing."); }
    start.disabled = true;
    const intake = await askIntake("study", f.topic.trim(), { daraja: f.level, vaqt_daqiqa: f.minutes, maqsad: f.goal, uslub: f.style });
    if (intake === null) { start.disabled = false; return; }
    stat.replaceChildren();
    const pc = progressCard(`«${f.topic.trim().slice(0, 60)}» darsi tayyorlanmoqda (30–90 soniya)`, [
      intake ? "Javoblaringiz qabul qilindi — dars sizga moslanadi" : "Mavzu qabul qilindi",
      "Ishonchli manbalar qidirilmoqda", "Topilgan sahifalar o‘qilmoqda va tekshirilmoqda", "Manbalarga tayangan maqola yozilmoqda", "Havolalar qo‘yilmoqda"], { every: 11000 });
    pc.step(1);
    stat.append(pc.el);
    start.replaceChildren(h("span", { class: "spinner sm" }), "Tayyorlanmoqda…");
    stat.scrollIntoView({ behavior: "smooth", block: "center" });
    try {
      const r = await api("study", { topic: f.topic.trim(), level: f.level, style: f.style, goal: f.goal, minutes: Number(f.minutes), notes: f.notes, intake, idem: crypto.randomUUID() });
      pc.stop(); toast("Maqola tayyor!");
      go(`/study/${r.id}`);
    } catch (e) { pc.stop(); fail(e, stat); }
    finally { start.disabled = false; start.replaceChildren(icon("bolt"), "O‘qishni boshlash"); }
  } }, icon("bolt"), "O‘qishni boshlash");

  const row = (label, el) => h("div", { class: "study-field" }, h("b", {}, label), el);
  const list = h("div", { class: "study-list" });
  view.append(h("div", { class: "wrap" },
    h("div", { class: "study-hero" },
      h("span", { class: "badge acc", style: { alignSelf: "flex-start" } }, "Full Self-Study AI"),
      h("h1", {}, "Shaxsiy o‘quv tizimingiz"),
      h("p", { class: "muted" }, "5 bosqich: manbali maqola → video dars → AI kurator bilan suhbat → test → natijalar grafigi va tavsiya. Har bosqich oldingisi tugagach ochiladi."),
      topic,
      row("Ustoz uslubi", seg(STYLES, f.style, (v) => (f.style = v), "Ustoz uslubi")),
      row("Daraja", seg(LEVELS, f.level, (v) => (f.level = v), "Daraja")),
      row("Vaqtim", seg(TIMES, f.minutes, (v) => (f.minutes = v), "Vaqt")),
      row("Maqsadim", goal),
      h("details", { class: "study-notes" }, h("summary", {}, "O‘z konspektim yoki TZ qo‘shish"), notes),
      h("div", { class: "row", style: { flexWrap: "wrap" } }, start, lim),
      stat),
    h("h2", { class: "sec-title" }, "Darslarim"), list));
  topic.focus();

  const { data } = await sb.from("study_lessons").select("id,topic,level,created_at,progress,style:data->>style").order("created_at", { ascending: false }).limit(40);
  if (!data?.length) list.append(h("p", { class: "muted" }, "Hali dars yo‘q. Birinchi mavzuni yozing."));
  for (const l of data ?? []) {
    const p = l.progress ?? {};
    const st = Math.min(5, p.stage ?? 1);
    list.append(h("div", { class: "study-item" },
      h("a", { href: `#/study/${l.id}`, class: "grow" }, h("b", {}, l.topic),
        h("small", { class: "muted" }, [STYLES.find(([v]) => v === l.style)?.[1], ago(l.created_at), p.report ? `natija: ${p.report.mastery}%` : `${st}/5 bosqich`].filter(Boolean).join(" · "))),
      h("button", { class: "icon-btn sm", type: "button", "aria-label": "Darsni o‘chirish", title: "O‘chirish", onclick: async (e) => {
        if (!confirm(`“${l.topic}” darsi o‘chirilsinmi?`)) return;
        await sb.from("study_lessons").delete().eq("id", l.id);
        e.target.closest(".study-item").remove();
      } }, icon("trash"))));
  }
}

// ---------------------------------------------------------------- Dars
async function lessonView(id) {
  const view = shell("study", "Study");
  const load = async () => (await sb.from("study_lessons").select("*").eq("id", id).single()).data;
  let row = await load();
  if (!row) { view.append(h("div", { class: "wrap" }, h("p", {}, "Dars topilmadi."), h("a", { class: "btn", href: "#/study" }, "Orqaga"))); return; }
  if (row.data?.v !== 2) { view.append(h("div", { class: "wrap" }, h("p", {}, "Bu dars eski formatda. Shu mavzuni yangi 5 bosqichli tizimda qayta boshlang."), h("a", { class: "btn primary", href: "#/study" }, "Yangi dars"))); return; }
  const D = () => row.data, P = () => row.progress ?? {};
  let cur = Math.min(5, Math.max(1, P().stage ?? 1));
  let player = null;
  const body = h("div", { class: "study-body" });
  const steps = h("ol", { class: "stage-bar" });
  const unlocked = (i) => i <= Math.min(5, P().stage ?? 1);
  const drawSteps = () => steps.replaceChildren(...STAGES.map((t, k) => {
    const i = k + 1, ok = unlocked(i), done = (P().stage ?? 1) > i || (i === 5 && !!P().report);
    return h("li", {}, h("button", { type: "button", class: "stage" + (i === cur ? " on" : "") + (done ? " done" : "") + (ok ? "" : " locked"), "aria-disabled": ok ? null : "true", "aria-current": i === cur ? "step" : null,
      title: ok ? t : `Avval «${STAGES[(P().stage ?? 1) - 1]}» bosqichini tugating`,
      onclick: () => {
        if (ok) { cur = i; drawSteps(); draw(); return; }
        const st = P().stage ?? 1;
        if (i === 2 && st === 1) return buildLesson();          // Video dars — shu yerning o'zidan tayyorlash
        toast(`Bu bosqich hali yopiq: avval «${STAGES[st - 1]}» bosqichini tugating.`);
        cur = st; drawSteps(); draw();
      } }, h("span", { class: "stage-n" }, done ? "✓" : String(i)), h("span", {}, t), ok ? null : h("span", { class: "lock-mini" }, " 🔒")));
  }));
  const advance = async (to) => {
    if ((P().stage ?? 1) < to) { row.progress = { ...P(), stage: to }; await sb.from("study_lessons").update({ progress: row.progress }).eq("id", id); }
    cur = to; drawSteps(); draw(); window.scrollTo({ top: 0, behavior: "smooth" });
  };

  // Video dars + kurator + testni tayyorlash (stage chip, tepadagi va pastdagi tugma — hammasi shu funksiya)
  let building = null;
  const buildLesson = async () => {
    if (D().video) return advance(2);
    if (building) { building.el.scrollIntoView({ behavior: "smooth", block: "center" }); return; }
    cur = 1;
    building = progressCard("Video dars, kurator savollari va test tayyorlanmoqda (30–90 soniya)",
      ["Maqola tahlil qilinmoqda", "Video dars ssenariysi yozilmoqda", "Diktor matni va sahnalar tuzilmoqda", "AI kurator savollari tayyorlanmoqda", "Test tuzilmoqda (javoblar yashirin)", "Faktlar maqola bilan tekshirilmoqda"], { every: 10000 });
    drawSteps(); draw();
    building.el.scrollIntoView({ behavior: "smooth", block: "center" });
    document.querySelectorAll(".study-build-btn").forEach((b) => (b.disabled = true));
    try { const r = await api("study-build", { id }); row.data = r.data; building.stop(); building = null; toast("Video dars tayyor!"); advance(2); }
    catch (err) { building.stop(); building = null; const box = h("div", {}); body.prepend(box); fail(err, box); document.querySelectorAll(".study-build-btn").forEach((b) => (b.disabled = false)); }
  };

  // 1 — Manba va maqola
  const stage1 = () => {
    const A = D().article, S = D().sources ?? [];
    const res = D().research ?? {};
    const more = h("div", {});
    const cites = (arr) => (arr?.length ? " " + arr.map((n) => `[${n}]`).join("") : " (Manbada aniq tasdiqlanmadi)");
    return h("div", { class: "col" },
      h("article", { class: "study-article" },
        h("h2", {}, A.title || D().topic), A.intro ? h("div", { class: "lead", html: citeHtml(A.intro, S) }) : null,
        ...A.sections.map((sec, i) => h("section", {}, h("h3", {}, sec.heading,
          h("button", { class: "icon-btn sm sec-redo", type: "button", title: "Tushunmadim — soddaroq", "aria-label": `${sec.heading} bo‘limini soddaroq tushuntirish`, onclick: async (e) => {
            const b = e.currentTarget; b.disabled = true;
            const box = h("div", { class: "study-alt" }, "Boshqacha tushuntirilmoqda…"); b.closest("section").append(box);
            try { const r = await api("study-explain", { lesson_id: id, section: i }); box.replaceChildren(h("b", {}, "Soddaroq qilib: "), md(r.text ?? "")); }
            catch (err) { box.textContent = err.message; } finally { b.disabled = false; }
          } }, icon("refresh"))), h("div", { class: "md", html: citeHtml(sec.body, S) }))),
        A.formulas?.length ? h("section", {}, h("h3", {}, "Qoida va formulalar"), ...A.formulas.map((x) => h("div", { class: "vz vz-formula" }, h("div", { class: "vz-f" }, x.formula), h("div", { html: citeHtml(String(x.meaning ?? "") + cites(x.cite), S) })))) : null,
        A.key_terms?.length ? h("section", {}, h("h3", {}, "Asosiy tushunchalar"), h("dl", { class: "terms" }, ...A.key_terms.flatMap((t) => [h("dt", {}, t.term), h("dd", { html: citeHtml(String(t.def ?? "") + cites(t.cite), S) })]))) : null,
        A.examples?.length ? h("section", {}, h("h3", {}, "Hayotiy misollar"), h("ul", {}, A.examples.map((x) => h("li", { html: citeHtml(x, S) })))) : null,
        h("section", { class: "sources" }, h("h3", {}, `Manbalar (${S.length})`),
          S.length ? h("ol", {}, S.map((s) => h("li", {}, h("a", { href: s.url, target: "_blank", rel: "noopener" }, s.title), s.org || s.date ? h("small", { class: "muted" }, ` — ${[s.org, s.date].filter(Boolean).join(", ")}`) : null)))
            : h("p", { class: "unverified-box" }, "Bu mavzu bo‘yicha ishonchli manba topilmadi. Maqoladagi muhim fikrlar “Manbada aniq tasdiqlanmadi” deb belgilangan — darslik bilan tekshiring."),
          h("small", { class: "muted" }, `${res.checked ?? 0} ta sahifa o‘qildi, ${S.length} tasi mavzuga mos va ishonchli deb topildi.`))),
      more,
      h("div", { class: "row" }, h("span", { class: "spacer" }), h("button", { class: "btn primary lg study-build-btn", type: "button", disabled: !!building, onclick: buildLesson },
        D().video ? "Video darsga o‘tish" : "O‘qidim — video darsni tayyorlash", icon("right"))));
  };

  // 2 — Video dars (Remotion Player)
  const stage2 = () => {
    const V = D().video;
    const holder = h("div", { class: "study-player" }, h("div", { class: "player-loading" }, "Video dars yuklanmoqda…"));
    const vstat = h("small", { class: "muted", "aria-live": "polite" });
    let audioUrl = null;
    const props = () => ({ title: V.title, aspect: "16:9", captions: true, audio_url: audioUrl, scenes: V.scenes });
    import(PLAYER_URL).then(({ mountStudyPlayer }) => {
      holder.replaceChildren();
      player?.unmount?.();
      player = mountStudyPlayer(holder, props());
    }).catch(() => holder.replaceChildren(h("p", { class: "muted" }, "Video pleyer yuklanmadi. Sahifani yangilang.")));
    const voiceBtn = h("button", { class: "btn", type: "button", onclick: async () => {
      voiceBtn.disabled = true;
      try {
        const nt = await narrationTrack({ scenes: V.scenes, voice: state.settings.voice, onProgress: (p, l) => (vstat.textContent = l) });
        if (!nt.blob) throw new Error("Diktor ovozi tayyorlanmadi — subtitrlar bilan ko‘rishingiz mumkin.");
        audioUrl = URL.createObjectURL(nt.blob);
        player?.update(props());
        vstat.textContent = nt.missed ? `${nt.missed} ta sahnada ovoz chiqmadi.` : "Diktor ovozi qo‘shildi — videoni boshidan qo‘ying.";
      } catch (e) { vstat.textContent = e.message; } finally { voiceBtn.disabled = false; }
    } }, icon("speaker"), "Diktor ovozi");
    const targets = V.scenes.map((s, i) => [s, i]).filter(([s]) => s.type === "intro" || s.type === "example").slice(0, 3);
    const brollBtn = h("button", { class: "btn", type: "button", title: "Wan va boshqa AI video modellari bilan sahnaga jonli lavha qo‘shadi (har biri 5 s video limitidan)", onclick: async () => {
      brollBtn.disabled = true;
      for (const [s, i] of targets) {
        if (s.media_type === "video") continue;
        vstat.textContent = `AI video lavha: “${s.title}” (Wan, ~1 daqiqa)…`;
        try {
          let r = await api("study-broll", { id, scene: i, idem: crypto.randomUUID() });
          for (let k = 0; r.pending && k < 90; k++) { await new Promise((ok) => setTimeout(ok, 8000)); vstat.textContent = `GPU serverda tayyorlanmoqda… (${k + 1})`; r = await api("study-broll", { id, scene: i }); }
          if (r.media) { s.media = r.media; s.media_type = r.media_type; player?.update(props()); if (r.note) toast(r.note); }
        } catch (e) { if (LIMIT_CODES.includes(e.code)) { needCredits(e); break; } vstat.textContent = e.message; }
      }
      if (!vstat.textContent.includes("yaratilmadi")) vstat.textContent = "AI lavhalar qo‘shildi.";
      brollBtn.disabled = false;
    } }, icon("video"), `AI video lavha (${targets.length})`);
    const mp4Btn = h("button", { class: "btn ghost", type: "button", onclick: async () => {
      mp4Btn.disabled = true; vstat.textContent = "Server render boshlanmoqda…";
      try {
        const st = await api("render-start", { engine: "remotion", spec: { composition: "Study", title: V.title, aspect: "16:9", fps: 30, captions: true, scenes: V.scenes } });
        for (;;) {
          await new Promise((ok) => setTimeout(ok, 4000));
          const r = await api("render-status", { job_id: st.job_id });
          if (r.status === "done") { vstat.replaceChildren(h("a", { href: r.url, target: "_blank", rel: "noopener", download: "afeks-dars.mp4" }, "MP4 tayyor — yuklab olish")); break; }
          if (r.status === "error") throw new Error(r.error);
          vstat.textContent = `Remotion render: ${Math.round((r.progress ?? 0) * 100)}%`;
        }
      } catch (e) { vstat.textContent = e.code === "no_server" ? "MP4 eksport uchun render serveri hozir ulanmagan. Video darsni shu yerda ko‘rishingiz mumkin." : e.message; }
      finally { mp4Btn.disabled = false; }
    } }, icon("download"), "MP4");
    return h("div", { class: "col" },
      holder,
      h("div", { class: "row", style: { flexWrap: "wrap" } }, voiceBtn, targets.length ? brollBtn : null, mp4Btn, vstat),
      h("details", { class: "study-script" }, h("summary", {}, `Ssenariy va vizual g‘oyalar (${V.scenes.length} sahna, ${Math.round(V.scenes.reduce((a, s) => a + s.duration, 0))} s)`),
        h("ol", {}, V.scenes.map((s) => h("li", {}, h("b", {}, `${s.title} `), h("small", { class: "muted" }, `· ${s.type} · ${s.duration} s`), s.narration ? h("div", {}, `Diktor: ${s.narration}`) : null, s.items?.length ? h("div", { class: "muted" }, `Ekranda: ${s.items.join(" → ")}`) : null, s.formula ? h("div", { class: "muted" }, `Formula: ${s.formula}`) : null)))),
      h("div", { class: "row" }, h("button", { class: "btn ghost", type: "button", onclick: () => { cur = 1; drawSteps(); draw(); } }, "Maqolaga qaytish"), h("span", { class: "spacer" }),
        h("button", { class: "btn primary", type: "button", onclick: () => advance(3) }, "Ko‘rdim — kurator bilan suhbat")));
  };

  // 3 — AI kurator
  const stage3 = () => {
    const C = D().curator, prev = P().curator;
    const ta = (v, ph, rows = 4) => { const t = h("textarea", { class: "textarea", rows: String(rows), placeholder: ph }); t.value = v ?? ""; return t; };
    const a1 = ta(prev?.answers?.[0], "Javobingiz…"), a2 = ta(prev?.answers?.[1], "Javobingiz…"), ex = ta(prev?.own, "Mavzuni o‘z so‘zlaringiz bilan tushuntiring…", 6);
    const out = h("div", { class: "col", "aria-live": "polite" });
    const sc = (v) => h("span", { class: "score " + (v >= 80 ? "ok" : v >= 50 ? "mid" : "bad") }, `${v}/100`);
    const show = (c) => out.replaceChildren(
      ...c.items.map((it, i) => h("div", { class: "cur-res" }, h("div", { class: "row" }, h("b", {}, `${i + 1}-savol`), h("span", { class: "spacer" }), sc(it.score)),
        it.mistakes?.length ? h("ul", { class: "mist" }, it.mistakes.map((m) => h("li", {}, m))) : null, h("div", {}, h("b", {}, "To‘g‘ri javob: "), it.correct ?? ""))),
      h("div", { class: "cur-res" }, h("div", { class: "row" }, h("b", {}, "O‘z so‘zingiz bilan tushuntirish"), h("span", { class: "spacer" }), sc(c.explain.score)),
        c.explain.mistakes?.length ? h("ul", { class: "mist" }, c.explain.mistakes.map((m) => h("li", {}, m))) : null,
        c.explain.missing?.length ? h("div", { class: "muted" }, h("b", {}, "Yetishmadi: "), c.explain.missing.join("; ")) : null),
      c.reexplain ? h("div", { class: "study-alt" }, h("b", {}, "Kurator qayta izohi"), md(c.reexplain)) : null,
      h("div", { class: "row" }, h("span", { class: "spacer" }), h("button", { class: "btn primary", type: "button", onclick: () => advance(4) }, "Testga o‘tish")));
    if (prev) show(prev);
    const send = h("button", { class: "btn primary", type: "button", onclick: async () => {
      send.disabled = true; out.replaceChildren(h("p", { class: "muted" }, "Kurator javoblaringizni tekshirmoqda…"));
      try { const r = await api("study-curator", { id, answers: [a1.value, a2.value], explain: ex.value }); row.progress = { ...P(), curator: r.curator, stage: Math.max(4, P().stage ?? 1) }; drawSteps(); show(r.curator); }
      catch (e) { fail(e, out); } finally { send.disabled = false; }
    } }, prev ? "Qayta tekshirtirish" : "Kuratorga yuborish");
    return h("div", { class: "col" },
      h("p", { class: "muted" }, "Passiv o‘qish yo‘q: avval o‘zingiz javob bering. Kurator xatolaringizni ko‘rsatib, qayta tushuntiradi."),
      h("label", { class: "field" }, h("b", {}, `1. ${C.questions[0]}`), a1),
      h("label", { class: "field" }, h("b", {}, `2. ${C.questions[1]}`), a2),
      h("label", { class: "field" }, h("b", {}, `3. ${C.explain_task}`), ex),
      h("div", { class: "row" }, send), out);
  };

  // 4 — Test (javoblar serverda yashirin)
  const stage4 = () => {
    const T = D().test, prev = P().test;
    const picks = T.map((_, i) => prev?.items?.[i]?.picked ?? null);
    let graded = prev ?? null;
    const box = h("div", { class: "col" });
    const draw4 = () => box.replaceChildren(
      ...T.map((q, i) => {
        const g = graded?.items?.[i];
        return h("div", { class: "study-check" }, h("small", { class: "muted" }, `${i + 1}-savol · ${TYPE_NAME[q.type] ?? q.type}`), h("p", { class: "qz-q" }, q.q),
          h("div", { class: "qz-opts", role: "radiogroup", "aria-label": `${i + 1}-savol variantlari` }, q.options.map((o, k) => h("button", { type: "button", role: "radio", "aria-checked": String(picks[i] === k), disabled: !!graded,
            class: "qz-opt" + (picks[i] === k ? " pick" : "") + (g ? (k === g.answer ? " ok" : k === g.picked ? " bad" : "") : ""),
            onclick: () => { picks[i] = k; draw4(); } }, h("span", { class: "qz-l" }, "ABCDE"[k]), o))),
          g ? h("div", { class: "qz-why" }, h("b", {}, g.correct ? "To‘g‘ri. " : "Noto‘g‘ri. "), g.why) : null);
      }),
      graded ? h("div", { class: "quiz-score" }, h("b", {}, `Test natijasi: ${graded.pct}%`), graded.attempts?.length > 1 ? h("span", { class: "muted" }, ` · urinishlar: ${graded.attempts.join("% → ")}%`) : null) : null,
      h("div", { class: "row" },
        graded ? h("button", { class: "btn ghost", type: "button", onclick: () => { graded = null; picks.fill(null); draw4(); } }, "Qayta yechish") : null,
        h("span", { class: "spacer" }),
        graded ? h("button", { class: "btn primary", type: "button", onclick: () => advance(5) }, "Natijalar va tahlil")
          : h("button", { class: "btn primary", type: "button", onclick: async (e) => {
            if (picks.some((x) => x === null)) return toast("Hamma savolga javob bering.");
            const b = e.currentTarget; b.disabled = true;
            try { const r = await api("study-grade", { id, answers: picks }); graded = r.test; row.progress = { ...P(), test: r.test, stage: Math.max(5, P().stage ?? 1), report: null }; drawSteps(); draw4(); }
            catch (err) { fail(err); b.disabled = false; }
          } }, "Javoblarni yuborish")));
    draw4();
    return h("div", { class: "col" }, h("p", { class: "muted" }, "To‘g‘ri javoblar va izohlar siz javob yuborganingizdan keyingina ochiladi."), box);
  };

  // 5 — Natijalar grafigi va tahlil
  const stage5 = () => {
    const out = h("div", { class: "col" });
    const render = (R) => {
      const all = [...R.rows, ["UMUMIY", R.mastery]];
      const bars = h("div", { class: "res-bars", role: "img", "aria-label": all.map(([l, v]) => `${l} ${v}%`).join(", ") + `; maqsad ${R.goal}%` },
        ...all.map(([l, v]) => h("div", { class: "res-row" + (l === "UMUMIY" ? " total" : "") }, h("span", { class: "res-l" }, l),
          h("span", { class: "res-track" }, h("i", { style: { width: v + "%" }, class: v >= R.goal ? "ok" : v >= 50 ? "mid" : "bad" }), h("b", { class: "res-goal", style: { left: R.goal + "%" }, title: `Maqsad ${R.goal}%` })), h("span", { class: "res-v" }, v + "%"))));
      out.replaceChildren(
        h("div", { class: "res-head" + (R.reached ? " ok" : "") }, h("div", { class: "res-big" }, `${R.mastery}%`), h("div", {}, h("b", {}, R.reached ? `Maqsadga (${R.goal}%) erishildi` : `Maqsad: ${R.goal}% — yana ${R.goal - R.mastery}% kerak`), h("p", { class: "muted", style: { margin: "4px 0 0" } }, R.verdict))),
        h("small", { class: "muted" }, "O‘zlashtirish = kurator suhbati × 40% + test × 60%"),
        bars,
        h("details", { open: true }, h("summary", {}, "Matnli (ASCII) grafik"), h("pre", { class: "ascii" }, R.ascii)),
        h("div", { class: "res-cols" },
          h("div", { class: "res-col" }, h("h3", {}, "Kuchli tomonlar"), h("ul", {}, (R.strengths ?? []).map((x) => h("li", {}, x)))),
          h("div", { class: "res-col" }, h("h3", {}, "Zaif tomonlar"), h("ul", {}, (R.weaknesses ?? []).map((x) => h("li", {}, x))))),
        h("div", { class: "study-alt" }, h("h3", { style: { marginTop: 0 } }, "Keyingi qadam"), h("ol", {}, (R.next_steps ?? []).map((x) => h("li", {}, x)))),
        h("div", { class: "row no-print", style: { flexWrap: "wrap" } }, h("button", { class: "btn", type: "button", onclick: () => { cur = 4; drawSteps(); draw(); } }, "Testni qayta yechish"),
          h("button", { class: "btn", type: "button", onclick: () => { cur = 3; drawSteps(); draw(); } }, "Kurator bilan qayta"),
          h("span", { class: "spacer" }), h("button", { class: "btn ghost", type: "button", onclick: () => window.print() }, icon("download"), "Chop etish / PDF")));
    };
    if (P().report) render(P().report);
    else {
      out.append(h("p", { class: "muted" }, "Natijalar tahlil qilinmoqda…"));
      api("study-report", { id }).then((r) => { row.progress = { ...P(), report: r.report, done: true }; render(r.report); drawSteps(); }).catch((e) => fail(e, out));
    }
    return out;
  };

  const draw = () => {
    if (cur !== 2) { player?.unmount?.(); player = null; }
    const next = cur === 1 && !D().video && !building
      ? h("div", { class: "study-next" }, h("span", { class: "grow" }, h("b", {}, "Keyingi qadam: "), "maqolani o‘qing va video darsni tayyorlang — kurator va test ham birga tuziladi."),
          h("button", { class: "btn primary study-build-btn", type: "button", onclick: buildLesson }, icon("play"), "Video darsni tayyorlash"))
      : null;
    body.replaceChildren(...[building?.el, next, h("h2", { class: "stage-title" }, `${cur}. ${["Manba va maqola", "Video dars", "AI kurator bilan suhbat", "Test yechish", "Natijalar grafigi va tahlil"][cur - 1]}`),
      cur === 1 ? stage1() : cur === 2 ? stage2() : cur === 3 ? stage3() : cur === 4 ? stage4() : stage5()].filter(Boolean));
  };
  const D0 = D();
  view.append(h("div", { class: "wrap study-lesson" },
    h("div", { class: "row", style: { flexWrap: "wrap" } }, h("a", { class: "btn ghost sm", href: "#/study" }, "← Darslar"), h("span", { class: "spacer" }),
      h("small", { class: "muted" }, [STYLES.find(([v]) => v === D0.style)?.[1], LEVELS.find(([v]) => v === D0.level)?.[1], `${D0.minutes} daq`, D0.goal].filter(Boolean).join(" · "))),
    h("h1", { class: "study-h1" }, D0.article?.title || D0.topic),
    steps, body));
  drawSteps(); draw();
}

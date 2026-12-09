// Study — mavzuni bosqichma-bosqich, vizual sxemalar, tekshiruv savollari, flashcard va test bilan o'rgatadi.
import { h, icon, state, sb, toast, api, md, go, ago, myUsage, usageOf } from "./core.js";
import { shell, needCredits } from "./shell.js";

const LEVELS = [["1-4", "1–4 sinf"], ["5-9", "5–9 sinf"], ["10-11", "10–11 sinf"], ["talaba", "Talaba"], ["kattalar", "Kattalar"]];
const LIMIT_CODES = ["limit_h6", "limit_d7", "plan"];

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

// ---------------------------------------------------------------- Boshlash sahifasi
export async function studyView(id) {
  if (id) return lessonView(id);
  const view = shell("study", "Study");
  const f = { topic: "", level: state.settings.studyLevel ?? "5-9", notes: "" };
  const lim = h("small", { class: "muted" });
  limitText().then((t) => (lim.textContent = t));
  const topic = h("input", { class: "input lg", placeholder: "Masalan: Suvning tabiatda aylanishi, Pifagor teoremasi, Amir Temur davri…", maxlength: "300", oninput: (e) => (f.topic = e.target.value),
    onkeydown: (e) => { if (e.key === "Enter") start.click(); } });
  const notes = h("textarea", { class: "textarea", rows: "4", placeholder: "Ixtiyoriy: o‘qituvchi bergan reja, konspekt yoki savollar — dars shularga tayanadi.", oninput: (e) => (f.notes = e.target.value) });
  const stat = h("div", { class: "muted", "aria-live": "polite" });
  const start = h("button", { class: "btn primary lg", type: "button", onclick: async () => {
    if (f.topic.trim().length < 3) { topic.focus(); return toast("Mavzuni yozing."); }
    start.disabled = true;
    const steps = ["Mavzu bo‘yicha manbalar ko‘rilmoqda…", "Dars rejasi tuzilmoqda…", "Sxemalar va savollar tayyorlanmoqda…", "Flashcard va test yozilmoqda…"];
    let k = 0; stat.textContent = steps[0];
    const tick = setInterval(() => (stat.textContent = steps[Math.min(++k, steps.length - 1)]), 6000);
    try {
      const r = await api("study", { topic: f.topic.trim(), level: f.level, notes: f.notes, idem: crypto.randomUUID() });
      go(`/study/${r.id}`);
    } catch (e) {
      if (LIMIT_CODES.includes(e.code)) needCredits(e); else stat.textContent = e.message;
    } finally { clearInterval(tick); start.disabled = false; }
  } }, icon("bolt"), "Darsni boshlash");

  const list = h("div", { class: "study-list" });
  view.append(h("div", { class: "wrap" },
    h("div", { class: "study-hero" },
      h("h1", {}, "Nimani o‘rganamiz?"),
      h("p", { class: "muted" }, "Mavzuni yozing — AFEKS uni qadamma-qadam, sxemalar bilan tushuntiradi, har qadamdan keyin savol beradi, oxirida flashcard va test tuzadi."),
      topic,
      h("div", { class: "row", style: { flexWrap: "wrap", gap: "10px" } }, h("b", { style: { fontSize: "14px" } }, "Daraja:"), seg(LEVELS, f.level, (v) => (f.level = v), "Daraja")),
      h("details", { class: "study-notes" }, h("summary", {}, "O‘z konspektim yoki TZ qo‘shish"), notes),
      h("div", { class: "row", style: { flexWrap: "wrap" } }, start, lim),
      stat),
    h("h2", { class: "sec-title" }, "Darslarim"), list));
  topic.focus();

  const { data } = await sb.from("study_lessons").select("id,topic,level,created_at,progress").order("created_at", { ascending: false }).limit(40);
  if (!data?.length) list.append(h("p", { class: "muted" }, "Hali dars yo‘q. Birinchi mavzuni yozing."));
  for (const l of data ?? []) {
    const p = l.progress ?? {};
    list.append(h("div", { class: "study-item" },
      h("a", { href: `#/study/${l.id}`, class: "grow" }, h("b", {}, l.topic), h("small", { class: "muted" }, `${LEVELS.find(([v]) => v === l.level)?.[1] ?? ""} · ${ago(l.created_at)}${p.quizBest != null ? ` · test: ${p.quizBest}%` : ""}${p.done ? " · tugatilgan" : ""}`)),
      h("button", { class: "icon-btn sm", type: "button", "aria-label": "Darsni o‘chirish", title: "O‘chirish", onclick: async (e) => {
        if (!confirm(`“${l.topic}” darsi o‘chirilsinmi?`)) return;
        await sb.from("study_lessons").delete().eq("id", l.id);
        e.target.closest(".study-item").remove();
      } }, icon("trash"))));
  }
}

// ---------------------------------------------------------------- Vizual sxemalar
function visual(v) {
  if (!v || !v.type) return null;
  const items = (v.items ?? []).slice(0, 7).map(String);
  const t = v.title ? h("div", { class: "vz-title" }, v.title) : null;
  if (v.type === "formula" && v.formula) return h("figure", { class: "vz vz-formula" }, t, h("div", { class: "vz-f" }, v.formula), items.length ? h("ul", {}, items.map((x) => h("li", {}, x))) : null);
  if (v.type === "compare") {
    const pairs = (v.pairs ?? []).slice(0, 6);
    return h("figure", { class: "vz vz-compare" }, t, h("table", {}, h("thead", {}, h("tr", {}, h("th", {}, v.left ?? "A"), h("th", {}, v.right ?? "B"))),
      h("tbody", {}, (pairs.length ? pairs : items.map((x) => [x, ""])).map(([a, b]) => h("tr", {}, h("td", {}, String(a ?? "")), h("td", {}, String(b ?? "")))))));
  }
  if (v.type === "cycle") {
    const n = items.length, R = 120, C = 160;
    const pts = items.map((_, i) => [C + R * Math.cos((i / n) * 2 * Math.PI - Math.PI / 2), C + R * Math.sin((i / n) * 2 * Math.PI - Math.PI / 2)]);
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 320 320"); svg.setAttribute("class", "vz-cycle-svg"); svg.setAttribute("aria-hidden", "true");
    const circ = document.createElementNS(ns, "circle");
    Object.entries({ cx: C, cy: C, r: R, fill: "none", stroke: "currentColor", "stroke-width": 2, "stroke-dasharray": "6 8", opacity: 0.35 }).forEach(([k, val]) => circ.setAttribute(k, val));
    svg.append(circ);
    return h("figure", { class: "vz vz-cycle" }, t, h("div", { class: "vz-cycle-box" }, svg,
      ...items.map((x, i) => h("div", { class: "vz-node", style: { left: (pts[i][0] / 320) * 100 + "%", top: (pts[i][1] / 320) * 100 + "%", animationDelay: i * 0.15 + "s" } }, h("span", {}, String(i + 1)), x))),
      h("figcaption", { class: "sr-only" }, items.join(" → ") + " → qaytadan"));
  }
  if (v.type === "timeline") return h("figure", { class: "vz vz-timeline" }, t, h("ol", {}, items.map((x, i) => h("li", { style: { animationDelay: i * 0.12 + "s" } }, x))));
  if (v.type === "list") return h("figure", { class: "vz vz-list" }, t, h("ul", {}, items.map((x, i) => h("li", { style: { animationDelay: i * 0.1 + "s" } }, x))));
  return h("figure", { class: "vz vz-flow" }, t, h("div", { class: "vz-flow-row" }, items.flatMap((x, i) => [i ? h("span", { class: "vz-arrow", "aria-hidden": "true" }, "→") : null, h("div", { class: "vz-box", style: { animationDelay: i * 0.12 + "s" } }, x)])));
}

function question(q, onAnswer, prev) {
  const box = h("div", { class: "qz" });
  const why = h("div", { class: "qz-why", "aria-live": "polite" });
  let done = prev != null;
  const opts = q.options.map((o, i) => h("button", { type: "button", class: "qz-opt", onclick: () => {
    if (done) return;
    done = true;
    mark(i);
    onAnswer?.(i, i === q.answer);
  } }, h("span", { class: "qz-l" }, "ABCDE"[i]), o));
  const mark = (pick) => {
    opts.forEach((b, i) => { b.disabled = true; b.classList.toggle("ok", i === q.answer); b.classList.toggle("bad", i === pick && pick !== q.answer); });
    why.replaceChildren(h("b", {}, pick === q.answer ? "To‘g‘ri. " : "Noto‘g‘ri. "), q.why ?? "");
  };
  box.append(h("p", { class: "qz-q" }, q.q), h("div", { class: "qz-opts" }, opts), why);
  if (prev != null) mark(prev);
  return box;
}

// ---------------------------------------------------------------- Dars ko'rinishi
async function lessonView(id) {
  const view = shell("study", "Study");
  const { data: row, error } = await sb.from("study_lessons").select("*").eq("id", id).single();
  if (error || !row) { view.append(h("div", { class: "wrap" }, h("p", {}, "Dars topilmadi."), h("a", { class: "btn", href: "#/study" }, "Orqaga"))); return; }
  const L = row.data;
  const P = row.progress ?? {};
  P.answers ??= {};
  let step = Math.min(P.step ?? 0, L.steps.length - 1);
  let tab = "lesson";
  const save = () => sb.from("study_lessons").update({ progress: P, updated_at: new Date().toISOString() }).eq("id", id).then(() => {});

  const body = h("div", { class: "study-body" });
  const tabs = h("div", { class: "seg study-tabs", role: "tablist" });
  const drawTabs = () => tabs.replaceChildren(...[["lesson", "Dars"], ["cards", `Flashcard (${L.flashcards?.length ?? 0})`], ["quiz", `Test (${L.quiz?.length ?? 0})`], ["notes", "Konspekt"]]
    .map(([v, l]) => h("button", { type: "button", role: "tab", "aria-selected": String(tab === v), class: tab === v ? "on" : "", onclick: () => { tab = v; drawTabs(); draw(); } }, l)));

  const drawLesson = () => {
    const st = L.steps[step];
    const bar = h("div", { class: "study-steps" }, L.steps.map((s, i) => h("button", { type: "button", class: "st-dot" + (i === step ? " on" : "") + (P.answers[i] != null ? " done" : ""), "aria-label": `${i + 1}-qadam: ${s.title}`,
      onclick: () => { step = i; P.step = i; save(); draw(); } }, String(i + 1))));
    const more = h("div", { class: "study-more" });
    const ask = h("input", { class: "input sm", placeholder: "Aniq nimani tushunmadingiz? (ixtiyoriy)" });
    const again = h("button", { class: "btn", type: "button", onclick: async () => {
      again.disabled = true; more.replaceChildren(h("p", { class: "muted" }, "Boshqacha tushuntirilmoqda…"));
      try { const r = await api("study-explain", { lesson_id: id, step, question: ask.value }); more.replaceChildren(h("div", { class: "md study-alt" }, h("b", {}, "Soddaroq qilib: "), h("div", { html: md(r.text) }))); }
      catch (e) { more.replaceChildren(h("p", { class: "muted" }, e.message)); }
      finally { again.disabled = false; }
    } }, icon("refresh"), "Tushunmadim");
    const next = h("button", { class: "btn primary", type: "button", disabled: st.check && P.answers[step] == null, onclick: () => {
      if (step < L.steps.length - 1) { step++; P.step = step; save(); draw(); window.scrollTo({ top: 0, behavior: "smooth" }); }
      else { P.done = true; save(); tab = "cards"; drawTabs(); draw(); toast("Dars tugadi. Endi flashcard va test bilan mustahkamlang."); }
    } }, step < L.steps.length - 1 ? "Keyingi qadam" : "Darsni tugatish");
    return h("div", { class: "col" }, bar,
      h("article", { class: "study-card-main" },
        h("small", { class: "muted" }, `${step + 1} / ${L.steps.length}-qadam`),
        h("h2", {}, st.title),
        h("div", { class: "md", html: md(st.explain ?? "") }),
        visual(st.visual),
        st.example ? h("div", { class: "study-ex" }, h("b", {}, "Misol: "), st.example) : null,
        h("div", { class: "row", style: { flexWrap: "wrap" } }, again, ask), more,
        st.check ? h("div", { class: "study-check" }, h("b", {}, "O‘zingizni tekshiring"), question(st.check, (i, ok) => { P.answers[step] = i; P.correct = (P.correct ?? 0) + (ok ? 1 : 0); save(); next.disabled = false; }, P.answers[step])) : null,
        h("div", { class: "row" }, step > 0 ? h("button", { class: "btn ghost", type: "button", onclick: () => { step--; P.step = step; save(); draw(); } }, "Oldingi") : null, h("span", { class: "spacer" }), next)));
  };

  const drawCards = () => {
    const cards = L.flashcards ?? [];
    if (!cards.length) return h("p", { class: "muted" }, "Bu darsda flashcard yo‘q.");
    let i = 0, flipped = false;
    P.known ??= [];
    const card = h("button", { type: "button", class: "fc", "aria-live": "polite" });
    const cnt = h("small", { class: "muted" });
    const show = () => {
      const c = cards[i];
      card.classList.toggle("flip", flipped);
      card.replaceChildren(h("span", { class: "fc-side" }, flipped ? "Javob" : "Savol"), h("b", {}, flipped ? c.back : c.front), h("small", { class: "muted" }, flipped ? "" : "Javobni ko‘rish uchun bosing yoki Space"));
      cnt.textContent = `${i + 1} / ${cards.length} · bilaman: ${P.known.length}`;
    };
    card.onclick = () => { flipped = !flipped; show(); };
    const mv = (d) => { i = (i + d + cards.length) % cards.length; flipped = false; show(); };
    const wrap = h("div", { class: "col fc-wrap", tabindex: "0", onkeydown: (e) => { if (e.key === " ") { e.preventDefault(); card.click(); } if (e.key === "ArrowRight") mv(1); if (e.key === "ArrowLeft") mv(-1); } },
      card,
      h("div", { class: "row", style: { justifyContent: "center", flexWrap: "wrap" } },
        h("button", { class: "btn ghost", type: "button", onclick: () => mv(-1) }, "←"),
        h("button", { class: "btn", type: "button", onclick: () => mv(1) }, "Takrorlayman"),
        h("button", { class: "btn primary", type: "button", onclick: () => { if (!P.known.includes(i)) P.known.push(i); save(); mv(1); } }, "Bilaman"),
        h("button", { class: "btn ghost", type: "button", onclick: () => mv(1) }, "→")),
      cnt);
    show();
    return wrap;
  };

  const drawQuiz = () => {
    const qs = L.quiz ?? [];
    if (!qs.length) return h("p", { class: "muted" }, "Bu darsda test yo‘q.");
    const picks = {};
    const score = h("div", { class: "quiz-score", "aria-live": "polite" });
    const upd = () => {
      const n = Object.keys(picks).length;
      if (n < qs.length) { score.textContent = `${n} / ${qs.length} ta savolga javob berildi`; return; }
      const ok = qs.filter((q, i) => picks[i] === q.answer).length;
      const pct = Math.round((ok / qs.length) * 100);
      P.quizBest = Math.max(P.quizBest ?? 0, pct); save();
      score.replaceChildren(h("b", {}, `Natija: ${ok} / ${qs.length} (${pct}%)`), h("span", { class: "muted" }, pct >= 80 ? " — a’lo, mavzuni yaxshi tushungansiz." : pct >= 50 ? " — yomon emas; xato savollar izohini o‘qing va qadamlarga qayting." : " — darsni yana bir bor ko‘rib chiqing, keyin testni qaytadan ishlang."),
        h("button", { class: "btn", type: "button", style: { marginLeft: "10px" }, onclick: () => draw() }, "Qaytadan ishlash"));
    };
    upd();
    return h("div", { class: "col" }, ...qs.map((q, i) => h("div", { class: "study-check" }, h("small", { class: "muted" }, `${i + 1}-savol`), question(q, (p) => { picks[i] = p; upd(); }))), score);
  };

  const drawNotes = () => h("div", { class: "col study-notes-out" },
    L.goal ? h("p", {}, h("b", {}, "Maqsad: "), L.goal) : null,
    h("h3", {}, "Qisqa konspekt"), h("ul", {}, (L.summary ?? []).map((x) => h("li", {}, String(x)))),
    h("h3", {}, "Qadamlar"), h("ol", {}, L.steps.map((s) => h("li", {}, h("b", {}, s.title), s.example ? h("div", { class: "muted" }, s.example) : null))),
    L.sources?.length ? h("div", {}, h("h3", {}, "Manbalar"), h("ol", {}, L.sources.map((s) => h("li", {}, h("a", { href: s.url, target: "_blank", rel: "noopener" }, s.title))))) : h("p", { class: "muted" }, "Bu dars umumiy bilimlar asosida tuzilgan — tashqi manba ishlatilmadi. Muhim faktlarni darslikdan tekshiring."),
    h("div", { class: "row no-print" }, h("button", { class: "btn", type: "button", onclick: () => window.print() }, icon("download"), "Chop etish / PDF")));

  const draw = () => body.replaceChildren(tab === "lesson" ? drawLesson() : tab === "cards" ? drawCards() : tab === "quiz" ? drawQuiz() : drawNotes());
  view.append(h("div", { class: "wrap study-lesson" },
    h("div", { class: "row", style: { flexWrap: "wrap" } }, h("a", { class: "btn ghost sm", href: "#/study" }, "← Darslar"), h("span", { class: "spacer" }), h("small", { class: "muted" }, LEVELS.find(([v]) => v === row.level)?.[1] ?? "")),
    h("h1", { class: "study-h1" }, L.title || row.topic),
    L.goal ? h("p", { class: "muted" }, L.goal) : null,
    tabs, body));
  drawTabs(); draw();
}

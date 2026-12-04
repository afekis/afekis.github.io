// Assignmentlar: izlanish → reja → bo'limlab uzun, inson tilida yozish (manbalar bilan)
import { h, icon, state, sb, toast, api, apiStream, md, ago, modal } from "./core.js";
import { shell, needCredits } from "./shell.js";

const KINDS = [["referat", "Referat"], ["mustaqil ish", "Mustaqil ish"], ["kurs ishi", "Kurs ishi"], ["ilmiy maqola", "Ilmiy maqola"], ["esse", "Esse"], ["hisobot", "Hisobot"]];
const LANGS = [["uz", "O‘zbek (lotin)", "o‘zbek (lotin)"], ["uzc", "O‘zbek (kirill)", "o‘zbek (kirill)"], ["ru", "Rus", "rus"], ["en", "Ingliz", "ingliz"]];
const STATUS = { pending: ["Navbatda", ""], researching: ["Izlanmoqda", "acc"], writing: ["Yozilmoqda", "acc"], done: ["Tayyor", "ok"], error: ["Xato", "bad"] };

function askSimple() {
  return new Promise((res) => {
    let picked = false;
    const pick = (v) => { picked = true; m.close(); res(v); };
    const m = modal("Qanday tilda yozaylik?", h("div", { class: "col" },
      h("p", { class: "muted", style: { margin: 0 } }, "Matn o‘qituvchi va tengdoshlaringizga tushunarli bo‘lishi uchun uslubni tanlang."),
      h("button", { class: "choice", type: "button", onclick: () => pick(true) }, h("b", {}, "Oddiy, tushunarli so‘zlar bilan"), h("span", {}, "Qisqa gaplar, kam atama, misollar ko‘p — o‘quvchi va talaba uchun")),
      h("button", { class: "choice", type: "button", onclick: () => pick(false) }, h("b", {}, "Akademik uslubda"), h("span", {}, "Ilmiy atamalar, rasmiy uslub — kurs ishi va maqola uchun"))));
    const obs = new MutationObserver(() => { if (!m.box.isConnected) { obs.disconnect(); if (!picked) res(null); } });
    obs.observe(document.body, { childList: true });
  });
}

export async function assignmentsView(id) {
  const view = shell("assign", "Assignmentlar");
  const wrap = h("div", { class: "wrap" });
  view.append(wrap);
  if (id) return showOne(wrap, id);

  const topic = h("textarea", { class: "gamma-input", rows: "2", placeholder: "Mavzu: masalan, O‘zbekistonda qayta tiklanuvchi energetikaning istiqbollari" });
  topic.value = sessionStorage.getItem("afeks-assign-topic") ?? "";
  sessionStorage.removeItem("afeks-assign-topic");
  const o = { kind: "referat", level: "Bakalavr", pages: 8, lang: "uz" };
  const req = h("textarea", { class: "textarea", rows: "2", placeholder: "Qo‘shimcha talablar (ixtiyoriy): o‘qituvchi so‘ragan bo‘limlar, uslub…" });
  const btn = h("button", { class: "btn primary", type: "submit" }, icon("book"), `Yozish · ${state.appSettings.costs?.research ?? 5} kredit`);
  const work = h("div", {});
  const list = h("div", {});
  const sel = (arr, key, label) => h("select", { class: "pill-sel", "aria-label": label, onchange: (e) => (o[key] = isNaN(+e.target.value) ? e.target.value : +e.target.value) }, arr.map(([v, l]) => h("option", { value: v, selected: v === o[key] }, l)));

  wrap.append(
    h("div", { class: "gamma-hero" }, h("h1", {}, "Assignment yozamiz"),
      h("p", { class: "muted" }, "AFEKS internetdan (Bing, Vikipediya) haqiqiy manbalarni topadi, reja tuzadi va har bir bo‘limni alohida, jonli inson tilida yozadi. Har faktga [raqam] bilan havola qo‘yiladi."),
      h("form", { class: "gamma-box", onsubmit: async (e) => {
        e.preventDefault();
        if (!topic.value.trim()) return topic.focus();
        const simple = await askSimple();
        if (simple === null) return;
        btn.disabled = true;
        try { await run(work, { topic: topic.value.trim(), requirements: req.value.trim(), simple, ...o }); }
        finally { btn.disabled = false; loadList(); }
      } }, topic, req,
        h("div", { class: "row", style: { gap: "8px" } },
          sel(KINDS, "kind", "Turi"),
          sel([["Maktab", "Maktab"], ["Kollej/litsey", "Kollej/litsey"], ["Bakalavr", "Bakalavr"], ["Magistr", "Magistr"]], "level", "Daraja"),
          sel([[4, "~4 bet"], [6, "~6 bet"], [8, "~8 bet"], [12, "~12 bet"], [16, "~16 bet"], [20, "~20 bet"]], "pages", "Hajm"),
          sel(LANGS.map(([v, l]) => [v, l]), "lang", "Til"),
          h("span", { class: "spacer" }), btn))),
    work, h("h2", { class: "sec-title" }, "Mening ishlarim"), list);

  async function loadList() {
    const { data } = await sb.from("assignments").select("id,topic,kind,status,created_at,pages").order("created_at", { ascending: false }).limit(50);
    list.replaceChildren(!data?.length ? h("p", { class: "muted" }, "Hali ish yo‘q.") : h("div", { class: "list" }, data.map((a) => h("a", { class: "list-row", href: "#/assignments/" + a.id },
      icon("book"), h("div", { class: "grow" }, h("b", {}, a.topic), h("small", { class: "muted" }, `${a.kind} · ~${a.pages} bet · ${ago(a.created_at)}`)),
      h("span", { class: "badge " + (STATUS[a.status]?.[1] ?? "") }, STATUS[a.status]?.[0] ?? a.status)))));
  }
  loadList();
  topic.focus();
}

async function run(work, o) {
  const langName = LANGS.find(([v]) => v === o.lang)?.[2] ?? "o‘zbek (lotin)";
  const steps = h("div", { class: "steps-list" });
  const step = (t) => { steps.querySelectorAll(".dot.run").forEach((d) => (d.className = "dot ok")); steps.append(h("div", { class: "st" }, h("span", { class: "dot run" }), t)); };
  const doc = h("article", { class: "doc-paper" });
  work.replaceChildren(h("div", { class: "card", style: { marginTop: "18px" } }, steps), doc);
  const { data: row, error } = await sb.from("assignments").insert({ user_id: state.user.id, topic: o.topic, kind: o.kind, level: o.level, language: o.lang, pages: o.pages, status: "researching" }).select("id").single();
  if (error) { toast(error.message, "bad"); return; }
  const fail = async (msg) => { await sb.from("assignments").update({ status: "error", content: msg }).eq("id", row.id); work.append(h("div", { class: "notice bad" }, msg)); };
  try {
    step("Internetdan manbalar izlanmoqda…");
    const { sources } = await api("research-sources", { topic: o.topic, language: o.lang === "uzc" ? "uz" : o.lang });
    step(`${sources.length} ta manba topildi — reja tuzilmoqda…`);
    const { outline } = await api("assign-outline", { topic: o.topic, kind: o.kind, level: o.level, pages: o.pages, language: langName, requirements: o.requirements, sources });
    const title = outline.title || o.topic;
    const sections = outline.sections ?? [];
    await sb.from("assignments").update({ status: "writing", sources: sources.map((s) => ({ title: s.title, url: s.url })) }).eq("id", row.id);
    doc.append(h("h1", {}, title), h("div", { class: "toc" }, h("b", {}, "Reja"), h("ol", {}, sections.map((s) => h("li", {}, s.heading)))));
    let full = `# ${title}\n\n`;
    for (let i = 0; i < sections.length; i++) {
      step(`Yozilmoqda: ${sections[i].heading} (${i + 1}/${sections.length})`);
      const box = h("section", { class: "doc-sec writing" });
      doc.append(box);
      let text = "";
      let last = 0;
      await apiStream("assign-section", { title, kind: o.kind, language: langName, section: sections[i], sources, previous: full.slice(-2500), simple: o.simple }, (ev) => {
        if (ev.t === "delta") { text += ev.v ?? ev.text ?? ""; if (Date.now() - last > 120) { box.innerHTML = md(text); last = Date.now(); } }
        else if (ev.t === "error") throw new Error(ev.error);
      });
      box.innerHTML = md(text); box.classList.remove("writing");
      full += text.trim() + "\n\n";
      await sb.from("assignments").update({ content: full }).eq("id", row.id);
    }
    full += "## Foydalanilgan manbalar\n\n" + sources.map((s, i) => `${i + 1}. ${s.title}. — ${s.url}`).join("\n") + "\n";
    await sb.from("assignments").update({ status: "done", content: full, model: "AFEKS" }).eq("id", row.id);
    step("Tayyor!");
    steps.querySelectorAll(".dot.run").forEach((d) => (d.className = "dot ok"));
    location.hash = "/assignments/" + row.id;
  } catch (e) { needCredits(e); await fail(e.message); }
}

async function showOne(wrap, id) {
  const { data: a } = await sb.from("assignments").select("*").eq("id", id).single();
  if (!a) { wrap.append(h("p", {}, "Topilmadi. "), h("a", { href: "#/assignments" }, "Orqaga")); return; }
  const content = a.content ?? "";
  const words = content.split(/\s+/).filter(Boolean).length;
  const paper = h("article", { class: "doc-paper" });
  paper.innerHTML = md(content);
  paper.querySelectorAll("p,li").forEach((el) => { el.innerHTML = el.innerHTML.replace(/\[(\d+)\]/g, (m, n) => { const s = a.sources?.[n - 1]; return s ? `<a class="cite" href="${s.url}" target="_blank" rel="noopener" title="${s.title.replace(/"/g, "&quot;")}">[${n}]</a>` : m; }); });
  const fname = (a.topic || "assignment").replace(/[^\w\s-]/g, "").trim().slice(0, 50) || "assignment";
  wrap.append(
    h("div", { class: "deck-bar" }, h("a", { class: "btn ghost", href: "#/assignments" }, icon("left")),
      h("div", { class: "grow" }, h("b", {}, a.topic), h("small", { class: "muted", style: { display: "block" } }, `${a.kind} · ${words} so‘z · ${a.sources?.length ?? 0} manba`)),
      h("button", { class: "btn", type: "button", onclick: () => { navigator.clipboard.writeText(content); toast("Nusxalandi"); } }, icon("copy"), "Nusxa"),
      h("button", { class: "btn", type: "button", onclick: () => {
        const html = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><style>body{font-family:'Times New Roman';font-size:14pt;line-height:1.5}h1{text-align:center;font-size:18pt}h2{font-size:15pt}</style></head><body>${paper.innerHTML}</body></html>`;
        const url = URL.createObjectURL(new Blob(["﻿" + html], { type: "application/msword" }));
        h("a", { href: url, download: fname + ".doc" }).click();
      } }, icon("download"), "Word"),
      h("button", { class: "btn primary", type: "button", onclick: () => {
        const c = paper.cloneNode(true); c.id = "print-area"; c.style.display = "none"; document.body.append(c);
        setTimeout(() => { window.print(); c.remove(); }, 100);
      } }, icon("download"), "PDF")),
    a.status === "error" ? h("div", { class: "notice bad" }, "Ish yakunlanmadi: ", content.slice(0, 300)) : null,
    a.status === "writing" ? h("div", { class: "notice" }, "Bu ish yozilish jarayonida to‘xtab qolgan — tayyor qismi quyida.") : null,
    paper);
}

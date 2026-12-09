// Assignmentlar: TZ yuklash → izlanish → reja (tahrirlanadi) → bo'limlab uzun, jonli matn + rasmlar → manbalar → Word (.docx) / PDF
import { h, icon, state, sb, toast, api, apiStream, md, ago, modal } from "./core.js";
import { shell, needCredits } from "./shell.js";

const KINDS = [["referat", "Referat"], ["mustaqil ish", "Mustaqil ish"], ["kurs ishi", "Kurs ishi"], ["ilmiy maqola", "Ilmiy maqola"], ["esse", "Esse"], ["hisobot", "Hisobot"]];
const LANGS = [["uz", "O‘zbek (lotin)", "o‘zbek (lotin)"], ["uzc", "O‘zbek (kirill)", "o‘zbek (kirill)"], ["ru", "Rus", "rus"], ["en", "Ingliz", "ingliz"]];
const STATUS = { pending: ["Navbatda", ""], researching: ["Izlanmoqda", "acc"], writing: ["Yozilmoqda", "acc"], done: ["Tayyor", "ok"], error: ["Xato", "bad"] };

// ---------------------------------------------------------------- TZ (texnik topshiriq) faylidan matn olish
async function readTz(file) {
  const name = file.name.toLowerCase();
  if (name.endsWith(".txt") || name.endsWith(".md") || file.type.startsWith("text/")) return await file.text();
  if (name.endsWith(".docx")) {
    const mammoth = await import("https://esm.sh/mammoth@1.9.1?bundle");
    const r = await (mammoth.default ?? mammoth).extractRawText({ arrayBuffer: await file.arrayBuffer() });
    return r.value;
  }
  if (name.endsWith(".pdf")) {
    const pdfjs = await import("https://esm.sh/pdfjs-dist@4.10.38/build/pdf.min.mjs");
    pdfjs.GlobalWorkerOptions.workerSrc = "https://esm.sh/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs";
    const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
    let out = "";
    for (let i = 1; i <= Math.min(doc.numPages, 15); i++) out += (await (await doc.getPage(i)).getTextContent()).items.map((x) => x.str).join(" ") + "\n";
    return out;
  }
  throw new Error("Faqat .docx, .pdf yoki .txt fayl");
}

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
  const o = { kind: "referat", level: "Bakalavr", pages: 8, lang: "uz", images: true, tz: "", tzName: "" };
  const req = h("textarea", { class: "textarea", rows: "2", placeholder: "Qo‘shimcha talablar (ixtiyoriy): o‘qituvchi so‘ragan bo‘limlar, uslub…" });
  const tzChip = h("span", {});
  const tzInput = h("input", { type: "file", class: "hidden", accept: ".docx,.pdf,.txt,.md", onchange: async (e) => {
    const f = e.target.files[0]; if (!f) return;
    tzChip.replaceChildren(h("span", { class: "chip" }, h("div", { class: "spinner", style: { width: "14px", height: "14px", borderWidth: "2px" } }), f.name));
    try {
      o.tz = (await readTz(f)).replace(/\s+\n/g, "\n").trim().slice(0, 8000); o.tzName = f.name;
      tzChip.replaceChildren(h("span", { class: "chip on" }, icon("check"), `TZ: ${f.name} (${o.tz.length} belgi)`, h("button", { type: "button", style: { border: 0, background: "none" }, "aria-label": "Olib tashlash", onclick: () => { o.tz = ""; tzChip.replaceChildren(); } }, "×")));
    } catch (er) { tzChip.replaceChildren(); toast("TZ o‘qilmadi: " + er.message, "bad"); }
    tzInput.value = "";
  } });
  const btn = h("button", { class: "btn primary", type: "submit" }, icon("book"), "Boshlash · 1 ish");
  const work = h("div", {});
  const list = h("div", {});
  const sel = (arr, key, label) => h("select", { class: "pill-sel", "aria-label": label, onchange: (e) => (o[key] = isNaN(+e.target.value) ? e.target.value : +e.target.value) }, arr.map(([v, l]) => h("option", { value: v, selected: v === o[key] }, l)));

  wrap.append(
    h("div", { class: "gamma-hero" }, h("h1", {}, "Assignment yozamiz"),
      h("p", { class: "muted" }, "Internetdan haqiqiy manbalar topiladi, reja tuziladi (uni tahrirlashingiz mumkin), keyin har bo‘lim jonli inson tilida, rasmlar bilan yoziladi. Oxirida manbalar ro‘yxati va Word fayl."),
      h("form", { class: "gamma-box", onsubmit: async (e) => {
        e.preventDefault();
        if (!topic.value.trim()) return topic.focus();
        const simple = await askSimple();
        if (simple === null) return;
        btn.disabled = true;
        try { await run(work, { topic: topic.value.trim(), requirements: [req.value.trim(), o.tz ? `TZ fayli (${o.tzName}):\n${o.tz}` : ""].filter(Boolean).join("\n\n"), simple, ...o }); }
        finally { btn.disabled = false; loadList(); }
      } }, topic, req,
        h("div", { class: "row", style: { gap: "8px" } },
          h("button", { class: "pill-sel", type: "button", onclick: () => tzInput.click(), title: "O‘qituvchi bergan texnik topshiriq (.docx, .pdf, .txt)" }, icon("upload"), "TZ yuklash"), tzInput, tzChip,
          sel(KINDS, "kind", "Turi"),
          sel([["Maktab", "Maktab"], ["Kollej/litsey", "Kollej/litsey"], ["Bakalavr", "Bakalavr"], ["Magistr", "Magistr"]], "level", "Daraja"),
          sel([[4, "~4 bet"], [6, "~6 bet"], [8, "~8 bet"], [12, "~12 bet"], [16, "~16 bet"], [20, "~20 bet"]], "pages", "Hajm"),
          sel(LANGS.map(([v, l]) => [v, l]), "lang", "Til"),
          h("label", { class: "tool-toggle on", onclick: (e) => { e.preventDefault(); o.images = !o.images; e.currentTarget.classList.toggle("on", o.images); } }, icon("image"), h("span", {}, "Rasmlar")),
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

/** Rejani ko'rsatib, foydalanuvchi tasdiqlashini kutadi (bo'lim qo'shish/o'chirish/nomini o'zgartirish mumkin). */
function reviewOutline(box, outline) {
  return new Promise((res) => {
    const secs = outline.sections.map((s) => ({ ...s }));
    const listEl = h("ol", { class: "outline-edit" });
    const draw = () => listEl.replaceChildren(...secs.map((s, i) => h("li", {},
      h("input", { class: "input sm", value: s.heading, "aria-label": "Bo‘lim nomi", oninput: (e) => (s.heading = e.target.value) }),
      h("span", { class: "muted", style: { fontSize: "12px", whiteSpace: "nowrap" } }, `~${s.words ?? 300} so‘z`),
      s.image ? h("span", { class: "badge", title: s.image }, icon("image")) : null,
      h("button", { class: "icon-btn sm", type: "button", "aria-label": "Yuqoriga", onclick: () => { if (i) { [secs[i - 1], secs[i]] = [secs[i], secs[i - 1]]; draw(); } } }, "↑"),
      h("button", { class: "icon-btn sm danger", type: "button", "aria-label": "O‘chirish", onclick: () => { secs.splice(i, 1); draw(); } }, icon("trash")))));
    draw();
    box.append(h("div", { class: "card col outline-card" },
      h("div", { class: "row" }, h("b", { class: "grow" }, "Reja tayyor — tekshirib chiqing"), h("small", { class: "muted" }, `${secs.length} bo‘lim`)),
      h("input", { class: "input", value: outline.title, "aria-label": "Sarlavha", oninput: (e) => (outline.title = e.target.value) }),
      listEl,
      h("div", { class: "row" },
        h("button", { class: "btn sm", type: "button", onclick: () => { secs.splice(Math.max(0, secs.length - 1), 0, { heading: "Yangi bo‘lim", points: [], words: 350 }); draw(); } }, icon("plus"), "Bo‘lim qo‘shish"),
        h("span", { class: "spacer" }),
        h("button", { class: "btn primary", type: "button", onclick: (e) => { e.currentTarget.closest(".outline-card").classList.add("locked"); res({ ...outline, sections: secs.filter((s) => s.heading.trim()) }); } }, icon("bolt"), "Yozishni boshlash"))));
  });
}

async function run(work, o) {
  const langName = LANGS.find(([v]) => v === o.lang)?.[2] ?? "o‘zbek (lotin)";
  const steps = h("div", { class: "steps-list" });
  const step = (t) => { steps.querySelectorAll(".dot.run").forEach((d) => (d.className = "dot ok")); steps.append(h("div", { class: "st" }, h("span", { class: "dot run" }), t)); };
  const doc = h("article", { class: "doc-paper hidden" });
  const mid = h("div", {});
  work.replaceChildren(h("div", { class: "card", style: { marginTop: "18px" } }, steps), mid, doc);
  const { data: row, error } = await sb.from("assignments").insert({ user_id: state.user.id, topic: o.topic, kind: o.kind, level: o.level, language: o.lang, pages: o.pages, status: "researching" }).select("id").single();
  if (error) { toast(error.message, "bad"); return; }
  const fail = async (msg) => { await sb.from("assignments").update({ status: "error", content: msg }).eq("id", row.id); work.append(h("div", { class: "notice bad" }, msg)); };
  try {
    step("Internetdan manbalar izlanmoqda va tekshirilmoqda…");
    const rs = await api("research-sources", { topic: o.topic, level: o.level, language: o.lang === "uzc" ? "uz" : o.lang, idem: crypto.randomUUID?.() });
    if (!rs.sources?.length) { steps.querySelectorAll(".dot.run").forEach((d) => (d.className = "dot")); await sb.from("assignments").update({ status: "error", content: rs.error ?? "Manba topilmadi" }).eq("id", row.id); work.append(h("div", { class: "notice bad" }, rs.error ?? "Ishonchli manba topilmadi.")); return; }
    const sources = rs.sources;
    const jobId = rs.job_id;
    step(`${rs.checked} ta sahifa o‘qildi, ${sources.length} tasi mavzuga mos va ishonchli${sources.length < 10 ? ` (10 ta kerak edi — qolganini uydirmaymiz)` : ""} — reja tuzilmoqda…`);
    const { outline: raw } = await api("assign-outline", { topic: o.topic, kind: o.kind, level: o.level, pages: o.pages, language: langName, requirements: o.requirements, sources });
    step("Reja tayyor — tasdiqlashingizni kutyapman");
    const outline = await reviewOutline(mid, { title: raw.title || o.topic, sections: raw.sections ?? [] });
    mid.replaceChildren();
    const title = outline.title || o.topic;
    const sections = outline.sections;
    await sb.from("assignments").update({ status: "writing", sources: sources.map((s) => ({ title: s.title, url: s.url })) }).eq("id", row.id);
    doc.classList.remove("hidden");
    doc.append(h("h1", {}, title), h("div", { class: "toc" }, h("b", {}, "Reja"), h("ol", {}, sections.map((s) => h("li", {}, s.heading)))));
    const imgs = {};
    if (o.images) sections.forEach((s, i) => { if (s.image) imgs[i] = api("assign-image", { prompt: `${s.image}. Topic: ${title}` }).then((d) => d.url).catch(() => null); });
    let full = `# ${title}\n\n## Reja\n\n${sections.map((s, i) => `${i + 1}. ${s.heading}`).join("\n")}\n\n`;
    let fig = 0, allComplete = true;
    for (let i = 0; i < sections.length; i++) {
      step(`Yozilmoqda: ${sections[i].heading} (${i + 1}/${sections.length})`);
      const box = h("section", { class: "doc-sec writing" });
      doc.append(box);
      let text = "", last = 0;
      let secOk = false;
      for (let attempt = 0; attempt < 2 && !secOk; attempt++) {
        text = "";
        try {
          await apiStream("assign-section", { title, kind: o.kind, language: langName, section: sections[i], sources, previous: full.slice(-2500), simple: o.simple, job_id: jobId, assignment_id: row.id }, (ev) => {
            if (ev.t === "delta") { text += ev.v ?? ""; if (Date.now() - last > 120) { box.innerHTML = md(text).innerHTML; last = Date.now(); } }
            else if (ev.t === "status") step(ev.v);
            else if (ev.t === "done") secOk = ev.complete !== false;
            else if (ev.t === "error") throw new Error(ev.error);
          });
        } catch (er) { if (attempt) throw er; step(`Uzilish — “${sections[i].heading}” qayta yozilmoqda…`); }
      }
      if (!secOk) allComplete = false;
      let secMd = text.trim();
      const url = imgs[i] ? await imgs[i] : null;
      if (url) {
        fig++;
        const lines = secMd.split("\n");
        const at = lines.findIndex((l, k) => k > 0 && l.trim() && !l.startsWith("#"));
        lines.splice(at > 0 ? at + 1 : lines.length, 0, `\n![${fig}-rasm](${url})\n*${fig}-rasm. ${sections[i].heading}*\n`);
        secMd = lines.join("\n");
      }
      box.innerHTML = md(secMd).innerHTML; box.classList.remove("writing");
      full += secMd + "\n\n";
      await sb.from("assignments").update({ content: full }).eq("id", row.id);
    }
    full += "## Foydalanilgan manbalar\n\n" + sources.map((s, i) => `${i + 1}. ${s.title}${s.org ? ". " + s.org : ""}${s.date ? ", " + s.date : ""}. — ${s.url}`).join("\n") + "\n";
    const hasConclusion = /##\s*(xulosa|заключение|conclusion)/i.test(full);
    const complete = allComplete && hasConclusion;
    await sb.from("assignments").update({ status: complete ? "done" : "writing", content: full, model: "AFEKS" }).eq("id", row.id);
    await api("assign-finish", { job_id: jobId, complete }).catch(() => {});
    step(complete ? "Tayyor! Barcha bo‘limlar va xulosa to‘liq." : "Ish to‘liq yakunlanmadi — chala bo‘limlarni qayta yozdiring (limit sarflanmadi).");
    steps.querySelectorAll(".dot.run").forEach((d) => (d.className = "dot ok"));
    location.hash = "/assignments/" + row.id;
  } catch (e) { needCredits(e); await fail(e.message); }
}

/** Bitta bo'limni keyinroq qayta yozdirish (TZ-02.3). */
async function rewriteSection(a, heading, onDone) {
  const langName = LANGS.find(([v]) => v === a.language)?.[2] ?? "o‘zbek (lotin)";
  let text = "";
  const m = modal(`Qayta yozilmoqda: ${heading}`, h("div", { class: "doc-paper small" }, h("p", { class: "muted" }, "Yozilmoqda…")));
  const box = m.box.querySelector(".doc-paper");
  try {
    await apiStream("assign-section", { title: a.topic, kind: a.kind, language: langName, section: { heading, words: 400 }, sources: (a.sources ?? []).map((s) => ({ title: s.title, text: "" })), previous: "", simple: false, assignment_id: a.id }, (ev) => {
      if (ev.t === "delta") { text += ev.v; box.innerHTML = md(text).innerHTML; }
      else if (ev.t === "error") throw new Error(ev.error);
    });
    const parts = (a.content ?? "").split(/(?=^## )/m);
    const idx = parts.findIndex((p) => p.replace(/^##\s*/, "").split("\n")[0].trim() === heading);
    if (idx >= 0) { parts[idx] = text.trim() + "\n\n"; a.content = parts.join(""); }
    await sb.from("assignments").update({ content: a.content }).eq("id", a.id);
    m.close(); toast("Bo‘lim yangilandi"); onDone?.();
  } catch (e) { box.innerHTML = ""; box.append(h("div", { class: "notice bad" }, e.message)); }
}

// ---------------------------------------------------------------- haqiqiy .docx (Times New Roman 14, 1.5 interval, rasmlar, manbalar)
async function toDocx(a) {
  const { Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType, ImageRun, ExternalHyperlink, PageBreak } = await import("https://esm.sh/docx@9.5.1");
  const runs = (line) => {
    const out = [];
    const re = /(\*\*[^*]+\*\*|\*[^*]+\*|\[\d+\])/g;
    let last = 0, m;
    while ((m = re.exec(line))) {
      if (m.index > last) out.push(new TextRun(line.slice(last, m.index)));
      const t = m[0];
      if (t.startsWith("**")) out.push(new TextRun({ text: t.slice(2, -2), bold: true }));
      else if (t.startsWith("[")) out.push(new TextRun({ text: t, superScript: true }));
      else out.push(new TextRun({ text: t.slice(1, -1), italics: true }));
      last = m.index + t.length;
    }
    if (last < line.length) out.push(new TextRun(line.slice(last)));
    return out;
  };
  const kids = [];
  let first = true;
  for (const raw of (a.content ?? "").split("\n")) {
    const line = raw.trimEnd();
    if (!line.trim()) continue;
    const img = line.match(/^!\[[^\]]*\]\((\S+)\)/);
    if (img) {
      try {
        const buf = await (await fetch(img[1])).arrayBuffer();
        kids.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 120, after: 60 }, children: [new ImageRun({ type: /\.png/i.test(img[1]) ? "png" : "jpg", data: buf, transformation: { width: 520, height: 292 } })] }));
      } catch { /* rasm yuklanmadi */ }
      continue;
    }
    if (/^\*[^*].*\*$/.test(line.trim())) { kids.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 200 }, children: [new TextRun({ text: line.trim().slice(1, -1), italics: true, size: 24 })] })); continue; }
    const hm = line.match(/^(#{1,3})\s+(.*)/);
    if (hm) {
      const lvl = hm[1].length;
      if (lvl === 2 && !first) kids.push(new Paragraph({ children: [new PageBreak()] }));
      kids.push(new Paragraph({ heading: [HeadingLevel.TITLE, HeadingLevel.HEADING_1, HeadingLevel.HEADING_2][lvl - 1], alignment: lvl === 1 ? AlignmentType.CENTER : AlignmentType.LEFT, spacing: { before: 240, after: 160 }, children: [new TextRun({ text: hm[2].replace(/\*\*/g, ""), bold: true, size: [36, 30, 28][lvl - 1], font: "Times New Roman", color: "000000" })] }));
      if (lvl > 1) first = false;
      continue;
    }
    const li = line.match(/^\s*(?:[-*•]|\d+[.)])\s+(.*)/);
    if (li) {
      const urlM = li[1].match(/(https?:\/\/\S+)/);
      const num = line.match(/^\s*(\d+)[.)]/)?.[1];
      const prefix = num ? [new TextRun(num + ". ")] : [];
      if (urlM) kids.push(new Paragraph({ spacing: { after: 80 }, indent: { left: 360 }, children: [...prefix, ...runs(li[1].replace(urlM[1], "")), new ExternalHyperlink({ link: urlM[1], children: [new TextRun({ text: urlM[1], style: "Hyperlink" })] })] }));
      else if (num) kids.push(new Paragraph({ spacing: { after: 80 }, indent: { left: 360 }, children: [...prefix, ...runs(li[1])] }));
      else kids.push(new Paragraph({ bullet: { level: 0 }, spacing: { after: 80 }, children: runs(li[1]) }));
      continue;
    }
    kids.push(new Paragraph({ alignment: AlignmentType.JUSTIFIED, indent: { firstLine: 709 }, spacing: { after: 120, line: 360 }, children: runs(line) }));
  }
  const docx = new Document({
    creator: "AFEKS Design", title: a.topic,
    styles: { default: { document: { run: { font: "Times New Roman", size: 28 } } } },
    sections: [{ properties: { page: { margin: { top: 1134, bottom: 1134, left: 1701, right: 850 } } }, children: kids }],
  });
  return await Packer.toBlob(docx);
}

async function showOne(wrap, id) {
  const { data: a } = await sb.from("assignments").select("*").eq("id", id).single();
  if (!a) { wrap.append(h("p", {}, "Topilmadi. "), h("a", { href: "#/assignments" }, "Orqaga")); return; }
  const content = a.content ?? "";
  const words = content.split(/\s+/).filter(Boolean).length;
  const paper = h("article", { class: "doc-paper" });
  paper.innerHTML = md(content).innerHTML;
  paper.querySelectorAll("h2").forEach((hd) => {
    const name = hd.textContent.trim();
    if (/reja|manbalar/i.test(name)) return;
    hd.append(h("button", { class: "icon-btn sm sec-redo", type: "button", title: "Shu bo‘limni qayta yozdirish", "aria-label": `“${name}” bo‘limini qayta yozdirish`, onclick: () => rewriteSection(a, name, () => { wrap.innerHTML = ""; showOne(wrap, a.id); }) }, icon("refresh")));
  });
  paper.querySelectorAll("p,li").forEach((el) => { el.innerHTML = el.innerHTML.replace(/\[(\d+)\]/g, (m, n) => { const s = a.sources?.[n - 1]; return s ? `<a class="cite" href="${s.url}" target="_blank" rel="noopener" title="${s.title.replace(/"/g, "&quot;")}">[${n}]</a>` : m; }); });
  const fname = (a.topic || "assignment").replace(/[^\p{L}\p{N}\s-]/gu, "").trim().slice(0, 60) || "assignment";
  const wordBtn = h("button", { class: "btn", type: "button", onclick: async () => {
    wordBtn.disabled = true; const old = [...wordBtn.childNodes]; wordBtn.textContent = "Tayyorlanmoqda…";
    try { const blob = await toDocx(a); h("a", { href: URL.createObjectURL(blob), download: fname + ".docx" }).click(); }
    catch (e) { toast("Word yaratilmadi: " + e.message, "bad"); }
    finally { wordBtn.disabled = false; wordBtn.replaceChildren(...old); }
  } }, icon("download"), "Word (.docx)");
  wrap.append(
    h("div", { class: "deck-bar" }, h("a", { class: "btn ghost", href: "#/assignments" }, icon("left")),
      h("div", { class: "grow" }, h("b", {}, a.topic), h("small", { class: "muted", style: { display: "block" } }, `${a.kind} · ${words} so‘z · ${a.sources?.length ?? 0} manba`)),
      h("button", { class: "btn", type: "button", onclick: () => { navigator.clipboard.writeText(content); toast("Nusxalandi"); } }, icon("copy"), "Nusxa"),
      wordBtn,
      h("button", { class: "btn primary", type: "button", onclick: () => {
        const c = paper.cloneNode(true); c.id = "print-area"; c.style.display = "none"; document.body.append(c);
        setTimeout(() => { window.print(); c.remove(); }, 300);
      } }, icon("download"), "PDF")),
    a.status === "error" ? h("div", { class: "notice bad" }, "Ish yakunlanmadi: ", content.slice(0, 300)) : null,
    a.status === "writing" ? h("div", { class: "notice" }, "Bu ish yozilish jarayonida to‘xtab qolgan — tayyor qismi quyida.") : null,
    paper);
}

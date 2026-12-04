// Assignmentlar: internetdan izlanish + haqiqiy manbalar bilan akademik ish
import { h, icon, state, sb, toast, api, md, ago, esc } from "./core.js";
import { shell, needCredits } from "./shell.js";

const KINDS = [["referat", "Referat"], ["mustaqil", "Mustaqil ish"], ["kurs", "Kurs ishi"], ["maqola", "Ilmiy maqola"], ["esse", "Esse"], ["taqdimot", "Taqdimot matni"]];
const STATUS = { pending: ["Navbatda", ""], researching: ["Izlanmoqda", "acc"], writing: ["Yozilmoqda", "acc"], done: ["Tayyor", "ok"], error: ["Xato", "bad"] };

export async function assignmentsView(id) {
  const view = shell("assign", "Assignmentlar");
  const wrap = h("div", { class: "wrap wide" });
  view.append(wrap);
  if (id) return showOne(wrap, id);

  const topic = h("textarea", { class: "textarea", rows: "2", placeholder: "Masalan: O‘zbekistonda qayta tiklanuvchi energetikaning rivojlanish istiqbollari" });
  topic.value = sessionStorage.getItem("afeks-assign-topic") ?? "";
  sessionStorage.removeItem("afeks-assign-topic");
  const kind = h("select", { class: "select" }, KINDS.map(([v, l]) => h("option", { value: v }, l)));
  const level = h("select", { class: "select" }, ["Maktab o‘quvchisi", "Kollej/litsey", "Bakalavr", "Magistr", "Ilmiy xodim"].map((l) => h("option", { selected: l === "Bakalavr" }, l)));
  const pages = h("input", { class: "input", type: "number", min: "2", max: "20", value: "6" });
  const lang = h("select", { class: "select" }, h("option", { value: "uz" }, "O‘zbek"), h("option", { value: "ru" }, "Rus"), h("option", { value: "en" }, "Ingliz"));
  const req = h("textarea", { class: "textarea", rows: "2", placeholder: "Qo‘shimcha talablar: o‘qituvchi talab qilgan bo‘limlar, uslub, adabiyotlar soni…" });
  const btn = h("button", { class: "btn primary lg", type: "submit" }, icon("book"), `Izlanish va yozish · ${state.appSettings.costs?.research ?? 5} kredit`);
  const prog = h("div", {});
  const list = h("div", {});

  wrap.append(
    h("div", { class: "studio-head" }, h("h1", {}, "Assignment"), h("p", { class: "muted", style: { margin: 0 } },
      "AFEKS mavzuni Google qidiruvi orqali chuqur o‘rganadi, faqat topilgan manbalarga tayanib yozadi va har bir faktga [raqam] bilan havola qo‘yadi. Manbalar ro‘yxati bosiladigan havolalar bilan beriladi.")),
    h("form", { class: "studio-form card", onsubmit: async (e) => {
      e.preventDefault();
      if (!topic.value.trim()) return topic.focus();
      btn.disabled = true;
      const st = (label, s) => h("div", { class: "st" }, h("span", { class: "dot " + s }), label);
      prog.replaceChildren(h("div", { class: "steps-list" },
        st("Internetdan izlanish (Google Search)", "run"), st("Manbalarni saralash", ""), st("AFEKS 3.5 Pro bilan yozish", ""), st("Adabiyotlar ro‘yxati", "")),
        h("p", { class: "muted", style: { fontSize: "13px" } }, "1–3 daqiqa davom etadi. Sahifani yopmang."));
      try {
        const d = await api("research", { topic: topic.value, kind: kind.value, level: level.value, pages: Number(pages.value), language: lang.value, requirements: req.value });
        location.hash = "/assignments/" + d.id;
      } catch (err) { prog.replaceChildren(h("div", { class: "notice bad" }, err.message)); if (err.code === "credits") needCredits(err); loadList(); }
      finally { btn.disabled = false; }
    } },
      h("label", { class: "field" }, "Mavzu", topic),
      h("div", { class: "row", style: { gap: "14px", alignItems: "flex-start" } },
        h("label", { class: "field" }, "Turi", kind), h("label", { class: "field" }, "Daraja", level),
        h("label", { class: "field", style: { width: "110px" } }, "Hajmi (bet)", pages), h("label", { class: "field" }, "Til", lang)),
      h("label", { class: "field" }, "Talablar (ixtiyoriy)", req),
      h("div", {}, btn)),
    prog,
    h("h2", { style: { fontSize: "20px", margin: "28px 0 12px" } }, "Mening ishlarim"), list);

  async function loadList() {
    const { data } = await sb.from("assignments").select("id,topic,kind,status,created_at,pages").order("created_at", { ascending: false }).limit(50);
    list.innerHTML = "";
    if (!data?.length) return list.append(h("p", { class: "muted" }, "Hali ish yo‘q."));
    list.append(h("div", { class: "tbl-wrap" }, h("table", { class: "tbl" },
      h("thead", {}, h("tr", {}, h("th", {}, "Mavzu"), h("th", {}, "Turi"), h("th", {}, "Hajm"), h("th", {}, "Holat"), h("th", {}, "Sana"))),
      h("tbody", {}, data.map((a) => h("tr", {},
        h("td", {}, h("a", { href: "#/assignments/" + a.id }, a.topic)),
        h("td", {}, KINDS.find((k) => k[0] === a.kind)?.[1] ?? a.kind), h("td", {}, a.pages + " bet"),
        h("td", {}, h("span", { class: "badge " + (STATUS[a.status]?.[1] ?? "") }, STATUS[a.status]?.[0] ?? a.status)),
        h("td", { class: "muted" }, ago(a.created_at))))))));
  }
  loadList();
  topic.focus();
}

async function showOne(wrap, id) {
  const { data: a } = await sb.from("assignments").select("*").eq("id", id).single();
  if (!a) { wrap.append(h("p", {}, "Topilmadi.")); return; }
  const doc = md(a.content ?? "");
  doc.classList.add("doc");
  // [n] havolalarini manbaga bog'laymiz
  const sources = a.sources ?? [];
  doc.querySelectorAll("p, li, td").forEach((el) => {
    if (!/\[\d+\]/.test(el.innerHTML)) return;
    el.innerHTML = el.innerHTML.replace(/\[(\d+)\]/g, (m, n) => sources[n - 1]?.url ? `<a href="${esc(sources[n - 1].url)}" target="_blank" rel="noopener" title="${esc(sources[n - 1].title)}">[${n}]</a>` : m);
  });

  const toWord = () => {
    const html = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><style>body{font-family:'Times New Roman';font-size:14pt;line-height:1.5}h1{text-align:center;font-size:16pt}h2{font-size:14pt}</style></head><body>${doc.innerHTML}</body></html>`;
    const blob = new Blob(["﻿", html], { type: "application/msword" });
    const link = h("a", { href: URL.createObjectURL(blob), download: (a.topic.replace(/[^\w\s-]/g, "").slice(0, 50) || "assignment") + ".doc" });
    link.click();
  };
  const toPdf = () => {
    const area = h("div", { id: "print-area" }, doc.cloneNode(true));
    document.body.append(area);
    setTimeout(() => { window.print(); area.remove(); }, 300);
  };

  wrap.append(
    h("div", { class: "row", style: { margin: "8px 0 18px" } },
      h("a", { class: "btn ghost", href: "#/assignments" }, icon("left"), "Barchasi"),
      h("span", { class: "badge " + (STATUS[a.status]?.[1] ?? "") }, STATUS[a.status]?.[0] ?? a.status),
      h("small", { class: "muted" }, `${a.pages} bet · ${a.model ?? ""}`),
      h("span", { class: "spacer" }),
      h("button", { class: "btn", type: "button", onclick: () => { navigator.clipboard.writeText(a.content ?? ""); toast("Nusxa olindi"); } }, icon("copy"), "Nusxa"),
      h("button", { class: "btn", type: "button", onclick: toWord }, icon("download"), "Word"),
      h("button", { class: "btn", type: "button", onclick: toPdf }, icon("download"), "PDF")),
    a.status === "error" ? h("div", { class: "notice bad" }, "Bu ish yakunlanmadi: " + (a.content ?? "") + " Kredit qaytarildi — qayta urinib ko‘ring.") : doc,
    sources.length ? h("div", { class: "card", style: { maxWidth: "780px", margin: "18px auto" } },
      h("h2", { style: { fontSize: "18px", marginBottom: "12px" } }, `Manbalar (${sources.length})`),
      h("div", { class: "src-list" }, sources.map((s, i) => h("a", { href: s.url, target: "_blank", rel: "noopener" }, h("b", {}, `[${i + 1}]`), h("span", {}, s.title))))) : null,
    h("p", { class: "muted", style: { maxWidth: "780px", margin: "12px auto", fontSize: "13px" } }, "Eslatma: AI xato qilishi mumkin. Topshirishdan oldin manbalarni ochib, raqam va iqtiboslarni tekshiring."));
}

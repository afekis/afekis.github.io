// Prezentatsiya — Gamma uslubida: ko'z oldida quriladi, 40 shablon, tahrir, ulashish, taqdimot, motion video
import { askIntake } from "./intake.js";
import { h, $, icon, state, sb, toast, api, apiStream, speech, ago, modal, logo, CONFIG, canUse } from "./core.js";
import { shell, needCredits, MODELS } from "./shell.js";
import { TEMPLATES, tplById, tplBackground, loadTemplateFonts } from "./templates.js";
import { renderMotion } from "./motion.js";

const esc = (s) => String(s ?? "");

// Slayd rasmi: avval internetdan real foto (Openverse / Wikimedia / Pexels / Unsplash, litsenziya bilan), topilmasa AI chizadi
const IMG_LAYOUTS = new Set(["cover", "split", "split-left", "full", "quote", "closing"]);
export async function slideImage(deck, s, { source, again } = {}) {
  const src = source ?? deck.imageSource ?? "web";
  const used = [...new Set([...(deck.usedImages ?? []), ...(again && s.imageOrigin ? [s.imageOrigin] : [])])];
  const d = await api("slide-image", {
    query: src === "ai" ? "" : (s.image_query || s.title || deck.topic || "").slice(0, 90),
    alt: src === "ai" ? "" : (deck.image_query || deck.topic || "").slice(0, 90),
    prompt: `${s.image_prompt || s.title}, ${tplById(deck.template).photo}`, aspect: "16:9", source: src, exclude: used,
  });
  s.image = d.url; s.credit = d.credit ?? null; s.imageOrigin = d.origin ?? null; s.imageFailed = false;
  if (d.origin) deck.usedImages = [...used, d.origin].slice(-60);
  return d;
}

// Slayddagi faktlar qaysi manbadan — kichik izoh: "Manba: [1] [3]" (bosilsa manbaga o'tadi)
function srcNote(deck, s) {
  const ids = (Array.isArray(s.src) ? s.src : []).map(Number).filter((n) => n >= 1 && deck.sources?.[n - 1]);
  if (!ids.length) return null;
  return h("span", { class: "gs-src" }, "Manba: ", ...[...new Set(ids)].slice(0, 4).map((n) => h("a", { href: deck.sources[n - 1].url, target: "_blank", rel: "noopener", title: deck.sources[n - 1].title }, `[${n}]`)));
}

// ---------------------------------------------------------------- slayd chizish
export function renderSlide(deck, s, i, { editable = false, onEdit } = {}) {
  const t = tplById(deck.template);
  const ed = (tag, cls, text, set) => {
    const el = h(tag, { class: cls }, esc(text));
    if (editable) {
      el.contentEditable = "true"; el.spellcheck = false;
      el.addEventListener("blur", () => { set(el.innerText.trim()); onEdit?.(); });
      el.addEventListener("keydown", (e) => { if (e.key === "Enter" && tag !== "li" && !e.shiftKey) { e.preventDefault(); el.blur(); } });
    }
    return el;
  };
  const bullets = () => h("ul", { class: "gs-list" }, (s.bullets ?? []).map((b, k) => ed("li", "", b, (v) => { s.bullets[k] = v; })));
  const img = (cls) => (!s.image && (deck.images === false || s.imageFailed)) ? h("div", { class: "gs-img gs-noimg " + cls }) : h("div", { class: "gs-img " + cls + (s.image ? "" : " loading"), style: s.image ? { backgroundImage: `url("${s.image}")` } : {} });
  const title = (cls = "gs-title") => ed("h2", cls, s.title, (v) => { s.title = v; });
  const sub = () => (s.subtitle ? ed("p", "gs-sub", s.subtitle, (v) => { s.subtitle = v; }) : null);
  // Rasm yo'q bo'lsa rasmga ajratilgan maket bo'sh qolmasin (B15, TZ-09.2)
  const noImg = !s.image && (deck.images === false || s.imageFailed);
  let L = s.layout ?? "split";
  if (noImg && ["split", "split-left", "full"].includes(L)) L = (s.cards?.length || (s.bullets ?? []).length >= 3) ? "cards" : "text";
  // Kontekstsiz raqamlar uchun "stats" o'rniga kartalar (B14)
  if (L === "stats" && !(s.stats ?? []).some((x) => /\d/.test(String(x.value)))) L = "cards";
  let inner;
  if (L === "cover") inner = [img("gs-bgimg"), h("div", { class: "gs-card gs-cover" }, h("span", { class: "gs-kicker" }, deck.subtitle ?? ""), ed("h1", "gs-h1", s.title || deck.title, (v) => { s.title = v; }), sub())];
  else if (L === "full") inner = [img("gs-bgimg"), h("div", { class: "gs-card gs-bottom" }, title(), sub(), bullets())];
  else if (L === "split-left") inner = [h("div", { class: "gs-card gs-split rev" }, img("gs-side"), h("div", { class: "gs-text" }, title(), sub(), bullets()))];
  else if (L === "cards") inner = [h("div", { class: "gs-card" }, title(), sub(), h("div", { class: "gs-cards" }, (s.cards?.length ? s.cards : (s.bullets ?? []).map((b) => ({ title: b, text: "" }))).slice(0, 4).map((c, k) =>
    h("div", { class: "gs-mini" }, h("span", { class: "gs-num" }, String(k + 1).padStart(2, "0")), ed("b", "", c.title, (v) => { (s.cards ??= [])[k] = { ...c, title: v }; }), c.text ? ed("p", "", c.text, (v) => { s.cards[k].text = v; }) : null))))];
  else if (L === "stats") inner = [h("div", { class: "gs-card" }, title(), h("div", { class: "gs-stats" }, (s.stats?.length ? s.stats : (s.bullets ?? []).slice(0, 3).map((b) => ({ value: "•", label: b }))).slice(0, 4).map((st, k) =>
    h("div", { class: "gs-stat" }, ed("b", "", st.value, (v) => { s.stats[k].value = v; }), ed("span", "", st.label, (v) => { s.stats[k].label = v; })))), sub())];
  else if (L === "quote") inner = [img("gs-bgimg dim"), h("div", { class: "gs-card gs-quote" }, h("span", { class: "gs-qmark" }, "“"), ed("blockquote", "", s.quote || s.title, (v) => { s.quote = v; }), s.subtitle ? ed("cite", "", s.subtitle, (v) => { s.subtitle = v; }) : null)];
  else if (L === "timeline") inner = [h("div", { class: "gs-card" }, title(), h("div", { class: "gs-timeline" }, (s.bullets ?? []).slice(0, 5).map((b, k) => h("div", { class: "gs-step" }, h("i", {}), h("b", {}, String(k + 1)), ed("p", "", b, (v) => { s.bullets[k] = v; })))))];
  else if (L === "text") inner = [h("div", { class: "gs-card" }, title(), sub(), h("div", { class: "gs-cols" }, bullets()))];
  else if (L === "closing") inner = [img("gs-bgimg dim"), h("div", { class: "gs-card gs-cover center" }, ed("h1", "gs-h1", s.title, (v) => { s.title = v; }), sub(), h("span", { class: "gs-kicker" }, "AFEKS Design"))];
  else inner = [h("div", { class: "gs-card gs-split" }, h("div", { class: "gs-text" }, title(), sub(), bullets()), img("gs-side"))];
  return h("section", {
    class: `gs gs-${t.mode} ${t.dark ? "dark" : "light"} L-${L}`,
    style: { background: tplBackground(t), color: t.fg, "--acc": t.accent, "--card": t.card, "--fg": t.fg, "--hfont": `"${t.font}"` },
    "aria-label": `Slayd ${i + 1}`,
  }, inner, s.image && s.credit && s.credit.provider !== "AI" ? h("a", { class: "gs-credit", href: s.credit.source_url, target: "_blank", rel: "noopener", title: s.credit.title || "Rasm manbasi" }, `Foto: ${s.credit.author} · ${s.credit.license} · ${s.credit.provider}`) : null,
    srcNote(deck, s), h("span", { class: "gs-pg" }, `${i + 1}`));
}

// ---------------------------------------------------------------- bosh sahifa
export async function slidesStudio(deckId) {
  loadTemplateFonts();
  const view = shell("slides", "Prezentatsiya");
  const wrap = h("div", { class: "wrap wide" });
  view.append(wrap);
  if (deckId) {
    const { data } = await sb.from("decks").select("*").eq("id", deckId).single();
    if (data) return editor(wrap, data.data, data);
    toast("Prezentatsiya topilmadi", "bad");
  }
  const opts = { count: 8, template: "afeks", language: "o‘zbek (lotin)", model: canUse("pro") ? "afeks-3.1-pro" : "afeks-2.5", images: true, imageSource: "web", web: true, rare: false, audience: "" };
  const topic = h("textarea", { class: "gamma-input", rows: "2", placeholder: "Nima haqida prezentatsiya? Masalan: Sun’iy intellekt ta’limda — talabalar uchun" });
  topic.value = sessionStorage.getItem("afeks-slides-topic") ?? "";
  sessionStorage.removeItem("afeks-slides-topic");
  const tplName = h("span", {}, tplById(opts.template).name);
  const costEl = h("small", { class: "muted" });
  const updCost = () => (costEl.textContent = `1 prezentatsiya${opts.web || opts.rare ? " + 1 izlanish" : ""}`);
  updCost();
  const toggle = (key, label, hint) => h("label", { class: "tool-toggle" + (opts[key] ? " on" : ""), title: hint, onclick: (e) => { e.preventDefault(); opts[key] = !opts[key]; e.currentTarget.classList.toggle("on", opts[key]); updCost(); } }, h("span", {}, label));
  const go = async () => {
    if (!topic.value.trim()) return topic.focus();
    const intake = await askIntake("slides", topic.value.trim(), { slaydlar: opts.count, til: opts.language, auditoriya: opts.audience || undefined });
    if (intake === null) return;
    opts.intake = intake;
    const deck = { title: "", subtitle: "", template: opts.template, slides: [], topic: topic.value.trim(), images: opts.images, imageSource: opts.imageSource };
    wrap.innerHTML = "";
    await build(wrap, deck, opts);
  };

  wrap.append(
    h("div", { class: "gamma-hero" },
      h("h1", {}, "Prezentatsiya yarating"),
      h("p", { class: "muted" }, "Mavzuni yozing — slaydlar lenta bo‘lib ko‘z oldingizda paydo bo‘ladi. Rasmlar internetdan yuqori sifatda (litsenziyasi bilan) olinadi yoki AI chizadi."),
      h("div", { class: "gamma-box" }, topic,
        h("div", { class: "row", style: { gap: "8px" } },
          h("select", { class: "pill-sel", "aria-label": "Slaydlar soni", onchange: (e) => { opts.count = +e.target.value; updCost(); } }, [5, 6, 8, 10, 12, 15].map((n) => h("option", { value: n, selected: n === opts.count }, `${n} slayd`))),
          h("select", { class: "pill-sel", "aria-label": "Til", onchange: (e) => (opts.language = e.target.value) }, ["o‘zbek (lotin)", "o‘zbek (kirill)", "rus", "ingliz"].map((l) => h("option", {}, l))),
          h("select", { class: "pill-sel", "aria-label": "Model", onchange: (e) => (opts.model = e.target.value) }, MODELS.map((m) => h("option", { value: m.id, selected: m.id === opts.model, disabled: !canUse(m.plan) }, m.name + (canUse(m.plan) ? "" : " 🔒")))),
          h("button", { class: "pill-sel", type: "button", onclick: () => pickTemplate(opts.template, (id) => { opts.template = id; tplName.textContent = tplById(id).name; }) }, icon("slides"), "Shablon: ", tplName),
          h("select", { class: "pill-sel", "aria-label": "Rasmlar", title: "Rasmlar qayerdan olinsin", onchange: (e) => { opts.imageSource = e.target.value; opts.images = e.target.value !== "none"; } },
            [["web", "Rasmlar: internetdan (tez, real foto)"], ["ai", "Rasmlar: AI chizadi"], ["none", "Rasmsiz"]].map(([v, l]) => h("option", { value: v, selected: v === opts.imageSource }, l))),
          toggle("web", "Internetdan faktlar", "Ishonchli manbalardan aniq faktlar va har slaydda manba raqami (tavsiya etiladi)"),
          toggle("rare", "Kam ma’lum faktlar", "Hech kim eshitmagan qiziqarli ma’lumotlar"),
          h("span", { class: "spacer" }), costEl,
          h("button", { class: "btn primary", type: "button", onclick: go }, icon("bolt"), "Yaratish"))),
      h("input", { class: "input", placeholder: "Auditoriya (ixtiyoriy): masalan, 2-kurs talabalari yoki investorlar", style: { maxWidth: "720px", marginTop: "10px" }, oninput: (e) => (opts.audience = e.target.value) })),
    h("h2", { class: "sec-title" }, "Tayyor shablonlar"),
    h("div", { class: "tpl-grid" }, TEMPLATES.map((t) => h("button", { type: "button", class: "tpl-card", onclick: () => { opts.template = t.id; tplName.textContent = t.name; toast(`Shablon: ${t.name}`); topic.focus(); window.scrollTo?.(0, 0); view.scrollTop = 0; } },
      h("div", { class: "tpl-prev", style: { background: tplBackground(t), color: t.fg } }, h("div", { class: "tpl-card-in", style: { background: t.card, fontFamily: `"${t.font}"` } }, h("b", {}, "Sarlavha"), h("i", { style: { background: t.accent } }))),
      h("span", {}, t.name), h("small", {}, t.cat)))),
    h("h2", { class: "sec-title" }, "Mening prezentatsiyalarim"));
  const saved = h("div", {});
  wrap.append(saved);
  const { data: decks } = await sb.from("decks").select("id,title,created_at,data").order("created_at", { ascending: false }).limit(40);
  if (!decks?.length) saved.append(h("p", { class: "muted" }, "Hali prezentatsiya yo‘q."));
  else saved.append(h("div", { class: "deck-grid" }, decks.map((d) => h("a", { class: "deck-thumb", href: "#/slides/" + d.id },
    h("div", { class: "deck-thumb-prev" }, d.data?.slides?.[0] ? renderSlide(d.data, d.data.slides[0], 0) : null),
    h("b", {}, d.title), h("small", { class: "muted" }, ago(d.created_at))))));
  topic.focus();
}

function pickTemplate(cur, onPick) {
  loadTemplateFonts();
  const m = modal("Shablon tanlang", h("div", { class: "tpl-grid modal-tpl" }, TEMPLATES.map((t) => h("button", { type: "button", class: "tpl-card" + (t.id === cur ? " on" : ""), onclick: () => { onPick(t.id); m.close(); } },
    h("div", { class: "tpl-prev", style: { background: tplBackground(t), color: t.fg } }, h("div", { class: "tpl-card-in", style: { background: t.card, fontFamily: `"${t.font}"` } }, h("b", {}, "Aa"), h("i", { style: { background: t.accent } }))),
    h("span", {}, t.name), h("small", {}, t.cat)))));
  m.box.style.width = "min(980px,100%)";
}

// ---------------------------------------------------------------- ko'z oldida qurish
async function build(wrap, deck, opts) {
  const status = h("div", { class: "build-status" }, h("div", { class: "spinner" }), h("span", {}, "Boshlanmoqda…"));
  const stream = h("div", { class: "gs-stream" });
  const head = h("div", { class: "build-head" }, h("h1", { class: "deck-h" }, deck.topic), status);
  wrap.append(head, stream);
  const imgQueue = [];
  let running = 0, done = false, saved = null;
  const pumpImages = () => {
    while (running < (deck.imageSource === "ai" ? 2 : 4) && imgQueue.length) {
      const { s, i } = imgQueue.shift();
      running++;
      slideImage(deck, s)
        .then(() => { const el = stream.children[i]; if (el) el.replaceWith(slideWrap(i)); })
        .catch(() => { s.imageFailed = true; const el = stream.children[i]; if (el) el.replaceWith(slideWrap(i)); })
        .finally(() => { running--; pumpImages(); if (done && !running && !imgQueue.length) finish(); });
    }
  };
  const slideWrap = (i) => h("div", { class: "gs-wrap appear" }, renderSlide(deck, deck.slides[i], i));
  const setStatus = (t) => (status.querySelector("span").textContent = t);
  const finish = async () => {
    if (finish.done) return; finish.done = true;
    setStatus("Saqlanmoqda…");
    const { data, error } = await sb.from("decks").insert({ user_id: state.user.id, title: deck.title || deck.topic.slice(0, 80), data: deck }).select("*").single();
    if (error) { toast("Saqlanmadi: " + error.message, "bad"); return; }
    saved = data;
    history.replaceState(null, "", "#/slides/" + data.id);
    wrap.innerHTML = "";
    editor(wrap, deck, data);
    toast("Prezentatsiya tayyor!");
  };
  try {
    await apiStream("slides-stream", { topic: deck.topic, count: opts.count, language: opts.language, model: opts.model, web: opts.web, rare: opts.rare, audience: opts.audience, intake: opts.intake ?? "", style: tplById(deck.template).photo }, (ev) => {
      if (ev.t === "status") setStatus(ev.v);
      else if (ev.t === "sources") deck.sources = ev.sources;
      else if (ev.t === "deck") { deck.title = ev.title ?? deck.topic; deck.subtitle = ev.subtitle ?? ""; deck.image_query = ev.image_query ?? ""; head.querySelector(".deck-h").textContent = deck.title; }
      else if (ev.t === "slide") {
        const s = ev.slide; deck.slides.push(s);
        const i = deck.slides.length - 1;
        setStatus(`Slayd ${i + 1}/${opts.count} yozildi${opts.images ? " — rasmlar chizilmoqda…" : ""}`);
        stream.append(slideWrap(i));
        stream.lastChild.scrollIntoView({ behavior: "smooth", block: "end" });
        // Rasm faqat uni ko'rsatadigan maketlarga so'raladi (kartalar/raqamlar/timeline/matnda rasm yo'q)
        if (opts.images && IMG_LAYOUTS.has(s.layout ?? "split")) { imgQueue.push({ s, i }); pumpImages(); }
      } else if (ev.t === "error") throw new Error(ev.error);
    });
    done = true;
    if (!running && !imgQueue.length) finish();
    else setStatus("Rasmlar yakunlanmoqda…");
  } catch (e) {
    needCredits(e);
    if (deck.slides.length) { done = true; if (!running && !imgQueue.length) finish(); }
    else { status.replaceWith(h("div", { class: "notice bad" }, e.message)); }
  }
}

// ---------------------------------------------------------------- muharrir (Gamma kabi vertikal kartalar)
function editor(wrap, deck, row) {
  loadTemplateFonts();
  let saveT;
  const save = async (quiet = true) => {
    const { error } = await sb.from("decks").update({ data: deck, title: deck.title, updated_at: new Date().toISOString() }).eq("id", row.id);
    if (!quiet) toast(error ? "Saqlanmadi: " + error.message : "Saqlandi");
  };
  const autosave = () => { clearTimeout(saveT); saveT = setTimeout(save, 900); };
  const list = h("div", { class: "gs-stream" });
  const draw = () => {
    list.innerHTML = "";
    deck.slides.forEach((s, i) => {
      const tools = h("div", { class: "gs-tools" },
        h("select", { class: "pill-sel sm", "aria-label": "Maket", onchange: (e) => { s.layout = e.target.value; draw(); autosave(); } },
          [["cover", "Muqova"], ["split", "Matn + rasm"], ["split-left", "Rasm + matn"], ["full", "To‘liq rasm"], ["cards", "Kartalar"], ["stats", "Raqamlar"], ["quote", "Iqtibos"], ["timeline", "Bosqichlar"], ["text", "Faqat matn"], ["closing", "Yakun"]]
            .map(([v, l]) => h("option", { value: v, selected: (s.layout ?? "split") === v }, l))),
        h("button", { class: "icon-btn sm", type: "button", title: "Boshqa rasm (internetdan)", "aria-label": "Boshqa rasm internetdan", onclick: async (e) => {
          const b = e.currentTarget; b.disabled = true;
          try { await slideImage(deck, s, { source: "web", again: true }); draw(); autosave(); }
          catch (er) { toast(er.message, "bad"); b.disabled = false; }
        } }, icon("refresh")),
        h("button", { class: "icon-btn sm", type: "button", title: "Rasmni AI bilan chizish", "aria-label": "Rasmni AI bilan chizish", onclick: async (e) => {
          const b = e.currentTarget; b.disabled = true;
          try { await slideImage(deck, s, { source: "ai" }); draw(); autosave(); }
          catch (er) { needCredits(er); b.disabled = false; }
        } }, icon("image")),
        h("button", { class: "icon-btn sm", type: "button", title: "Rasm qidirish so‘zi", "aria-label": "Rasm qidirish so‘zi", onclick: async () => {
          const q = prompt("Rasm qidiruv so‘zi (inglizcha yaxshiroq topadi):", s.image_query || s.title || "");
          if (!q) return;
          s.image_query = q;
          try { await slideImage(deck, s, { source: "web", again: true }); draw(); autosave(); } catch (er) { toast(er.message, "bad"); }
        } }, icon("search")),
        h("button", { class: "icon-btn sm", type: "button", title: "Yuqoriga", "aria-label": "Yuqoriga", onclick: () => { if (i > 0) { [deck.slides[i - 1], deck.slides[i]] = [deck.slides[i], deck.slides[i - 1]]; draw(); autosave(); } } }, icon("left")),
        h("button", { class: "icon-btn sm", type: "button", title: "Pastga", "aria-label": "Pastga", onclick: () => { if (i < deck.slides.length - 1) { [deck.slides[i + 1], deck.slides[i]] = [deck.slides[i], deck.slides[i + 1]]; draw(); autosave(); } } }, icon("right")),
        h("button", { class: "icon-btn sm", type: "button", title: "Diktor matni", "aria-label": "Diktor matni", onclick: () => {
          const ta = h("textarea", { class: "textarea", rows: "5" }); ta.value = s.narration ?? "";
          const m = modal(`Slayd ${i + 1} — diktor matni`, ta, [h("button", { class: "btn", type: "button", onclick: () => speech.speak(ta.value) }, icon("speaker"), "Eshitish"), h("button", { class: "btn primary", type: "button", onclick: () => { s.narration = ta.value; autosave(); m.close(); } }, "Saqlash")]);
        } }, icon("speaker")),
        h("button", { class: "icon-btn sm", type: "button", title: "Taqdimotni shu slayddan boshlash", "aria-label": "Shu slayddan taqdimot", onclick: () => present(deck, i) }, icon("play")),
        h("button", { class: "icon-btn sm danger", type: "button", title: "O‘chirish", "aria-label": "Slaydni o‘chirish", onclick: () => { if (deck.slides.length > 1 && confirm("Slayd o‘chirilsinmi?")) { deck.slides.splice(i, 1); draw(); autosave(); } } }, icon("trash")));
      list.append(h("div", { class: "gs-wrap" }, tools, renderSlide(deck, s, i, { editable: true, onEdit: autosave })),
        h("button", { class: "gs-add", type: "button", onclick: () => { deck.slides.splice(i + 1, 0, { layout: "text", title: "Yangi slayd", bullets: ["Matn yozing"] }); draw(); autosave(); } }, "+ Slayd qo‘shish"));
    });
  };
  const titleIn = h("input", { class: "deck-title-in", value: deck.title ?? "", "aria-label": "Prezentatsiya nomi", oninput: (e) => { deck.title = e.target.value; autosave(); } });
  const shareBtn = h("button", { class: "btn", type: "button", onclick: () => share(deck, row) }, icon("globe"), "Ulashish");
  wrap.append(
    h("div", { class: "deck-bar" },
      h("a", { class: "btn ghost", href: "#/slides" }, icon("left")), titleIn, h("span", { class: "spacer" }),
      h("button", { class: "btn", type: "button", onclick: () => pickTemplate(deck.template, (id) => { deck.template = id; draw(); autosave(); }) }, icon("slides"), "Shablon"),
      shareBtn,
      h("button", { class: "btn", type: "button", onclick: () => printDeck(deck) }, icon("download"), "PDF"),
      h("button", { class: "btn", type: "button", onclick: (e) => exportPptx(deck, e.currentTarget) }, icon("download"), "PPTX"),
      h("button", { class: "btn", type: "button", onclick: () => motionFromDeck(deck) }, icon("video"), "Video"),
      h("button", { class: "btn primary", type: "button", onclick: () => present(deck, 0) }, icon("play"), "Taqdimot")),
    deck.sources?.length ? h("details", { class: "deck-src" }, h("summary", {}, `Manbalar (${deck.sources.length})`), h("div", { class: "src-list" }, deck.sources.map((s, i) => h("a", { href: s.url, target: "_blank", rel: "noopener" }, h("b", {}, `[${i + 1}]`), h("span", {}, s.title))))) : null,
    list);
  draw();
}

async function share(deck, row) {
  const link = `${location.origin}${location.pathname}#/p/${row.share_id}`;
  const status = h("b", {}, row.public ? "Havola ochiq — kim bilsa ko‘ra oladi" : "Hozircha yopiq — faqat siz ko‘rasiz");
  const inp = h("input", { class: "input mono", value: link, readonly: true, onclick: (e) => e.target.select() });
  const tog = h("input", { type: "checkbox", checked: row.public });
  tog.onchange = async () => {
    const { error } = await sb.from("decks").update({ public: tog.checked }).eq("id", row.id);
    if (error) return toast(error.message, "bad");
    row.public = tog.checked;
    status.textContent = tog.checked ? "Havola ochiq — kim bilsa ko‘ra oladi" : "Hozircha yopiq — faqat siz ko‘rasiz";
  };
  modal("Prezentatsiyani ulashish", h("div", { class: "col" },
    h("label", { class: "row" }, h("span", { class: "switch" }, tog, h("span", {})), "Havola orqali ko‘rishga ruxsat berish"), status, inp,
    h("div", { class: "row" },
      h("button", { class: "btn primary", type: "button", onclick: async () => { if (!row.public) { tog.checked = true; await tog.onchange(); } navigator.clipboard.writeText(link); toast("Havola nusxalandi"); } }, icon("copy"), "Havolani nusxalash"),
      h("a", { class: "btn", href: `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(deck.title ?? "")}`, target: "_blank", rel: "noopener" }, icon("tg"), "Telegram"))));
}

// ---------------------------------------------------------------- taqdimot (to'liq ekran + chiqish)
export function present(deck, start = 0) {
  loadTemplateFonts();
  let i = start, playing = false;
  const stage = h("div", { class: "present-stage" });
  const counter = h("span", { class: "pcount" });
  const show = () => { stage.replaceChildren(renderSlide(deck, deck.slides[i], i)); counter.textContent = `${i + 1} / ${deck.slides.length}`; };
  const close = () => {
    speech.stop(); document.removeEventListener("keydown", key); document.removeEventListener("fullscreenchange", fsc);
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    ov.remove();
  };
  const next = () => { if (i < deck.slides.length - 1) { i++; show(); if (playing) narrate(); } else { playing = false; playBtn.replaceChildren(icon("play")); } };
  const prev = () => { if (i > 0) { i--; show(); if (playing) narrate(); } };
  const voiceState = h("span", { class: "pvoice", "aria-live": "polite" });
  const narrate = () => {
    voiceState.textContent = "🔊 Diktor o‘qimoqda…";
    speech.speak(deck.slides[i].narration || deck.slides[i].title, () => { voiceState.textContent = playing ? "" : ""; if (playing) setTimeout(next, 600); }, (mode) => { if (mode === "browser") voiceState.textContent = "🔊 Brauzer ovozi (neyron ovoz ishlamadi)"; });
  };
  const playBtn = h("button", { class: "icon-btn", type: "button", "aria-label": "Diktor ovozi bilan ko‘rsatish", "aria-pressed": "false", title: "Diktor ovozi bilan (slayd ovoz tugagach almashadi)", onclick: () => {
    playing = !playing; playBtn.setAttribute("aria-pressed", String(playing));
    playBtn.replaceChildren(icon(playing ? "stop" : "speaker"));
    if (playing) narrate(); else { speech.stop(); voiceState.textContent = "⏸ To‘xtatildi"; }
  } }, icon("speaker"));
  const fsBtn = h("button", { class: "icon-btn", type: "button", "aria-label": "To‘liq ekran", title: "To‘liq ekran", onclick: () => (document.fullscreenElement ? document.exitFullscreen() : ov.requestFullscreen?.()).catch?.(() => {}) }, icon("bolt"));
  const ov = h("div", { class: "present", role: "dialog", "aria-label": "Taqdimot" },
    h("button", { class: "present-exit", type: "button", onclick: close, "aria-label": "Taqdimotdan chiqish" }, icon("x"), "Chiqish (Esc)"),
    stage,
    h("div", { class: "pctl" },
      h("button", { class: "icon-btn", type: "button", "aria-label": "Oldingi", onclick: prev }, icon("left")), counter,
      h("button", { class: "icon-btn", type: "button", "aria-label": "Keyingi", onclick: next }, icon("right")), playBtn, fsBtn, voiceState));
  stage.addEventListener("click", (e) => { if (!e.target.closest("[contenteditable]")) next(); });
  const key = (e) => {
    if (e.key === "Escape") { e.preventDefault(); close(); }
    else if (["ArrowRight", "PageDown", " ", "Enter"].includes(e.key)) { e.preventDefault(); next(); }
    else if (["ArrowLeft", "PageUp", "Backspace"].includes(e.key)) { e.preventDefault(); prev(); }
  };
  let wasFs = false;
  const fsc = () => { if (document.fullscreenElement) wasFs = true; else if (wasFs) close(); };
  document.addEventListener("keydown", key);
  document.addEventListener("fullscreenchange", fsc);
  document.body.append(ov);
  ov.requestFullscreen?.().catch(() => {});
  show();
}

function printDeck(deck) {
  const area = h("div", { id: "print-area", class: "print-slides" }, deck.slides.map((s, i) => renderSlide(deck, s, i)));
  document.body.append(area);
  const style = h("style", {}, "@page{size:A4 landscape;margin:0}");
  document.head.append(style);
  // Rasmlar yuklanib bo'lgach chop etiladi; foydalanuvchiga holat ko'rsatiladi (TZ-09.3)
  toast("PDF tayyorlanmoqda: ochilgan oynada “PDF sifatida saqlash” ni tanlang.");
  const urls = deck.slides.map((s) => s.image).filter(Boolean);
  Promise.all(urls.map((u) => new Promise((r) => { const im = new Image(); im.onload = im.onerror = r; im.src = u; }))).then(() => setTimeout(() => {
    let ok = true;
    try { window.print(); } catch { ok = false; }
    area.remove(); style.remove();
    toast(ok ? "Chop etish oynasi yopildi. Fayl saqlangan bo‘lsa — Yuklanmalar papkasida." : "PDF oynasi ochilmadi — brauzer ruxsatini tekshiring.", ok ? "" : "bad");
  }, 300));
}

async function motionFromDeck(deck) {
  const t = tplById(deck.template);
  const anim = { cover: "kinetic", full: "zoom-in", "split-left": "pan-right", split: "split", cards: "slide-up", stats: "zoom-out", quote: "zoom-in", timeline: "pan-left", text: "slide-up", closing: "kinetic" };
  const scenes = deck.slides.map((s) => ({
    title: s.title, text: s.subtitle || (s.bullets ?? []).slice(0, 2).join(" · ") || (s.cards ?? []).map((c) => c.title).slice(0, 3).join(" · "),
    narration: s.narration || s.title, image: s.image, animation: anim[s.layout] ?? "zoom-in",
  }));
  motionModal({ title: deck.title, scenes, theme: { bg: t.bg1, fg: t.fg, accent: t.accent, font: t.font } });
}

export function motionModal({ title, scenes, theme, aspect = "16:9" }) {
  const canvas = h("canvas", { style: { width: "100%", borderRadius: "14px", background: "#000", maxHeight: "60vh", objectFit: "contain" } });
  const bar = h("i", { style: { width: "0%" } });
  const status = h("b", {}, "Sozlang va boshlang");
  const voiceOn = h("input", { type: "checkbox", checked: true });
  const asp = h("select", { class: "select", style: { width: "auto" } }, ["16:9", "9:16", "1:1"].map((a) => h("option", { selected: a === aspect }, a)));
  const startBtn = h("button", { class: "btn primary", type: "button" }, icon("play"), "Render boshlash");
  const m = modal("Motion video", h("div", { class: "col" }, canvas, h("div", { class: "bar" }, bar), status,
    h("div", { class: "row" }, h("label", { class: "row", style: { fontSize: "14px" } }, h("span", { class: "switch" }, voiceOn, h("span", {})), "Diktor ovozi"), h("label", { class: "row", style: { fontSize: "14px" } }, "Format", asp)),
    h("small", { class: "muted" }, "Video brauzeringizda kod orqali yig‘iladi: rasm harakati, matn animatsiyasi va ovoz sinxron. Ovoz Sozlamalar → Ovoz bo‘limidan tanlanadi (klon ovoz ham).")), [startBtn]);
  m.box.style.width = "min(920px,100%)";
  startBtn.onclick = async () => {
    startBtn.disabled = true;
    try {
      const r = await renderMotion({ scenes, theme, aspect: asp.value, withVoice: voiceOn.checked, canvas, onProgress: (p, l) => { bar.style.width = Math.round(p * 100) + "%"; status.textContent = l; } });
      const name = `${(title || "afeks").replace(/[^\w\s-]/g, "").trim().slice(0, 40) || "afeks"}.${r.ext}`;
      status.replaceChildren(h("span", {}, `Tayyor! ${Math.round(r.duration)} soniya. `), h("a", { class: "btn primary", href: r.url, download: name }, icon("download"), `${r.ext.toUpperCase()} yuklab olish`),
        r.voiceNote ? h("small", { class: "muted", style: { display: "block", marginTop: "6px" } }, r.voiceNote) : null);
      canvas.replaceWith(h("video", { src: r.url, controls: true, style: { width: "100%", borderRadius: "14px", maxHeight: "60vh" } }));
    } catch (e) { status.textContent = "Xato: " + e.message; startBtn.disabled = false; }
  };
}

// ---------------------------------------------------------------- ochiq havola orqali ko'rish
export async function publicDeck(shareId) {
  loadTemplateFonts();
  const app = $("#app");
  app.innerHTML = "";
  const { data } = await sb.rpc("afeks_public_deck", { p_share: shareId });
  if (!data) {
    app.append(h("div", { class: "sec", style: { textAlign: "center" } }, logo("#/"), h("h1", { style: { margin: "40px 0 10px" } }, "Prezentatsiya topilmadi"), h("p", { class: "muted" }, "Havola yopilgan yoki noto‘g‘ri.")));
    return;
  }
  const deck = data.data;
  app.append(h("div", { class: "public-deck" },
    h("div", { class: "deck-bar" }, logo("#/"), h("b", { class: "grow", style: { fontSize: "17px" } }, data.title), h("button", { class: "btn primary", type: "button", onclick: () => present(deck, 0) }, icon("play"), "Taqdimot"),
      h("a", { class: "btn", href: "#/login?signup=1" }, "O‘zingiz yarating")),
    h("div", { class: "gs-stream" }, deck.slides.map((s, i) => h("div", { class: "gs-wrap" }, renderSlide(deck, s, i))))));
}


// ---------------------------------------------------------------- PowerPoint (.pptx) eksport — brauzerda, PptxGenJS bilan
async function exportPptx(deck, btn) {
  btn.disabled = true;
  toast("PowerPoint fayli tayyorlanmoqda…");
  try {
    const { default: PptxGenJS } = await import("https://esm.sh/pptxgenjs@4.0.1");
    const t = tplById(deck.template);
    const col = (c, d) => (/^#[0-9a-f]{6}$/i.test(String(c)) ? String(c).slice(1) : d);
    const bg = col(t.bg ?? t.card, "0B0F0D"), fg = col(t.fg, "FFFFFF"), acc = col(t.accent, "2BD563");
    const pptx = new PptxGenJS();
    pptx.layout = "LAYOUT_WIDE"; // 13.33 x 7.5 dyuym (16:9)
    pptx.title = deck.title || deck.topic || "AFEKS prezentatsiya";
    const toData = async (url) => {
      const r = await fetch(url);
      const b = await r.blob();
      return await new Promise((ok) => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.readAsDataURL(b); });
    };
    for (const s of deck.slides) {
      const sl = pptx.addSlide();
      sl.background = { color: bg };
      const L = s.layout ?? "split";
      const hasImg = !!s.image;
      const fullImg = hasImg && ["cover", "full", "quote", "closing"].includes(L);
      if (hasImg) {
        try {
          const data = await toData(s.image);
          if (fullImg) { sl.addImage({ data, x: 0, y: 0, w: 13.33, h: 7.5, sizing: { type: "cover", w: 13.33, h: 7.5 } }); sl.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: 13.33, h: 7.5, fill: { color: "000000", transparency: 45 } }); }
          else sl.addImage({ data, x: 7.1, y: 0.6, w: 5.7, h: 6.3, rounding: true, sizing: { type: "cover", w: 5.7, h: 6.3 } });
        } catch { /* rasm yuklanmasa matn qoladi */ }
      }
      const tw = hasImg && !fullImg ? 6.2 : 12.2;
      const tc = fullImg ? "FFFFFF" : fg;
      sl.addText(s.title || "", { x: 0.6, y: fullImg ? 2.4 : 0.6, w: tw, h: 1.3, fontSize: L === "cover" ? 40 : 30, bold: true, color: tc, fontFace: "Arial", valign: "top", fit: "shrink" });
      if (s.subtitle) sl.addText(s.subtitle, { x: 0.6, y: fullImg ? 3.8 : 1.9, w: tw, h: 0.7, fontSize: 16, color: tc, fontFace: "Arial", fit: "shrink" });
      const items = s.cards?.length ? s.cards.map((c) => `${c.title}${c.text ? " — " + c.text : ""}`) : s.stats?.length ? s.stats.map((x) => `${x.value} — ${x.label}`) : (s.bullets ?? []);
      if (L === "quote" && (s.quote || s.title)) sl.addText(`“${s.quote || s.title}”`, { x: 1, y: 2.2, w: 11.3, h: 3, fontSize: 28, italic: true, color: "FFFFFF", align: "center", fontFace: "Arial" });
      else if (items.length) sl.addText(items.map((x) => ({ text: String(x), options: { bullet: { code: "25CF" }, breakLine: true } })), { x: 0.6, y: fullImg ? 4.6 : 2.7, w: tw, h: fullImg ? 2.4 : 4.3, fontSize: 18, color: tc, fontFace: "Arial", valign: "top", paraSpaceAfter: 8, fit: "shrink" });
      sl.addShape(pptx.ShapeType.rect, { x: 0.6, y: fullImg ? 2.25 : 0.45, w: 1.1, h: 0.08, fill: { color: acc } });
      if (s.credit && s.credit.provider !== "AI") sl.addText(`Foto: ${s.credit.author} · ${s.credit.license} · ${s.credit.provider}`, { x: 0.6, y: 7.05, w: 12, h: 0.3, fontSize: 9, color: tc, transparency: 30, fontFace: "Arial" });
      const ids = [...new Set((Array.isArray(s.src) ? s.src : []).map(Number).filter((n) => deck.sources?.[n - 1]))];
      if (ids.length) sl.addText(`Manba: ${ids.map((n) => `[${n}]`).join(" ")}`, { x: 9.8, y: 7.05, w: 3, h: 0.3, fontSize: 9, color: tc, align: "right", transparency: 30, fontFace: "Arial" });
      if (s.narration) sl.addNotes(s.narration);
    }
    if (deck.sources?.length) {
      const sl = pptx.addSlide();
      sl.background = { color: bg };
      sl.addText("Manbalar", { x: 0.6, y: 0.5, w: 12, h: 0.9, fontSize: 30, bold: true, color: fg, fontFace: "Arial" });
      sl.addText(deck.sources.slice(0, 12).map((x, k) => ({ text: `[${k + 1}] ${x.title}`, options: { hyperlink: { url: x.url }, breakLine: true } })), { x: 0.6, y: 1.5, w: 12.1, h: 5.6, fontSize: 14, color: fg, fontFace: "Arial", valign: "top", paraSpaceAfter: 6, fit: "shrink" });
    }
    const name = (deck.title || deck.topic || "afeks-prezentatsiya").replace(/[\\/:*?"<>|]+/g, " ").trim().slice(0, 60) || "afeks-prezentatsiya";
    await pptx.writeFile({ fileName: `${name}.pptx` });
    toast("PPTX yuklab olindi.");
  } catch (e) { toast("PPTX tayyorlanmadi: " + e.message, "bad"); }
  finally { btn.disabled = false; }
}

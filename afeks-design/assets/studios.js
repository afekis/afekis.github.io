// Studiyalar: Rasm, Video, Prezentatsiya (+ Motion video)
import { h, $, icon, state, sb, go, toast, api, speech, esc, ago } from "./core.js";
import { shell, needCredits } from "./shell.js";

const costOf = (k) => Number(state.appSettings.costs?.[k] ?? 0);

function seg(options, value, onChange) {
  const el = h("div", { class: "seg", role: "group" });
  const draw = () => {
    el.innerHTML = "";
    options.forEach(([v, label]) => el.append(h("button", { type: "button", class: v === value ? "on" : "", "aria-pressed": String(v === value), onclick: () => { value = v; draw(); onChange(v); } }, label)));
  };
  draw();
  return el;
}

async function gallery(kind, container) {
  const { data } = await sb.from("generations").select("id,result_url,prompt,created_at,provider").eq("user_id", state.user.id).eq("kind", kind).eq("status", "ok").not("result_url", "is", null).order("created_at", { ascending: false }).limit(40);
  container.innerHTML = "";
  if (!data?.length) { container.append(h("p", { class: "muted" }, "Hali hech narsa yaratilmagan.")); return; }
  container.append(h("div", { class: "gallery" }, data.map((g) => h("div", { class: "item" },
    kind === "video" ? h("video", { src: g.result_url, controls: true, preload: "metadata", playsinline: true })
      : h("a", { href: g.result_url, target: "_blank", rel: "noopener" }, h("img", { src: g.result_url, alt: g.prompt?.slice(0, 120) ?? "", loading: "lazy" })),
    h("div", { class: "cap2" }, h("span", { class: "grow", style: { overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis" }, title: g.prompt }, g.prompt), h("span", {}, ago(g.created_at)),
      h("a", { href: g.result_url, download: "", target: "_blank", rel: "noopener", "aria-label": "Yuklab olish" }, icon("download")))))));
}

function loading(text) { return h("div", { class: "loading-box" }, h("div", { class: "spinner" }), h("span", {}, text)); }

// ================================================================= RASM
export async function imageStudio() {
  const view = shell("image", "Rasm yasash");
  const opts = { aspect: "1:1", count: 1, style: "", enhance: true };
  const STYLES = [["", "Avtomatik"], ["photorealistic, 35mm photo", "Realistik foto"], ["3D render, minimal, soft studio light", "3D minimal"], ["cinematic, dramatic lighting", "Kinematik"], ["flat vector illustration", "Vektor"], ["minimal logo design, white background", "Logo"], ["e-commerce product photo, clean background", "Mahsulot"], ["watercolor painting", "Akvarel"]];
  const prompt = h("textarea", { class: "textarea", id: "img-prompt", rows: "3", placeholder: "Masalan: Toshkent shahri kechasi, neon chiroqlar, yomg‘irdan keyin, yuqoridan ko‘rinish" });
  const out = h("div", {});
  const gal = h("div", {});
  const costLabel = h("span", {});
  const updCost = () => (costLabel.textContent = `${costOf("image") * opts.count} kredit`);
  const btn = h("button", { class: "btn primary lg", type: "submit" }, icon("image"), "Yaratish · ", costLabel);
  updCost();

  view.append(h("div", { class: "wrap wide" },
    h("div", { class: "studio-head" }, h("h1", {}, "Rasm yasash"), h("p", { class: "muted", style: { margin: 0 } }, "Har qanday tilda yozing — AFEKS promptni ingliz tiliga boyitib, eng yaxshi ishlayotgan modelga yuboradi (Cloudflare FLUX → Pollinations → Hugging Face → Gemini Image).")),
    h("form", { class: "studio-form card", onsubmit: async (e) => {
      e.preventDefault();
      if (!prompt.value.trim()) return prompt.focus();
      btn.disabled = true;
      out.replaceChildren(loading("Chizilmoqda… odatda 5–20 soniya"));
      try {
        const d = await api("image", { prompt: prompt.value, aspect: opts.aspect, count: opts.count, style: opts.style, enhance: opts.enhance });
        out.replaceChildren(h("div", { class: "col" },
          h("small", { class: "muted" }, "Ishlatilgan prompt: " + d.prompt),
          h("div", { class: "gallery" }, d.images.map((i) => h("div", { class: "item" }, h("a", { href: i.url, target: "_blank", rel: "noopener" }, h("img", { src: i.url, alt: prompt.value })),
            h("div", { class: "cap2" }, h("span", { class: "grow" }, i.provider), h("a", { href: i.url, download: "", target: "_blank", rel: "noopener" }, icon("download"), "Yuklab olish")))))));
        gallery("image", gal);
      } catch (err) { out.replaceChildren(h("div", { class: "notice bad" }, err.message)); if (err.code === "credits") needCredits(err); }
      finally { btn.disabled = false; }
    } },
      h("label", { class: "field" }, "Tavsif", prompt),
      h("div", { class: "field" }, "Uslub", h("div", { class: "row" }, STYLES.map(([v, l]) => {
        const c = h("button", { type: "button", class: "chip" + (v === opts.style ? " on" : ""), onclick: () => { opts.style = v; c.parentElement.querySelectorAll(".chip").forEach((x) => x.classList.remove("on")); c.classList.add("on"); } }, l);
        return c;
      }))),
      h("div", { class: "row", style: { gap: "20px" } },
        h("div", { class: "field" }, "O‘lcham", seg([["1:1", "1:1"], ["16:9", "16:9"], ["9:16", "9:16"], ["4:3", "4:3"]], opts.aspect, (v) => (opts.aspect = v))),
        h("div", { class: "field" }, "Soni", seg([[1, "1"], [2, "2"], [3, "3"], [4, "4"]], opts.count, (v) => { opts.count = v; updCost(); })),
        h("label", { class: "row", style: { fontSize: "14px" } }, h("span", { class: "switch" }, h("input", { type: "checkbox", checked: true, onchange: (e) => (opts.enhance = e.target.checked) }), h("span", {})), "Promptni AI bilan boyitish")),
      h("div", {}, btn)),
    h("div", { style: { marginTop: "16px" } }, out),
    h("h2", { style: { fontSize: "20px", margin: "28px 0 0" } }, "Mening rasmlarim"), gal));
  gallery("image", gal);
  prompt.focus();
}

// ================================================================= VIDEO
export async function videoStudio() {
  const view = shell("video", "Video");
  const opts = { duration: 5, aspect: "16:9", image_url: "" };
  const prompt = h("textarea", { class: "textarea", rows: "3", placeholder: "Masalan: Samarqand Registon maydoni ustida dron uchmoqda, quyosh botishi, sekin kamera harakati" });
  const imgUrl = h("input", { class: "input", type: "url", placeholder: "https://… (ixtiyoriy) — rasmni jonlantirish uchun" });
  const out = h("div", {});
  const gal = h("div", {});
  const btn = h("button", { class: "btn primary lg", type: "submit" }, icon("video"), `Video yaratish · ${costOf("video")} kredit`);
  const upload = h("input", { type: "file", accept: "image/*", class: "hidden", onchange: async (e) => {
    const f = e.target.files[0]; if (!f) return;
    const path = `${state.user.id}/upload-${Date.now()}.${f.name.split(".").pop()}`;
    const { error } = await sb.storage.from("media").upload(path, f, { contentType: f.type });
    if (error) return toast("Yuklanmadi: " + error.message, "bad");
    imgUrl.value = sb.storage.from("media").getPublicUrl(path).data.publicUrl;
    toast("Rasm yuklandi");
  } });

  view.append(h("div", { class: "wrap wide" },
    h("div", { class: "studio-head" }, h("h1", {}, "AI video"), h("p", { class: "muted", style: { margin: 0 } }, "Matndan yoki rasmdan 2–10 soniyalik video. Zanjir: Colab server (Wan2.1) → Pollinations Seedance → Veo. Slaydlardan ovozli video kerak bo‘lsa — Prezentatsiya → Motion video.")),
    h("form", { class: "studio-form card", onsubmit: async (e) => {
      e.preventDefault();
      if (!prompt.value.trim()) return prompt.focus();
      btn.disabled = true;
      out.replaceChildren(loading("Video yaratilmoqda… 30 soniyadan 2 daqiqagacha. Sahifani yopmang."));
      try {
        const d = await api("video", { prompt: prompt.value, duration: opts.duration, aspect: opts.aspect, image_url: imgUrl.value || null });
        out.replaceChildren(h("div", { class: "col" }, h("video", { src: d.url, controls: true, autoplay: true, playsinline: true, style: { width: "100%", maxWidth: "820px", borderRadius: "16px" } }),
          h("div", { class: "row" }, h("a", { class: "btn", href: d.url, download: "", target: "_blank", rel: "noopener" }, icon("download"), "Yuklab olish"), h("small", { class: "muted" }, d.provider + " · " + d.model))));
        gallery("video", gal);
      } catch (err) {
        out.replaceChildren(h("div", { class: "notice bad" }, err.message, h("br"), h("a", { href: "#/slides" }, "Prezentatsiyadan Motion video yasash →")));
        if (err.code === "credits") needCredits(err);
      } finally { btn.disabled = false; }
    } },
      h("label", { class: "field" }, "Tavsif", prompt),
      h("div", { class: "field" }, "Boshlang‘ich rasm", h("div", { class: "row" }, h("div", { class: "grow" }, imgUrl), h("button", { class: "btn", type: "button", onclick: () => upload.click() }, "Rasm yuklash"), upload)),
      h("div", { class: "row", style: { gap: "20px" } },
        h("div", { class: "field" }, "Davomiylik", seg([[5, "5 s"], [8, "8 s"], [10, "10 s"]], opts.duration, (v) => (opts.duration = v))),
        h("div", { class: "field" }, "Format", seg([["16:9", "16:9"], ["9:16", "9:16 Reels"], ["1:1", "1:1"]], opts.aspect, (v) => (opts.aspect = v)))),
      h("div", {}, btn)),
    h("div", { style: { marginTop: "16px" } }, out),
    h("h2", { style: { fontSize: "20px", margin: "28px 0 0" } }, "Mening videolarim"), gal));
  gallery("video", gal);
}

// ================================================================= PREZENTATSIYA
function slideEl(deck, s, i) {
  const th = deck.theme ?? {};
  const bg = th.bg ?? "#111318", fg = th.fg ?? "#FFFFFF", ac = th.accent ?? "#6B86FF";
  const el = h("div", { class: "slide " + (s.layout ?? "split"), style: { background: bg, color: fg } },
    h("div", { class: "txt" },
      i === 0 ? h("span", { class: "sub", style: { color: ac, fontWeight: 600 } }, deck.subtitle ?? "") : h("span", { class: "sub", style: { color: ac, fontWeight: 600 } }, String(i).padStart(2, "0")),
      s.layout === "stats" && s.stat?.value ? h("div", { class: "stat", style: { color: ac } }, s.stat.value) : null,
      h("h2", {}, s.title ?? ""),
      s.layout === "quote" ? h("p", { class: "sub" }, (s.bullets ?? []).join(" ")) : h("ul", {}, (s.bullets ?? []).map((b) => h("li", {}, b)))),
    h("div", { class: "img", style: s.image ? { backgroundImage: `url("${s.image}")` } : { background: ac, opacity: .25 } }),
    h("span", { class: "num" }, `${i + 1} / ${deck.slides.length}`));
  return el;
}

const STYLE_THEMES = {
  "3D minimal, soft light, clean": { bg: "#0F1324", fg: "#FFFFFF", accent: "#7C93FF" },
  "corporate, clean, blue tones": { bg: "#FFFFFF", fg: "#111318", accent: "#2F54EB" },
  "scientific diagram style, white background": { bg: "#F7F8FA", fg: "#111318", accent: "#0E7490" },
  "vibrant, colorful, bold": { bg: "#1E0B3A", fg: "#FFFFFF", accent: "#F59E0B" },
  "dark, elegant, cinematic": { bg: "#0B0B0D", fg: "#EDEDED", accent: "#D4A373" },
};

export async function slidesStudio(deckId) {
  const view = shell("slides", "Prezentatsiya");
  const wrap = h("div", { class: "wrap wide" });
  view.append(wrap);
  if (deckId) {
    const { data } = await sb.from("decks").select("*").eq("id", deckId).single();
    if (data) return editor(wrap, data.data, data.id);
  }
  const opts = { count: 7, style: Object.keys(STYLE_THEMES)[0], language: "o‘zbek (lotin)", model: state.settings.model, images: true };
  const topic = h("textarea", { class: "textarea", rows: "3", placeholder: "Masalan: Sun’iy intellektning ta’limdagi o‘rni" });
  topic.value = sessionStorage.getItem("afeks-slides-topic") ?? "";
  sessionStorage.removeItem("afeks-slides-topic");
  const audience = h("input", { class: "input", placeholder: "Masalan: 2-kurs talabalari, investorlar" });
  const costLabel = h("span", {});
  const updCost = () => (costLabel.textContent = `${costOf("slides") + (opts.images ? opts.count * Math.max(1, Math.round(costOf("image") / 2)) : 0)} kredit`);
  updCost();
  const btn = h("button", { class: "btn primary lg", type: "submit" }, icon("slides"), "Yaratish · ", costLabel);
  const prog = h("div", {});
  const saved = h("div", {});

  wrap.append(
    h("div", { class: "studio-head" }, h("h1", {}, "Prezentatsiya"), h("p", { class: "muted", style: { margin: 0 } }, "Mavzu → reja → slaydlar → har biriga rasm → diktor matni. Keyin tahrirlang, ovoz bilan ko‘rsating, PDF yoki Motion video qilib yuklab oling.")),
    h("form", { class: "studio-form card", onsubmit: async (e) => {
      e.preventDefault();
      if (!topic.value.trim()) return topic.focus();
      btn.disabled = true;
      const st = (label, s) => h("div", { class: "st" }, h("span", { class: "dot " + s }), label);
      prog.replaceChildren(h("div", { class: "steps-list" }, st("Reja va slayd matnlari (AFEKS)", "run"), st(opts.images ? `${opts.count} ta rasm chizish` : "Rasmlarsiz", opts.images ? "" : "ok"), st("Diktor matnlari", "")),
        h("p", { class: "muted", style: { fontSize: "13px" } }, "Odatda 40–90 soniya."));
      try {
        const d = await api("slides", { topic: topic.value, count: opts.count, style: opts.style, language: opts.language, audience: audience.value, model: opts.model, images: opts.images });
        d.deck.theme = { ...STYLE_THEMES[opts.style], ...(d.deck.theme ?? {}) };
        const { data } = await sb.from("decks").insert({ user_id: state.user.id, title: d.deck.title ?? topic.value.slice(0, 80), data: d.deck }).select("id").single();
        history.replaceState(null, "", "#/slides/" + data.id);
        wrap.innerHTML = "";
        editor(wrap, d.deck, data.id);
      } catch (err) { prog.replaceChildren(h("div", { class: "notice bad" }, err.message)); if (err.code === "credits") needCredits(err); }
      finally { btn.disabled = false; }
    } },
      h("label", { class: "field" }, "Mavzu", topic),
      h("div", { class: "row", style: { gap: "16px", alignItems: "flex-start" } },
        h("div", { class: "field" }, "Slaydlar soni", seg([[5, "5"], [7, "7"], [10, "10"], [12, "12"]], opts.count, (v) => { opts.count = v; updCost(); })),
        h("label", { class: "field" }, "Uslub", h("select", { class: "select", onchange: (e) => (opts.style = e.target.value) },
          [["3D minimal, soft light, clean", "3D minimal (qorong‘i)"], ["corporate, clean, blue tones", "Korporativ (oq)"], ["scientific diagram style, white background", "Ilmiy"], ["vibrant, colorful, bold", "Yorqin"], ["dark, elegant, cinematic", "Kinematik"]].map(([v, l]) => h("option", { value: v }, l)))),
        h("label", { class: "field" }, "Til", h("select", { class: "select", onchange: (e) => (opts.language = e.target.value) }, ["o‘zbek (lotin)", "o‘zbek (kirill)", "rus", "ingliz"].map((l) => h("option", {}, l)))),
        h("label", { class: "field" }, "Model", h("select", { class: "select", onchange: (e) => (opts.model = e.target.value) }, h("option", { value: "afeks-2.5", selected: opts.model === "afeks-2.5" }, "AFEKS 2.5"), h("option", { value: "afeks-3.5-pro", selected: opts.model === "afeks-3.5-pro" }, "AFEKS 3.5 Pro")))),
      h("label", { class: "field" }, "Auditoriya (ixtiyoriy)", audience),
      h("label", { class: "row", style: { fontSize: "14px" } }, h("span", { class: "switch" }, h("input", { type: "checkbox", checked: true, onchange: (e) => { opts.images = e.target.checked; updCost(); } }), h("span", {})), "Har bir slaydga AI rasm"),
      h("div", {}, btn)),
    prog,
    h("h2", { style: { fontSize: "20px", margin: "28px 0 12px" } }, "Saqlangan prezentatsiyalar"), saved);

  const { data: decks } = await sb.from("decks").select("id,title,created_at,data").order("created_at", { ascending: false }).limit(30);
  if (!decks?.length) saved.append(h("p", { class: "muted" }, "Hali prezentatsiya yo‘q."));
  else saved.append(h("div", { class: "gallery" }, decks.map((d) => h("a", { class: "item", href: "#/slides/" + d.id, style: { textDecoration: "none", color: "var(--ink)" } },
    h("div", { style: { aspectRatio: "16/9", background: d.data?.theme?.bg ?? "#111318", backgroundImage: d.data?.slides?.[0]?.image ? `url("${d.data.slides[0].image}")` : "none", backgroundSize: "cover", backgroundPosition: "center" } }),
    h("div", { class: "cap2" }, h("b", { class: "grow", style: { color: "var(--ink)" } }, d.title), h("span", {}, ago(d.created_at)))))));
  topic.focus();
}

function editor(wrap, deck, deckId) {
  let cur = 0;
  const thumbs = h("nav", { class: "thumbs", "aria-label": "Slaydlar" });
  const stage = h("div", { class: "stage" });
  const panel = h("aside", { class: "side-panel card" });
  const save = async (quiet = false) => {
    const { error } = await sb.from("decks").update({ data: deck, title: deck.title, updated_at: new Date().toISOString() }).eq("id", deckId);
    if (!quiet) toast(error ? "Saqlanmadi: " + error.message : "Saqlandi");
  };
  let saveT;
  const autosave = () => { clearTimeout(saveT); saveT = setTimeout(() => save(true), 1200); };

  const draw = () => {
    thumbs.innerHTML = "";
    deck.slides.forEach((s, i) => thumbs.append(h("button", { type: "button", class: i === cur ? "on" : "", onclick: () => { cur = i; draw(); } },
      s.image ? h("img", { src: s.image, alt: "" }) : h("span", { class: "ph" }), h("span", {}, `${i + 1}. ${s.title ?? ""}`))));
    thumbs.append(h("button", { type: "button", onclick: () => { deck.slides.splice(cur + 1, 0, { title: "Yangi slayd", bullets: ["Matn"], narration: "", layout: "text" }); cur++; draw(); autosave(); } }, "+ Slayd qo‘shish"));
    stage.replaceChildren(slideEl(deck, deck.slides[cur], cur),
      h("div", { class: "row" },
        h("button", { class: "icon-btn", type: "button", "aria-label": "Oldingi", onclick: () => { cur = Math.max(0, cur - 1); draw(); } }, icon("left")),
        h("button", { class: "icon-btn", type: "button", "aria-label": "Keyingi", onclick: () => { cur = Math.min(deck.slides.length - 1, cur + 1); draw(); } }, icon("right")),
        h("span", { class: "spacer" }),
        h("button", { class: "btn", type: "button", onclick: () => present(deck, cur) }, icon("play"), "Taqdimot"),
        h("button", { class: "btn", type: "button", onclick: () => printDeck(deck) }, icon("download"), "PDF"),
        h("button", { class: "btn primary", type: "button", onclick: () => motionVideo(deck) }, icon("video"), "Motion video")));
    const s = deck.slides[cur];
    const bullets = h("textarea", { class: "textarea", rows: "4" });
    bullets.value = (s.bullets ?? []).join("\n");
    const narr = h("textarea", { class: "textarea", rows: "4" });
    narr.value = s.narration ?? "";
    const title = h("input", { class: "input", value: s.title ?? "" });
    title.oninput = () => { s.title = title.value; stage.firstChild.replaceWith(slideEl(deck, s, cur)); autosave(); };
    bullets.oninput = () => { s.bullets = bullets.value.split("\n").filter(Boolean); stage.firstChild.replaceWith(slideEl(deck, s, cur)); autosave(); };
    narr.oninput = () => { s.narration = narr.value; autosave(); };
    const redraw = h("button", { class: "btn sm", type: "button", onclick: async () => {
      redraw.disabled = true; redraw.textContent = "Chizilmoqda…";
      try { const d = await api("image", { prompt: s.image_prompt || s.title, aspect: "16:9", count: 1 }); s.image = d.images[0].url; draw(); save(true); }
      catch (e) { needCredits(e); redraw.disabled = false; redraw.textContent = "Rasmni qayta chizish"; }
    } }, "Rasmni qayta chizish");
    panel.replaceChildren(
      h("b", {}, `Slayd ${cur + 1}`),
      h("label", { class: "field" }, "Sarlavha", title),
      h("label", { class: "field" }, "Bandlar (har qator — bitta band)", bullets),
      h("label", { class: "field" }, "Maket", h("select", { class: "select", onchange: (e) => { s.layout = e.target.value; draw(); autosave(); } },
        [["split", "Yonma-yon"], ["full", "To‘liq rasm"], ["text", "Faqat matn"], ["quote", "Iqtibos"], ["stats", "Raqam"]].map(([v, l]) => h("option", { value: v, selected: s.layout === v }, l)))),
      h("label", { class: "field" }, h("span", { class: "row" }, "Diktor matni", h("span", { class: "spacer" }), h("button", { class: "btn sm ghost", type: "button", onclick: () => speech.speak(s.narration || s.title) }, icon("speaker"), "Eshitish")), narr),
      h("div", { class: "row" }, redraw,
        h("button", { class: "btn sm danger", type: "button", onclick: () => { if (deck.slides.length < 2) return; deck.slides.splice(cur, 1); cur = Math.max(0, cur - 1); draw(); autosave(); } }, icon("trash"), "O‘chirish")));
  };
  const deckTitle = h("input", { class: "input", value: deck.title ?? "", style: { fontSize: "20px", fontWeight: 700, maxWidth: "560px" }, "aria-label": "Prezentatsiya nomi", oninput: (e) => { deck.title = e.target.value; autosave(); } });
  wrap.append(h("div", { class: "row", style: { margin: "8px 0 16px" } }, h("a", { class: "btn ghost", href: "#/slides" }, icon("left"), "Barchasi"), deckTitle, h("span", { class: "spacer" }), h("button", { class: "btn", type: "button", onclick: () => save() }, icon("check"), "Saqlash")),
    h("div", { class: "deck-ed" }, thumbs, stage, panel));
  draw();
}

function present(deck, start = 0) {
  let i = start, playing = false;
  const holder = h("div", { style: { width: "100%", display: "flex", justifyContent: "center" } });
  const close = () => { speech.stop(); ov.remove(); document.removeEventListener("keydown", key); };
  const show = () => holder.replaceChildren(slideEl(deck, deck.slides[i], i));
  const next = () => { if (i < deck.slides.length - 1) { i++; show(); if (playing) narrate(); } else { playing = false; playBtn.replaceChildren(icon("play")); } };
  const narrate = () => speech.speak(deck.slides[i].narration || deck.slides[i].title, () => playing && setTimeout(next, 500));
  const playBtn = h("button", { class: "icon-btn", type: "button", "aria-label": "Ovoz bilan avtomatik", onclick: () => { playing = !playing; playBtn.replaceChildren(icon(playing ? "stop" : "play")); if (playing) narrate(); else speech.stop(); } }, icon("play"));
  const ov = h("div", { class: "present", role: "dialog", "aria-label": "Taqdimot" }, holder,
    h("div", { class: "pctl" },
      h("button", { class: "icon-btn", type: "button", "aria-label": "Oldingi", onclick: () => { i = Math.max(0, i - 1); show(); } }, icon("left")), playBtn,
      h("button", { class: "icon-btn", type: "button", "aria-label": "Keyingi", onclick: next }, icon("right")),
      h("button", { class: "icon-btn", type: "button", "aria-label": "Yopish", onclick: close }, icon("x"))));
  const key = (e) => { if (e.key === "Escape") close(); if (e.key === "ArrowRight" || e.key === " ") next(); if (e.key === "ArrowLeft") { i = Math.max(0, i - 1); show(); } };
  document.addEventListener("keydown", key);
  document.body.append(ov);
  ov.requestFullscreen?.().catch(() => {});
  show();
}

function printDeck(deck) {
  const area = h("div", { id: "print-area" }, deck.slides.map((s, i) => slideEl(deck, s, i)));
  document.body.append(area);
  const style = h("style", {}, "@page{size:A4 landscape;margin:0}");
  document.head.append(style);
  setTimeout(() => { window.print(); area.remove(); style.remove(); }, 600);
}

// ---------------------------------------------------------------- Motion video (canvas + ovoz → WebM/MP4)
function loadImg(url) {
  return new Promise((res) => {
    if (!url) return res(null);
    const im = new Image();
    im.crossOrigin = "anonymous";
    im.onload = () => res(im);
    im.onerror = () => res(null);
    im.src = url;
  });
}
function wrapText(ctx, text, maxW) {
  const words = String(text).split(/\s+/);
  const lines = [];
  let line = "";
  for (const w of words) {
    const t = line ? line + " " + w : w;
    if (ctx.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t;
  }
  if (line) lines.push(line);
  return lines;
}
async function ttsBuffer(ctx, text) {
  try {
    const d = await api("tts", { text: speech.clean(text) });
    const pcm = Uint8Array.from(atob(d.pcm_base64), (c) => c.charCodeAt(0));
    const s = new Int16Array(pcm.buffer, pcm.byteOffset, Math.floor(pcm.byteLength / 2));
    const buf = ctx.createBuffer(1, s.length, d.sample_rate || 24000);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < s.length; i++) ch[i] = s[i] / 32768;
    return buf;
  } catch { return null; }
}

async function motionVideo(deck) {
  const W = 1280, H = 720;
  const status = h("b", {}, "Tayyorlanmoqda…");
  const bar = h("i", { style: { width: "0%" } });
  const canvas = h("canvas", { width: W, height: H, style: { width: "100%", borderRadius: "14px", background: "#000" } });
  const withVoice = h("input", { type: "checkbox", checked: true });
  const startBtn = h("button", { class: "btn primary", type: "button" }, icon("play"), "Render boshlash");
  const m = (await import("./core.js")).modal("Motion video", h("div", { class: "col" }, canvas, h("div", { class: "bar" }, bar), status,
    h("label", { class: "row", style: { fontSize: "14px" } }, h("span", { class: "switch" }, withVoice, h("span", {})), "AI diktor ovozi bilan (har slayd uchun TTS)"),
    h("small", { class: "muted" }, "Video brauzeringizda yig‘iladi: slayd rasmlari sekin kattalashadi (Ken Burns), matn animatsiya bilan chiqadi, ovoz sinxron. Render paytida oynani yopmang.")), [startBtn]);
  m.box.style.width = "min(900px,100%)";

  startBtn.onclick = async () => {
    startBtn.disabled = true;
    const ac = new AudioContext();
    const dest = ac.createMediaStreamDestination();
    const th = deck.theme ?? {};
    const bg = th.bg ?? "#111318", fg = th.fg ?? "#fff", accent = th.accent ?? "#6B86FF";
    status.textContent = "Rasmlar va ovozlar yuklanmoqda…";
    const imgs = await Promise.all(deck.slides.map((s) => loadImg(s.image)));
    const audios = [];
    for (let i = 0; i < deck.slides.length; i++) {
      status.textContent = withVoice.checked ? `Ovoz yozilmoqda: ${i + 1}/${deck.slides.length}` : "Tayyor";
      audios.push(withVoice.checked ? await ttsBuffer(ac, deck.slides[i].narration || deck.slides[i].title) : null);
      bar.style.width = Math.round(((i + 1) / deck.slides.length) * 30) + "%";
    }
    const durs = deck.slides.map((s, i) => Math.max(4, audios[i] ? audios[i].duration + 0.8 : String(s.narration || s.title).split(/\s+/).length / 2.6 + 1.5));
    const total = durs.reduce((a, b) => a + b, 0);
    const ctx = canvas.getContext("2d");
    const stream = new MediaStream([...canvas.captureStream(30).getVideoTracks(), ...dest.stream.getAudioTracks()]);
    const mime = ["video/mp4;codecs=avc1,mp4a", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"].find((t) => MediaRecorder.isTypeSupported(t));
    const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 5_000_000 });
    const chunks = [];
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    recorder.start(500);
    status.textContent = "Render qilinmoqda…";

    const drawFrame = (i, t) => {
      const s = deck.slides[i], im = imgs[i], d = durs[i];
      const p = Math.min(1, t / d);
      ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
      const full = s.layout === "full";
      if (im && s.layout !== "text") {
        const scale = 1 + 0.08 * p;
        const area = full ? { x: 0, y: 0, w: W, h: H } : { x: W / 2, y: 0, w: W / 2, h: H };
        const r = Math.max(area.w / im.width, area.h / im.height) * scale;
        const iw = im.width * r, ih = im.height * r;
        ctx.save(); ctx.beginPath(); ctx.rect(area.x, area.y, area.w, area.h); ctx.clip();
        ctx.globalAlpha = full ? 0.45 : Math.min(1, t / 0.6);
        ctx.drawImage(im, area.x + (area.w - iw) / 2 - 20 * p, area.y + (area.h - ih) / 2, iw, ih);
        ctx.restore(); ctx.globalAlpha = 1;
      }
      const tx = 70, maxW = (full || s.layout === "text" ? W * 0.75 : W / 2) - 110;
      const ease = (x) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);
      const a1 = ease(t / 0.7);
      ctx.globalAlpha = a1; ctx.fillStyle = accent; ctx.font = "600 22px Inter, sans-serif";
      ctx.fillText(i === 0 ? (deck.subtitle ?? "") : String(i).padStart(2, "0"), tx - 30 * (1 - a1), 150);
      ctx.fillStyle = fg; ctx.font = "700 50px 'Space Grotesk', Inter, sans-serif";
      let y = 220;
      for (const line of wrapText(ctx, s.title ?? "", maxW).slice(0, 3)) { ctx.fillText(line, tx - 40 * (1 - a1), y); y += 60; }
      ctx.font = "400 26px Inter, sans-serif";
      y += 16;
      (s.bullets ?? []).slice(0, 5).forEach((b, k) => {
        const a = ease((t - 0.8 - k * 0.45) / 0.5);
        if (a <= 0) return;
        ctx.globalAlpha = a; ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(tx + 6, y - 9, 5, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = fg;
        for (const line of wrapText(ctx, b, maxW - 30).slice(0, 2)) { ctx.fillText(line, tx + 26 + 20 * (1 - a), y); y += 36; }
        y += 10;
      });
      ctx.globalAlpha = 1;
      ctx.fillStyle = accent; ctx.fillRect(0, H - 6, W * ((durs.slice(0, i).reduce((a, b) => a + b, 0) + t) / total), 6);
      // slayd almashinuvi — qorayish
      if (t < 0.25) { ctx.fillStyle = bg; ctx.globalAlpha = 1 - t / 0.25; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1; }
    };

    for (let i = 0; i < deck.slides.length; i++) {
      if (audios[i]) { const src = ac.createBufferSource(); src.buffer = audios[i]; src.connect(dest); src.start(ac.currentTime + 0.3); }
      const t0 = performance.now();
      await new Promise((res) => {
        const tick = () => {
          const t = (performance.now() - t0) / 1000;
          drawFrame(i, t);
          bar.style.width = 30 + Math.round(70 * ((durs.slice(0, i).reduce((a, b) => a + b, 0) + t) / total)) + "%";
          if (t >= durs[i]) res(); else requestAnimationFrame(tick);
        };
        tick();
      });
    }
    recorder.stop();
    await new Promise((r) => (recorder.onstop = r));
    ac.close();
    const blob = new Blob(chunks, { type: mime.split(";")[0] });
    const url = URL.createObjectURL(blob);
    const ext = mime.includes("mp4") ? "mp4" : "webm";
    status.replaceChildren(h("span", {}, `Tayyor! ${Math.round(total)} soniya. `),
      h("a", { class: "btn primary", href: url, download: `${(deck.title || "afeks").replace(/[^\w\s-]/g, "").slice(0, 40) || "afeks"}.${ext}` }, icon("download"), `${ext.toUpperCase()} yuklab olish`));
    canvas.replaceWith(h("video", { src: url, controls: true, style: { width: "100%", borderRadius: "14px" } }));
    // Galereyaga ham saqlaymiz
    try {
      const path = `${state.user.id}/motion-${Date.now()}.${ext}`;
      const { error } = await sb.storage.from("media").upload(path, blob, { contentType: blob.type });
      if (!error) toast("Video saqlandi");
    } catch { /* */ }
  };
}

// Video — 1) Motion video (kod orqali: AI ssenariy + AI rasmlar + ovoz + animatsiya), 2) AI generativ video
import { h, icon, state, sb, toast, api, ago, VOICES } from "./core.js";
import { shell, needCredits } from "./shell.js";
import { renderMotion } from "./motion.js";

const costOf = (k) => Number(state.appSettings.costs?.[k] ?? 0);
const ANIMS = [["zoom-in", "Yaqinlashish"], ["zoom-out", "Uzoqlashish"], ["pan-left", "Chapga suzish"], ["pan-right", "O‘ngga suzish"], ["slide-up", "Pastdan chiqish"], ["split", "Ikkiga bo‘lingan"], ["kinetic", "Kinetik matn"]];
const IDEAS = ["AFEKS Design uchun 30 soniyalik reklama", "Samarqand haqida turistik rolik", "Qahvaxona ochilishi — Instagram Reels", "Sun’iy intellekt nima? 5 sahnada tushuntirish", "Onlayn do‘kon chegirma aksiyasi"];

function seg(options, value, onChange) {
  const el = h("div", { class: "seg", role: "group" });
  const draw = () => el.replaceChildren(...options.map(([v, l]) => h("button", { type: "button", class: v === value ? "on" : "", "aria-pressed": String(v === value), onclick: () => { value = v; draw(); onChange(v); } }, l)));
  draw();
  return el;
}

async function myVideos(box) {
  const { data } = await sb.from("generations").select("id,result_url,prompt,created_at").eq("user_id", state.user.id).eq("kind", "video").eq("status", "ok").not("result_url", "is", null).order("created_at", { ascending: false }).limit(30);
  box.replaceChildren(!data?.length ? h("p", { class: "muted" }, "Hali AI video yo‘q.") : h("div", { class: "gallery" }, data.map((g) => h("div", { class: "item" },
    h("video", { src: g.result_url, controls: true, preload: "metadata", playsinline: true }),
    h("div", { class: "cap2" }, h("span", { class: "grow ell", title: g.prompt }, g.prompt), h("span", {}, ago(g.created_at)), h("a", { href: g.result_url, download: "", target: "_blank", rel: "noopener", "aria-label": "Yuklab olish" }, icon("download")))))));
}

export async function videoStudio() {
  const view = shell("video", "Video");
  const wrap = h("div", { class: "wrap wide" });
  view.append(wrap);
  let tab = sessionStorage.getItem("afeks-video-tab") ?? "motion";
  const body = h("div", {});
  const tabs = h("div", { class: "seg big" });
  const drawTabs = () => tabs.replaceChildren(...[["motion", "Motion video (kod + rasm + ovoz)"], ["ai", "AI generativ video"]].map(([v, l]) =>
    h("button", { type: "button", class: v === tab ? "on" : "", onclick: () => { tab = v; sessionStorage.setItem("afeks-video-tab", v); drawTabs(); draw(); } }, l)));
  const draw = () => { body.innerHTML = ""; (tab === "motion" ? motionTab : aiTab)(body); };
  wrap.append(h("div", { class: "gamma-hero" }, h("h1", {}, "Video yarating"), h("p", { class: "muted" }, "Motion video: AI ssenariy yozadi, har sahnaga rasm chizadi, diktor o‘qiydi va brauzer kod orqali animatsiyani yig‘adi."), tabs), body);
  drawTabs(); draw();
}

// ---------------------------------------------------------------- MOTION
function motionTab(root) {
  const opts = { scenes: 6, aspect: "16:9", language: "o‘zbek (lotin)", style: "zamonaviy, dinamik", voice: state.settings.voice ?? "Kore", withVoice: true, mode: "image", ask: true };
  const topic = h("textarea", { class: "gamma-input", rows: "2", placeholder: "Video nima haqida? Masalan: yangi qahvaxona ochilishi uchun 30 soniyalik Reels" });
  topic.value = sessionStorage.getItem("afeks-video-topic") ?? "";
  sessionStorage.removeItem("afeks-video-topic");
  const work = h("div", {});
  const btn = h("button", { class: "btn primary", type: "submit" }, icon("bolt"), `Ssenariy yozish · ${costOf("motion")} kredit`);
  const voiceSel = h("select", { class: "pill-sel", "aria-label": "Ovoz", onchange: (e) => (opts.voice = e.target.value) }, VOICES.map(([v, l]) => h("option", { value: v, selected: v === opts.voice }, l)));
  sb.from("voices").select("id,name").eq("user_id", state.user.id).then(({ data }) => (data ?? []).forEach((v) => voiceSel.append(h("option", { value: "clone:" + v.id, selected: opts.voice === "clone:" + v.id }, "🎙 " + v.name + " (klon)"))));

  const form = h("form", { class: "gamma-box", onsubmit: async (e) => {
    e.preventDefault();
    if (!topic.value.trim()) return topic.focus();
    btn.disabled = true;
    try {
      let answers = [];
      if (opts.ask) {
        work.replaceChildren(h("div", { class: "loading-box" }, h("div", { class: "spinner" }), h("span", {}, "Bir nechta savol tayyorlanmoqda…")));
        const { questions } = await api("video-questions", { prompt: topic.value }).catch(() => ({ questions: [] }));
        if (questions?.length) { answers = await askQuestions(work, questions); if (!answers) { work.replaceChildren(); return; } }
      }
      work.replaceChildren(h("div", { class: "loading-box" }, h("div", { class: "spinner" }), h("span", {}, "Ssenariy yozilmoqda…")));
      const d = await api("motion-script", { prompt: topic.value, scenes: opts.scenes, aspect: opts.aspect, language: opts.language, style: opts.style, mode: opts.mode, answers });
      storyboard(work, d.script, opts);
    } catch (er) { work.replaceChildren(h("div", { class: "notice bad" }, er.message)); needCredits(er); }
    finally { btn.disabled = false; }
  } }, topic,
    h("div", { class: "row", style: { gap: "8px" } },
      h("div", { class: "seg" }, ...(() => { const b = [["image", "Rasmli"], ["text", "Matnli (kinetik)"]].map(([v, l]) => h("button", { type: "button", class: v === opts.mode ? "on" : "", onclick: (e) => { opts.mode = v; b.forEach((x) => x.classList.remove("on")); e.currentTarget.classList.add("on"); } }, l)); return b; })()),
      h("label", { class: "tool-toggle on", title: "Boshlashdan oldin AI aniqlashtiruvchi savollar beradi", onclick: (e) => { e.preventDefault(); opts.ask = !opts.ask; e.currentTarget.classList.toggle("on", opts.ask); } }, h("span", {}, "Savollar")),
      h("select", { class: "pill-sel", "aria-label": "Sahnalar", onchange: (e) => (opts.scenes = +e.target.value) }, [4, 5, 6, 8, 10].map((n) => h("option", { value: n, selected: n === opts.scenes }, `${n} sahna`))),
      h("select", { class: "pill-sel", "aria-label": "Format", onchange: (e) => (opts.aspect = e.target.value) }, [["16:9", "16:9 YouTube"], ["9:16", "9:16 Reels/TikTok"], ["1:1", "1:1 Post"]].map(([v, l]) => h("option", { value: v }, l))),
      h("select", { class: "pill-sel", "aria-label": "Til", onchange: (e) => (opts.language = e.target.value) }, ["o‘zbek (lotin)", "o‘zbek (kirill)", "rus", "ingliz"].map((l) => h("option", {}, l))),
      h("select", { class: "pill-sel", "aria-label": "Uslub", onchange: (e) => (opts.style = e.target.value) }, ["zamonaviy, dinamik", "kinematik, dramatik", "minimal, toza", "yorqin, quvnoq", "korporativ, ishonchli", "hashamatli, oltin"].map((l) => h("option", {}, l))),
      voiceSel, h("span", { class: "spacer" }), btn));
  root.append(form, h("div", { class: "quick" }, IDEAS.map((t) => h("button", { type: "button", class: "chip", onclick: () => { topic.value = t; topic.focus(); } }, t))), work);
}

/** Claude kabi: boshlashdan oldin 3 ta aniqlashtiruvchi savol (variantlar + o'z javobi). */
function askQuestions(root, questions) {
  return new Promise((res) => {
    const ans = questions.map(() => "");
    const cards = questions.map((q, i) => {
      const custom = h("input", { class: "input sm", placeholder: "Yoki o‘zingiz yozing…", oninput: (e) => { ans[i] = e.target.value; chips.forEach((c) => c.classList.remove("on")); } });
      const chips = (q.options ?? []).map((o) => h("button", { type: "button", class: "chip", onclick: (e) => { ans[i] = o; custom.value = ""; chips.forEach((c) => c.classList.remove("on")); e.currentTarget.classList.add("on"); } }, o));
      return h("div", { class: "q-card" }, h("b", {}, `${i + 1}. ${q.q}`), h("div", { class: "row", style: { gap: "6px" } }, chips), custom);
    });
    root.replaceChildren(h("div", { class: "card col q-wrap" },
      h("div", { class: "row" }, h("b", { class: "grow", style: { fontSize: "17px" } }, "Bir nechta savol — video aynan siz xohlagandek chiqishi uchun"), h("small", { class: "muted" }, "ixtiyoriy")),
      ...cards,
      h("div", { class: "row" }, h("button", { class: "btn ghost", type: "button", onclick: () => res(null) }, "Bekor qilish"), h("span", { class: "spacer" }),
        h("button", { class: "btn", type: "button", onclick: () => res([]) }, "O‘tkazib yuborish"),
        h("button", { class: "btn primary", type: "button", onclick: () => res(questions.map((q, i) => ({ q: q.q, a: ans[i] })).filter((x) => x.a)) }, icon("bolt"), "Davom etish"))));
  });
}

function storyboard(root, script, opts) {
  const scenes = script.scenes ?? [];
  const theme = { bg: script.theme?.bg ?? "#0B0F0D", fg: script.theme?.fg ?? "#FFFFFF", accent: script.theme?.accent ?? "#2BD563", font: "Lexend" };
  const asp = opts.aspect.replace(":", "/");
  const grid = h("div", { class: "story-grid" + (opts.aspect === "9:16" ? " tall" : "") });
  let pending = 0;
  const renderBtn = h("button", { class: "btn primary lg", type: "button", disabled: true }, icon("play"), "Videoni yig‘ish");
  const status = h("small", { class: "muted" });
  const upd = () => { renderBtn.disabled = pending > 0; status.textContent = pending ? `Rasmlar chizilmoqda… (${pending} qoldi)` : "Hammasi tayyor — matnlarni tahrirlashingiz mumkin, keyin “Videoni yig‘ish” ni bosing."; };

  const fetchImg = async (s, card) => {
    pending++; upd();
    card.querySelector(".sc-img").classList.add("loading");
    try {
      const d = await api("scene-image", { prompt: `${s.image_prompt || s.title}, ${opts.style}, cinematic, no text`, aspect: opts.aspect });
      s.image = d.url;
      const im = card.querySelector(".sc-img"); im.style.backgroundImage = `url("${d.url}")`; im.classList.remove("loading");
    } catch (e) { needCredits(e); card.querySelector(".sc-img").classList.remove("loading"); }
    finally { pending--; upd(); }
  };
  const field = (s, k, tag = "input") => {
    const el = h(tag, { class: tag === "textarea" ? "textarea sm" : "input sm", rows: "2", oninput: (e) => (s[k] = e.target.value) });
    el.value = s[k] ?? "";
    return el;
  };
  const queue = [];
  const textMode = opts.mode === "text";
  const VIS = [["kinetic", "Kinetik so‘zlar"], ["split-words", "Rangli so‘zlar"], ["counter", "Raqam sanagich"], ["list", "Ro‘yxat"], ["quote", "Iqtibos"], ["logo", "Brend"], ["wave", "To‘lqin"]];
  if (textMode) {
    scenes.forEach((s, i) => {
      s.visual = VIS.some(([v]) => v === s.visual) ? s.visual : VIS[i % VIS.length][0];
      grid.append(h("div", { class: "scene-card" },
        h("div", { class: "sc-img text-prev", style: { aspectRatio: asp, background: `radial-gradient(circle at 30% 30%, ${theme.accent}55, transparent 60%), ${theme.bg}`, color: theme.fg } }, h("span", { class: "sc-n" }, String(i + 1)), h("b", {}, s.number || s.title)),
        h("label", { class: "field sm" }, "Sarlavha", field(s, "title")),
        h("label", { class: "field sm" }, "Matn", field(s, "text")),
        s.visual === "counter" ? h("label", { class: "field sm" }, "Raqam", field(s, "number")) : null,
        h("label", { class: "field sm" }, "Diktor", field(s, "narration", "textarea")),
        h("select", { class: "select sm", "aria-label": "Ko‘rinish", onchange: (e) => (s.visual = e.target.value) }, VIS.map(([v, l]) => h("option", { value: v, selected: v === s.visual }, l)))));
    });
  }
  if (!textMode) scenes.forEach((s, i) => {
    s.animation = ANIMS.some(([a]) => a === s.animation) ? s.animation : "zoom-in";
    const upload = h("input", { type: "file", accept: "image/*", class: "hidden", onchange: async (e) => {
      const f = e.target.files[0]; if (!f) return;
      const path = `${state.user.id}/scene-${Date.now()}.${f.name.split(".").pop()}`;
      const { error } = await sb.storage.from("media").upload(path, f, { contentType: f.type });
      if (error) return toast("Yuklanmadi: " + error.message, "bad");
      s.image = sb.storage.from("media").getPublicUrl(path).data.publicUrl;
      card.querySelector(".sc-img").style.backgroundImage = `url("${s.image}")`;
    } });
    const card = h("div", { class: "scene-card" },
      h("div", { class: "sc-img", style: { aspectRatio: asp } }, h("span", { class: "sc-n" }, String(i + 1)),
        h("div", { class: "sc-acts" },
          h("button", { class: "icon-btn sm", type: "button", title: "Qayta chizish", "aria-label": "Rasmni qayta chizish", onclick: () => fetchImg(s, card) }, icon("refresh")),
          h("button", { class: "icon-btn sm", type: "button", title: "O‘z rasmingiz", "aria-label": "O‘z rasmingizni yuklash", onclick: () => upload.click() }, icon("clip")), upload)),
      h("label", { class: "field sm" }, "Sarlavha", field(s, "title")),
      h("label", { class: "field sm" }, "Ekrandagi matn", field(s, "text")),
      h("label", { class: "field sm" }, "Diktor", field(s, "narration", "textarea")),
      h("select", { class: "select sm", "aria-label": "Animatsiya", onchange: (e) => (s.animation = e.target.value) }, ANIMS.map(([v, l]) => h("option", { value: v, selected: v === s.animation }, l))));
    grid.append(card);
    queue.push(() => fetchImg(s, card));
  });
  if (textMode) { renderBtn.disabled = false; }
  // 3 tadan parallel
  if (!textMode) (async () => { const run = async () => { while (queue.length) await queue.shift()(); }; await Promise.all([run(), run(), run()]); })();

  const canvas = h("canvas", { class: "motion-canvas", style: { aspectRatio: asp } });
  const bar = h("i", { style: { width: "0%" } });
  const rstat = h("b", {});
  const result = h("div", { class: "col" });
  renderBtn.onclick = async () => {
    renderBtn.disabled = true;
    result.replaceChildren(canvas, h("div", { class: "bar" }, bar), rstat);
    canvas.scrollIntoView({ behavior: "smooth", block: "center" });
    try {
      const r = await renderMotion({ scenes, theme, aspect: opts.aspect, withVoice: opts.withVoice, voice: opts.voice, canvas, onProgress: (p, l) => { bar.style.width = Math.round(p * 100) + "%"; rstat.textContent = l; } });
      const name = `${(script.title || "afeks-video").replace(/[^\w\s-]/g, "").trim().slice(0, 40) || "afeks-video"}.${r.ext}`;
      result.replaceChildren(h("video", { src: r.url, controls: true, autoplay: true, playsinline: true, class: "motion-canvas", style: { aspectRatio: asp } }),
        h("div", { class: "row" }, h("a", { class: "btn primary", href: r.url, download: name }, icon("download"), `${r.ext.toUpperCase()} yuklab olish`), h("small", { class: "muted" }, `${Math.round(r.duration)} soniya · ${opts.aspect}`)));
    } catch (e) { rstat.textContent = "Xato: " + e.message; }
    finally { renderBtn.disabled = false; }
  };
  const voiceTog = h("input", { type: "checkbox", checked: opts.withVoice, onchange: (e) => (opts.withVoice = e.target.checked) });
  root.replaceChildren(
    h("div", { class: "row", style: { margin: "26px 0 12px" } }, h("h2", { class: "sec-title", style: { margin: 0 } }, script.title ?? "Ssenariy"), h("span", { class: "spacer" }),
      h("label", { class: "row", style: { fontSize: "14px" } }, h("span", { class: "switch" }, voiceTog, h("span", {})), "Diktor ovozi"), renderBtn),
    status, grid, result);
  upd();
}

// ---------------------------------------------------------------- AI generativ video
function aiTab(root) {
  const opts = { duration: 5, aspect: "16:9", image_url: "" };
  const prompt = h("textarea", { class: "gamma-input", rows: "2", placeholder: "Masalan: Registon ustida dron uchmoqda, quyosh botishi, sekin kamera" });
  const out = h("div", {});
  const gal = h("div", {});
  const imgName = h("small", { class: "muted" });
  const btn = h("button", { class: "btn primary", type: "submit" }, icon("video"), `Yaratish · ${costOf("video")} kredit`);
  const upload = h("input", { type: "file", accept: "image/*", class: "hidden", onchange: async (e) => {
    const f = e.target.files[0]; if (!f) return;
    const path = `${state.user.id}/upload-${Date.now()}.${f.name.split(".").pop()}`;
    const { error } = await sb.storage.from("media").upload(path, f, { contentType: f.type });
    if (error) return toast("Yuklanmadi: " + error.message, "bad");
    opts.image_url = sb.storage.from("media").getPublicUrl(path).data.publicUrl;
    imgName.textContent = "Rasm: " + f.name;
  } });
  root.append(h("form", { class: "gamma-box", onsubmit: async (e) => {
    e.preventDefault();
    if (!prompt.value.trim()) return prompt.focus();
    btn.disabled = true;
    out.replaceChildren(h("div", { class: "loading-box" }, h("div", { class: "spinner" }), h("span", {}, "Video yaratilmoqda… 30 soniyadan 2 daqiqagacha. Sahifani yopmang.")));
    try {
      const d = await api("video", { prompt: prompt.value, duration: opts.duration, aspect: opts.aspect, image_url: opts.image_url || null });
      out.replaceChildren(h("div", { class: "col" }, h("video", { src: d.url, controls: true, autoplay: true, playsinline: true, style: { width: "100%", maxWidth: "820px", borderRadius: "16px" } }),
        h("a", { class: "btn", href: d.url, download: "", target: "_blank", rel: "noopener" }, icon("download"), "Yuklab olish")));
      myVideos(gal);
    } catch (er) {
      out.replaceChildren(h("div", { class: "notice bad" }, er.message, h("br"), "Generativ video serverlari band bo‘lsa, Motion video har doim ishlaydi."));
      needCredits(er);
    } finally { btn.disabled = false; }
  } }, prompt,
    h("div", { class: "row", style: { gap: "10px" } },
      seg([[5, "5 s"], [8, "8 s"], [10, "10 s"]], opts.duration, (v) => (opts.duration = v)),
      seg([["16:9", "16:9"], ["9:16", "9:16"], ["1:1", "1:1"]], opts.aspect, (v) => (opts.aspect = v)),
      h("button", { class: "btn ghost", type: "button", onclick: () => upload.click() }, icon("clip"), "Rasmni jonlantirish"), upload, imgName,
      h("span", { class: "spacer" }), btn)),
    out, h("h2", { class: "sec-title" }, "Mening videolarim"), gal);
  myVideos(gal);
}

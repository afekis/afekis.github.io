// Video — 1) Motion video (kod orqali: AI ssenariy + AI rasmlar + ovoz + animatsiya), 2) AI generativ video
import { h, icon, state, sb, toast, api, ago, VOICES, myUsage, usageOf, leftOf, planOf, fmtLocal } from "./core.js";
import { shell, needCredits } from "./shell.js";
import { renderMotion, narrationTrack } from "./motion.js";

/** Radio semantikasi bilan segment tanlov (B18): klaviatura ← → bilan ham ishlaydi. */
function radios(label, options, value, onChange) {
  const el = h("div", { class: "seg", role: "radiogroup", "aria-label": label });
  const draw = () => el.replaceChildren(...options.map(([v, l, dis]) => h("button", { type: "button", role: "radio", "aria-checked": String(v === value), tabindex: v === value ? "0" : "-1", disabled: !!dis, title: dis || "", class: v === value ? "on" : "",
    onclick: () => { value = v; draw(); onChange(v); },
    onkeydown: (e) => { const en = options.filter((o) => !o[2]); const i = en.findIndex((o) => o[0] === value); if (e.key === "ArrowRight" || e.key === "ArrowDown") { e.preventDefault(); value = en[(i + 1) % en.length][0]; } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") { e.preventDefault(); value = en[(i - 1 + en.length) % en.length][0]; } else return; draw(); onChange(value); el.querySelector('[aria-checked="true"]')?.focus(); } },
    l, dis ? h("span", { class: "lock-mini" }, " 🔒") : null)));
  draw();
  return el;
}
async function limitLine(feature, need) {
  try {
    const st = usageOf(await myUsage(), feature);
    if (!st) return "";
    if (st.admin) return `Sarflanadi: ${need} ${st.unit} (admin — cheklanmagan)`;
    return `Sarflanadi: ${need} ${st.unit}. Qoldi: 6 soatda ${Math.max(0, st.h6 - st.used_h6)}, 7 kunda ${Math.max(0, st.d7 - st.used_d7)} ${st.unit}.`;
  } catch { return ""; }
}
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
  const desc = h("p", { class: "muted", "aria-live": "polite" });
  const DESC = {
    motion: "Motion video: AI ssenariy yozadi, har sahnaga rasm chizadi (yoki faqat matnli animatsiya), diktor o‘qiydi va brauzer kod orqali aynan tanlangan davomiylikdagi videoni yig‘adi. Limit birligi — video soniyasi.",
    ai: "AI generativ video: harakatni model (Wan 2.2) yaratadi. Avval storyboard tuziladi, siz tasdiqlaysiz, keyin 5 soniyalik kadrlar ketma-ket yaratiladi — har keyingisi oldingisining oxirgi kadridan davom etadi — va tanlangan uzunlikda montaj qilinadi. Limit birligi — video soniyasi.",
  };
  const draw2 = draw;
  const drawAll = () => { desc.textContent = DESC[tab]; draw2(); };
  tabs.addEventListener("click", () => setTimeout(() => (desc.textContent = DESC[tab]), 0));
  wrap.append(h("div", { class: "gamma-hero" }, h("h1", {}, "Video yarating"), desc, tabs), body);
  drawTabs(); drawAll();
}

// ---------------------------------------------------------------- MOTION
function motionTab(root) {
  const opts = { duration: 30, aspect: "16:9", language: "o‘zbek (lotin)", style: "zamonaviy, dinamik", voice: state.settings.voice ?? "Kore", withVoice: true, mode: "image", ask: true };
  const topic = h("textarea", { class: "gamma-input", rows: "2", placeholder: "Video nima haqida? Masalan: yangi qahvaxona ochilishi uchun 30 soniyalik Reels" });
  topic.value = sessionStorage.getItem("afeks-video-topic") ?? "";
  sessionStorage.removeItem("afeks-video-topic");
  if (sessionStorage.getItem("afeks-motion-mode") === "text") { opts.mode = "text"; sessionStorage.removeItem("afeks-motion-mode"); }
  const work = h("div", {});
  const btn = h("button", { class: "btn primary", type: "submit" }, icon("bolt"), "Ssenariy yozish");
  const lim = h("small", { class: "muted" });
  const updLim = async () => (lim.textContent = await limitLine("motion", opts.duration));
  updLim();
  const voiceSel = h("select", { class: "pill-sel", "aria-label": "Ovoz", onchange: (e) => (opts.voice = e.target.value) }, VOICES.map(([v, l]) => h("option", { value: v, selected: v === opts.voice }, l)));
  if ((!!state.appSettings.clone_cloud || String(state.appSettings.clone_url ?? "").trim() || String(state.appSettings.voicestudio_url ?? "").trim())) sb.from("voices").select("id,name").eq("user_id", state.user.id).then(({ data }) => (data ?? []).forEach((v) => voiceSel.append(h("option", { value: "clone:" + v.id, selected: opts.voice === "clone:" + v.id }, "🎙 " + v.name + " (klon)"))));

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
      const scenes = Math.min(12, Math.max(4, Math.round(opts.duration / 5)));
      const d = await api("motion-script", { prompt: topic.value, scenes, duration: opts.duration, aspect: opts.aspect, language: opts.language, style: opts.style, mode: opts.mode, answers, idem: crypto.randomUUID?.() });
      storyboard(work, d.script, opts);
    } catch (er) { work.replaceChildren(h("div", { class: "notice bad" }, er.message)); needCredits(er); }
    finally { btn.disabled = false; }
  } }, topic,
    h("div", { class: "row", style: { gap: "8px" } },
      h("div", { class: "seg" }, ...(() => { const b = [["image", "Rasmli"], ["text", "Matnli (kinetik)"]].map(([v, l]) => h("button", { type: "button", class: v === opts.mode ? "on" : "", onclick: (e) => { opts.mode = v; b.forEach((x) => x.classList.remove("on")); e.currentTarget.classList.add("on"); } }, l)); return b; })()),
      h("label", { class: "tool-toggle on", title: "Boshlashdan oldin AI aniqlashtiruvchi savollar beradi", onclick: (e) => { e.preventDefault(); opts.ask = !opts.ask; e.currentTarget.classList.toggle("on", opts.ask); } }, h("span", {}, "Savollar")),
      h("select", { class: "pill-sel", "aria-label": "Davomiylik", onchange: (e) => { opts.duration = +e.target.value; updLim(); } }, [[20, "20 soniya"], [30, "30 soniya"], [60, "1 daqiqa"], [90, "1,5 daqiqa"]].map(([v, l]) => h("option", { value: v, selected: v === opts.duration }, l))),
      h("select", { class: "pill-sel", "aria-label": "Format", onchange: (e) => (opts.aspect = e.target.value) }, [["16:9", "16:9 YouTube"], ["9:16", "9:16 Reels/TikTok"], ["1:1", "1:1 Post"]].map(([v, l]) => h("option", { value: v }, l))),
      h("select", { class: "pill-sel", "aria-label": "Til", onchange: (e) => (opts.language = e.target.value) }, ["o‘zbek (lotin)", "o‘zbek (kirill)", "rus", "ingliz"].map((l) => h("option", {}, l))),
      h("select", { class: "pill-sel", "aria-label": "Uslub", onchange: (e) => (opts.style = e.target.value) }, ["zamonaviy, dinamik", "kinematik, dramatik", "minimal, toza", "yorqin, quvnoq", "korporativ, ishonchli", "hashamatli, oltin"].map((l) => h("option", {}, l))),
      voiceSel, h("span", { class: "spacer" }), btn), lim);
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
  let pending = 0, imgDown = false;
  const renderBtn = h("button", { class: "btn primary lg", type: "button", disabled: true }, icon("play"), "Videoni yig‘ish");
  const status = h("small", { class: "muted" });
  const upd = () => { renderBtn.disabled = pending > 0; status.textContent = pending ? `Rasmlar chizilmoqda… (${pending} qoldi)` : imgDown ? "Rasm xizmatlari hozir band — rasmi yo‘q sahnalar matnli animatsiya bilan chiqadi. Xohlasangiz o‘z rasmingizni yuklang, keyin “Videoni yig‘ish” ni bosing." : "Hammasi tayyor — matnlarni tahrirlashingiz mumkin, keyin “Videoni yig‘ish” ni bosing."; };

  const fetchImg = async (s, card) => {
    pending++; upd();
    card.querySelector(".sc-img").classList.add("loading");
    try {
      // Avval internetdan real foto (tez, GPU kvotasiga bog'liq emas), topilmasa AI chizadi
      const q = s.image_query || String(s.image_prompt || s.title || "").split(/[,.;]/)[0].split(/\s+/).slice(0, 6).join(" ");
      const d = await api("scene-image", { query: opts.imgSource === "ai" ? "" : q, prompt: `${s.image_prompt || s.title}, ${opts.style}, cinematic, no text`, aspect: opts.aspect, exclude: scenes.map((x) => x.imageOrigin).filter(Boolean) });
      s.imageOrigin = d.origin ?? null; s.credit = d.credit ?? null;
      s.image = d.url;
      const im = card.querySelector(".sc-img"); im.style.backgroundImage = `url("${d.url}")`; im.classList.remove("loading");
    } catch (e) {
      card.querySelector(".sc-img").classList.remove("loading");
      card.querySelector(".sc-img").classList.add("noimg");
      if (["limit_h6", "limit_d7", "plan"].includes(e.code)) needCredits(e);
      else if (!imgDown) {
        imgDown = true;
        queue.length = 0; // qolgan rasmlarni kutmaymiz
      }
    }
    finally { pending--; upd(); }
  };
  const field = (s, k, tag = "input") => {
    const el = h(tag, { class: tag === "textarea" ? "textarea sm" : "input sm", rows: "2", oninput: (e) => (s[k] = e.target.value) });
    el.value = s[k] ?? "";
    return el;
  };
  const queue = [];
  const textMode = opts.mode === "text";
  const VIS = [["kinetic", "Kinetik so‘zlar"], ["chart", "Diagramma"], ["split-words", "Rangli so‘zlar"], ["counter", "Raqam sanagich"], ["list", "Ro‘yxat"], ["quote", "Iqtibos"], ["logo", "Brend"], ["wave", "To‘lqin"]];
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
  // 2 tadan parallel (bepul GPU navbati band bo‘lib qolmasin)
  if (!textMode) (async () => { const run = async () => { while (queue.length) await queue.shift()(); }; await Promise.all([run(), run()]); })();

  const canvas = h("canvas", { class: "motion-canvas", style: { aspectRatio: asp } });
  const bar = h("i", { style: { width: "0%" } });
  const rstat = h("b", {});
  const result = h("div", { class: "col" });
  const ENG = [["browser", "Brauzer", "Tez, shu yerning o‘zida"], ["remotion", "Remotion", "React animatsiyalar, silliq matn"], ["blender", "Blender 3D", "Hajmli 3D sarlavhalar, kamera"], ["python", "Python", "Diagramma va infografika"]];
  let engine = "browser";
  const engHint = h("small", { class: "muted" });
  const engSel = h("div", { class: "seg", role: "radiogroup", "aria-label": "Render dvigateli" });
  const drawEng = (avail) => engSel.replaceChildren(...ENG.map(([v, l, d]) => {
    const ok = v === "browser" || avail.includes(v);
    return h("button", { type: "button", role: "radio", "aria-checked": String(engine === v), class: "seg-btn" + (engine === v ? " on" : ""), disabled: !ok, title: ok ? d : "Render serveri ulanmagan",
      onclick: () => { engine = v; drawEng(avail); engHint.textContent = d; } }, l, ok ? null : h("span", { class: "lock-mini" }, " 🔒"));
  }));
  drawEng([]);
  api("render-health", {}).then((r) => { drawEng(r.engines ?? []); if (!r.ok) engHint.textContent = "Remotion, Blender va Python render serveri hozir ulanmagan — brauzerda yig‘iladi."; }).catch(() => {});

  const serverRender = async () => {
    const durs = scenes.map((x) => Number(x.duration) > 0 ? Number(x.duration) : Math.max(3, String(x.narration || x.text || x.title || "").split(/\s+/).length / 2.3 + 1.2));
    const spec = { title: script.title ?? "", aspect: opts.aspect, fps: 30, theme, brand: "AFEKS Design",
      scenes: scenes.map((x, i) => ({ visual: x.visual, title: x.title, text: x.text, number: x.number, image: x.image, animation: x.animation, chart: x.chart, narration: x.narration, duration: durs[i] })) };
    if (opts.withVoice) {
      const nt = await narrationTrack({ scenes: spec.scenes, voice: opts.voice, onProgress: (p, l) => { bar.style.width = Math.round(p * 15) + "%"; rstat.textContent = l; } });
      if (nt.durations) spec.scenes.forEach((x, i) => (x.duration = nt.durations[i]));
      if (nt.blob) {
        const path = `${state.user.id}/narration/${Date.now()}.wav`;
        const { error } = await sb.storage.from("media").upload(path, nt.blob, { contentType: "audio/wav" });
        if (!error) spec.audio_url = sb.storage.from("media").getPublicUrl(path).data.publicUrl;
      }
      if (nt.missed) toast(`${nt.missed} ta sahnaga diktor ovozi tayyorlanmadi — ular ovozsiz chiqadi.`);
    }
    rstat.textContent = "Serverga yuborilmoqda…";
    const st = await api("render-start", { engine, spec });
    const name = ENG.find(([v]) => v === engine)[1];
    for (;;) {
      await new Promise((r) => setTimeout(r, 4000));
      const r = await api("render-status", { job_id: st.job_id });
      if (r.status === "done") return { url: r.url, ext: "mp4", duration: spec.scenes.reduce((a, x) => a + x.duration, 0) };
      if (r.status === "error") throw Object.assign(new Error(r.error || "Render xatosi"), { stage: "render" });
      const p = Number(r.progress) || 0;
      bar.style.width = Math.round(15 + p * 85) + "%";
      rstat.textContent = r.position > 1 ? `${name}: navbatda ${r.position}-o‘rindasiz…` : `${name} render qilmoqda… ${Math.round(p * 100)}%`;
    }
  };

  renderBtn.onclick = async () => {
    renderBtn.disabled = true;
    if (engine !== "browser") {
      result.replaceChildren(h("div", { class: "bar" }, bar), rstat);
      bar.style.width = "2%";
      try {
        const r = await serverRender();
        const nm = `${(script.title || "afeks-video").replace(/[^\w\s-]/g, "").trim().slice(0, 40) || "afeks-video"}.mp4`;
        result.replaceChildren(h("video", { src: r.url, controls: true, autoplay: true, playsinline: true, class: "motion-canvas", style: { aspectRatio: asp } }),
          h("div", { class: "row" }, h("a", { class: "btn primary", href: r.url, download: nm, target: "_blank", rel: "noopener" }, icon("download"), "MP4 yuklab olish"), h("small", { class: "muted" }, `${r.duration.toFixed(1)} soniya · ${opts.aspect} · ${ENG.find(([v]) => v === engine)[1]}`)));
      } catch (e) {
        if (["limit_h6", "limit_d7", "plan"].includes(e?.code)) needCredits(e); else result.replaceChildren(h("div", { class: "retry-box" }, h("span", {}, e.message), h("button", { class: "btn", type: "button", onclick: () => renderBtn.click() }, "Qayta urinish"), h("button", { class: "btn ghost", type: "button", onclick: () => { engine = "browser"; drawEng([]); renderBtn.click(); } }, "Brauzerda yig‘ish")));
      } finally { renderBtn.disabled = false; }
      return;
    }
    result.replaceChildren(canvas, h("div", { class: "bar" }, bar), rstat);
    canvas.scrollIntoView({ behavior: "smooth", block: "center" });
    try {
      const r = await renderMotion({ scenes, theme, aspect: opts.aspect, withVoice: opts.withVoice, voice: opts.voice, canvas, onProgress: (p, l) => { bar.style.width = Math.round(p * 100) + "%"; rstat.textContent = l; } });
      const name = `${(script.title || "afeks-video").replace(/[^\w\s-]/g, "").trim().slice(0, 40) || "afeks-video"}.${r.ext}`;
      result.replaceChildren(h("video", { src: r.url, controls: true, autoplay: true, playsinline: true, class: "motion-canvas", style: { aspectRatio: asp } }),
        h("div", { class: "row" }, h("a", { class: "btn primary", href: r.url, download: name }, icon("download"), `${r.ext.toUpperCase()} yuklab olish`), h("small", { class: "muted" }, `${r.duration.toFixed(1)} soniya (tanlangan: ${opts.duration} s) · ${opts.aspect}`)),
        r.voiceNote ? h("small", { class: "muted" }, r.voiceNote) : null);
    } catch (e) { rstat.textContent = "Xato: " + e.message; }
    finally { renderBtn.disabled = false; }
  };
  const voiceTog = h("input", { type: "checkbox", checked: opts.withVoice, onchange: (e) => (opts.withVoice = e.target.checked) });
  root.replaceChildren(
    h("div", { class: "row", style: { margin: "26px 0 12px" } }, h("h2", { class: "sec-title", style: { margin: 0 } }, script.title ?? "Ssenariy"), h("span", { class: "spacer" }),
      h("label", { class: "row", style: { fontSize: "14px" } }, h("span", { class: "switch" }, voiceTog, h("span", {})), "Diktor ovozi"), renderBtn),
    h("div", { class: "row", style: { gap: "10px", margin: "4px 0 12px", flexWrap: "wrap" } }, h("b", { style: { fontSize: "14px" } }, "Render:"), engSel, engHint),
    status, grid, result);
  upd();
}

// ---------------------------------------------------------------- AI generativ video (TZ-08): storyboard → kadrlar → aniq montaj
const MAXV = { free: 10, pro: 30, ultra: 60 };
const JOBKEY = "afeks-video-job";

const withTimeout = (p, ms, msg) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(msg)), ms))]);
async function lastFrame(url) {
  const v = document.createElement("video");
  v.crossOrigin = "anonymous"; v.muted = true; v.playsInline = true; v.preload = "auto";
  v.style.cssText = "position:fixed;width:2px;height:2px;opacity:0;pointer-events:none;left:-10px;top:-10px";
  document.body.append(v);
  try {
    v.src = url;
    v.load();
    await withTimeout(new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error("klip yuklanmadi")); }), 20000, "klip yuklanmadi");
    await withTimeout(new Promise((res) => { v.onseeked = res; v.currentTime = Math.max(0, (v.duration || 5) - 0.08); }), 15000, "kadrga o‘tib bo‘lmadi");
    return await frameToUrl(v);
  } finally { v.remove(); }
}
async function frameToUrl(v) {
  const c = h("canvas", { width: v.videoWidth, height: v.videoHeight });
  c.getContext("2d").drawImage(v, 0, 0);
  const blob = await new Promise((res) => c.toBlob(res, "image/jpeg", 0.92));
  if (!blob) throw new Error("kadr olinmadi");
  const path = `${state.user.id}/video_frames/${Date.now()}.jpg`;
  const { error } = await sb.storage.from("media").upload(path, blob, { contentType: "image/jpeg" });
  if (error) throw new Error("Kadr saqlanmadi: " + error.message);
  return sb.storage.from("media").getPublicUrl(path).data.publicUrl;
}

/** Kliplarni ketma-ket canvasga chizib, aynan total soniyalik fayl yozadi (±0,1 s). */
async function stitch(clips, slot, aspect, onProgress, audioBlob = null) {
  const [W, H] = aspect === "9:16" ? [720, 1280] : aspect === "1:1" ? [960, 960] : [1280, 720];
  const c = h("canvas", { width: W, height: H });
  const ctx = c.getContext("2d");
  const stream = c.captureStream(30);
  // Diktor ovozi (ixtiyoriy): WAV ni video bilan bir vaqtda ijro etib, yozuvga qo'shamiz
  let ac = null, src = null;
  if (audioBlob) {
    ac = new AudioContext();
    const buf = await ac.decodeAudioData(await audioBlob.arrayBuffer());
    const dest = ac.createMediaStreamDestination();
    src = ac.createBufferSource(); src.buffer = buf; src.connect(dest);
    dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
  }
  const mime = (audioBlob ? ["video/mp4;codecs=avc1,mp4a.40.2", "video/webm;codecs=vp9,opus", "video/webm"] : ["video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm"]).find((t) => MediaRecorder.isTypeSupported(t));
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 7_000_000, audioBitsPerSecond: 160_000 });
  const chunks = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const vids = await Promise.all(clips.map((u) => new Promise((res, rej) => { const v = h("video", { crossOrigin: "anonymous", muted: true, playsInline: true, preload: "auto" }); v.src = u; v.oncanplaythrough = () => res(v); v.onerror = () => rej(new Error("klip yuklanmadi")); })));
  rec.start(250);
  const total = slot * vids.length;
  const t0 = performance.now();
  src?.start();
  for (let i = 0; i < vids.length; i++) {
    const v = vids[i];
    v.playbackRate = Math.max(0.5, Math.min(1.5, v.duration / slot));
    v.currentTime = 0;
    await v.play();
    const start = t0 + i * slot * 1000;
    await new Promise((res) => {
      const draw = () => {
        const now = performance.now();
        const r = Math.max(W / v.videoWidth, H / v.videoHeight);
        const iw = v.videoWidth * r, ih = v.videoHeight * r;
        ctx.fillStyle = "#000"; ctx.fillRect(0, 0, W, H);
        ctx.drawImage(v, (W - iw) / 2, (H - ih) / 2, iw, ih);
        onProgress?.((now - t0) / 1000 / total);
        if (now - start >= slot * 1000) { v.pause(); res(); } else requestAnimationFrame(draw);
      };
      draw();
    });
  }
  try { src?.stop(); } catch { /* tugagan */ }
  rec.stop();
  await new Promise((r) => (rec.onstop = r));
  ac?.close?.();
  const blob = new Blob(chunks, { type: mime.split(";")[0] });
  return { blob, ext: mime.includes("mp4") ? "mp4" : "webm", seconds: (performance.now() - t0) / 1000 };
}

function aiTab(root) {
  const plan = state.profile?.role === "admin" ? "ultra" : planOf();
  const max = MAXV[plan] ?? 10;
  const opts = { duration: 10, aspect: "16:9", ask: true };
  const prompt = h("textarea", { class: "gamma-input", rows: "2", placeholder: "Masalan: Registon maydonida tong, kamera sekin yaqinlashadi, kaptarlar uchib o‘tadi" });
  const out = h("div", {});
  const gal = h("div", {});
  const lim = h("small", { class: "muted" });
  const updLim = async () => (lim.textContent = await limitLine("video", opts.duration));
  const btn = h("button", { class: "btn primary", type: "submit" }, icon("video"), "Storyboard tuzish");
  root.append(h("form", { class: "gamma-box", onsubmit: async (e) => {
    e.preventDefault();
    if (!prompt.value.trim()) return prompt.focus();
    btn.disabled = true;
    try {
      let answers = [];
      if (opts.ask) {
        out.replaceChildren(h("div", { class: "loading-box" }, h("div", { class: "spinner" }), "Aniqlashtiruvchi savollar…"));
        const { questions } = await api("video-questions", { prompt: prompt.value }).catch(() => ({ questions: [] }));
        if (questions?.length) { answers = await askQuestions(out, questions); if (!answers) { out.replaceChildren(); return; } }
      }
      out.replaceChildren(h("div", { class: "loading-box" }, h("div", { class: "spinner" }), "Storyboard tuzilmoqda (reja bosqichi)…"));
      const d = await api("video-plan", { prompt: prompt.value, duration: opts.duration, aspect: opts.aspect, answers, idem: crypto.randomUUID?.() });
      localStorage.setItem(JOBKEY, d.job_id);
      runJob(out, d.job_id, gal);
    } catch (er) { out.replaceChildren(h("div", { class: "notice bad" }, er.message)); needCredits(er); }
    finally { btn.disabled = false; }
  } }, prompt,
    h("div", { class: "row", style: { gap: "10px" } },
      h("span", { class: "muted", style: { fontSize: "13px" } }, "Davomiylik:"),
      radios("Davomiylik", [10, 20, 30, 60].map((v) => [v, v < 60 ? `${v} s` : "1 daq", v > max ? `${PLAN_LABEL(v)} tarifda` : ""]), opts.duration, (v) => { opts.duration = v; updLim(); }),
      h("span", { class: "muted", style: { fontSize: "13px" } }, "Format:"),
      radios("Kadr nisbati", [["16:9", "16:9"], ["9:16", "9:16"], ["1:1", "1:1"]], opts.aspect, (v) => (opts.aspect = v)),
      h("label", { class: "tool-toggle on", onclick: (e) => { e.preventDefault(); opts.ask = !opts.ask; e.currentTarget.classList.toggle("on", opts.ask); } }, h("span", {}, "Savollar")),
      h("span", { class: "spacer" }), btn),
    lim,
    h("small", { class: "muted" }, "Model bitta klipda ≤5 soniya yaratadi; 10 soniyadan uzun video — ketma-ket kadrlar montaji. Bepul GPU navbati band bo‘lsa kutish uzayadi.")),
    out, h("h2", { class: "sec-title" }, "Mening videolarim"), gal);
  updLim();
  myVideos(gal);
  const pending = localStorage.getItem(JOBKEY);
  if (pending) sb.from("jobs").select("id,status,data").eq("id", pending).maybeSingle().then(({ data }) => {
    if (data && data.status === "generating") out.replaceChildren(h("div", { class: "notice" }, "Tugallanmagan video ishi bor. ", h("button", { class: "btn sm primary", type: "button", onclick: () => runJob(out, data.id, gal) }, "Davom ettirish"),
      h("button", { class: "btn sm ghost", type: "button", onclick: async () => { await api("job-cancel", { job_id: data.id }).catch(() => {}); localStorage.removeItem(JOBKEY); out.replaceChildren(); } }, "Bekor qilish")));
  });
}
const PLAN_LABEL = (v) => (v > 30 ? "Ultra" : "Pro");

async function runJob(out, jobId, gal) {
  const { data: job } = await sb.from("jobs").select("*").eq("id", jobId).single();
  if (!job) { out.replaceChildren(h("div", { class: "notice bad" }, "Ish topilmadi")); return; }
  const plan = job.data.plan ?? {};
  const shots = job.data.shots ?? [];
  const slot = Number(job.data.seconds_per_shot ?? 5);
  let cancelled = false, approved = shots.some((x) => x.status === "done");
  const cards = shots.map((sh, i) => {
    const ta = h("textarea", { class: "textarea sm", rows: "3", "aria-label": `Kadr ${i + 1} tavsifi` }); ta.value = sh.prompt; ta.oninput = () => (sh.prompt = ta.value);
    const st = h("span", { class: "badge" }, sh.status === "done" ? "tayyor" : "kutilmoqda");
    const media = h("div", { class: "shot-media" }, sh.url ? h("video", { src: sh.url, muted: true, loop: true, autoplay: true, playsInline: true }) : h("span", { class: "muted" }, `${slot} s`));
    const retry = h("button", { class: "btn sm hidden", type: "button" }, icon("refresh"), "Shu kadrni qayta yaratish");
    const el = h("div", { class: "scene-card" }, h("div", { class: "row" }, h("b", {}, `Sahna ${sh.scene + 1} · kadr ${i + 1}`), h("span", { class: "spacer" }), st), media, ta, retry);
    return { el, st, media, retry, ta };
  });
  const bar = h("i", { style: { width: "0%" } });
  const stage = h("b", { "aria-live": "polite" });
  const cancelBtn = h("button", { class: "btn danger", type: "button", onclick: async () => {
    if (!confirm("Video yaratish to‘xtatilsinmi? Faqat tayyor bo‘lgan kadrlar limitdan yechiladi.")) return;
    cancelled = true; cancelBtn.disabled = true;
    const r = await api("job-cancel", { job_id: jobId }).catch((e) => ({ error: e.message }));
    localStorage.removeItem(JOBKEY);
    stage.textContent = `Bekor qilindi. Sarflandi: ${r.used_seconds ?? 0} soniya; qolgan rezerv qaytarildi.`;
  } }, icon("x"), "Bekor qilish");
  const goBtn = h("button", { class: "btn primary", type: "button" }, icon("bolt"), approved ? "Davom ettirish" : "Storyboardni tasdiqlash va yaratish");
  const voiceOn = h("input", { type: "checkbox", checked: true, "aria-label": "Diktor ovozi" });
  out.replaceChildren(h("div", { class: "card col" },
    h("div", { class: "row" }, h("b", { class: "grow", style: { fontSize: "18px" } }, plan.title ?? "Storyboard"), h("small", { class: "muted" }, `${job.total_units} s · ${shots.length} kadr × ${slot} s · ${job.data.aspect}`)),
    plan.bible ? h("details", {}, h("summary", { class: "muted" }, "Izchillik qoidalari (personaj, joy, rang)"), h("p", { class: "muted", style: { fontSize: "13px" } }, plan.bible)) : null,
    h("div", { class: "story-grid" }, cards.map((c) => c.el)),
    h("div", { class: "bar" }, bar), stage,
    h("div", { class: "row", style: { flexWrap: "wrap" } }, goBtn, cancelBtn, h("label", { class: "row", style: { gap: "6px", fontSize: "14px" }, title: "Sozlamalar → Ovoz bo‘limidagi ovoz (klon ovozingiz bo‘lsa — o‘sha) ishlatiladi" }, voiceOn, "Diktor ovozi bilan (lentali video)"))));

  const genShot = async (i) => {
    const c = cards[i];
    c.st.className = "badge acc"; c.st.textContent = "yaratilmoqda…"; c.retry.classList.add("hidden");
    c.media.replaceChildren(h("div", { class: "spinner" }));
    let image = null;
    if (i > 0 && shots[i - 1].url) {
      stage.textContent = `Kadr ${i + 1}: oldingi kadrning oxirgi tasviri olinmoqda…`;
      // Olinmasa ham to'xtamaymiz: server boshlang'ich kadrni o'zi chizadi yoki matndan video qiladi
      try { image = await lastFrame(shots[i - 1].url); } catch (e) { console.warn("lastFrame", e); image = null; }
    }
    stage.textContent = `Kadr ${i + 1}/${shots.length} yaratilmoqda (GPU navbati, ~1 daqiqa)…`;
    try {
      let d = await api("video-shot", { job_id: jobId, shot: i, image_url: image, prompt: shots[i].prompt });
      // O'z GPU serverimiz (Colab) uzun ishlaydi: tayyor bo'lguncha so'rab turamiz
      for (let k = 0; d.pending && k < 120; k++) {
        stage.textContent = `Kadr ${i + 1}/${shots.length}: GPU serverda tayyorlanmoqda… (${Math.round((k + 1) * 1.8)} daqiqa)`;
        await new Promise((r) => setTimeout(r, 8000));
        d = await api("video-shot", { job_id: jobId, shot: i });
      }
      if (d.pending) throw new Error("GPU server juda uzoq ishladi. Shu kadrni keyinroq qayta yarating.");
      shots[i] = { ...shots[i], status: "done", url: d.url };
      c.st.className = "badge ok"; c.st.textContent = "tayyor";
      c.media.replaceChildren(h("video", { src: d.url, muted: true, loop: true, autoplay: true, playsInline: true }));
      return true;
    } catch (e) {
      c.st.className = "badge bad"; c.st.textContent = "xato";
      c.media.replaceChildren(h("small", { class: "muted" }, e.message));
      c.retry.classList.remove("hidden");
      c.retry.onclick = () => run(i);
      stage.textContent = `Kadr ${i + 1} yaratilmadi: ${e.message}`;
      if (/kvota|GPU|band|402|429|503/i.test(e.message)) {
        stage.append(h("div", { class: "retry-box" },
          h("span", { class: "muted" }, "Bepul GPU kvotasi kun davomida tiklanadi. Hozir esa shu mavzuda GPU talab qilmaydigan motion video yasash mumkin:"),
          h("button", { class: "btn", type: "button", onclick: () => {
            sessionStorage.setItem("afeks-video-topic", plan.title ?? shots.map((x) => x.prompt).join(" ").slice(0, 300));
            sessionStorage.setItem("afeks-video-tab", "motion");
            sessionStorage.setItem("afeks-motion-mode", "text");
            location.reload();
          } }, icon("bolt"), "Motion video bilan davom etish")));
      }
      return false;
    }
  };
  const run = async (from = 0) => {
    goBtn.disabled = true;
    cards.forEach((c) => (c.ta.disabled = true));
    for (let i = from; i < shots.length && !cancelled; i++) {
      if (shots[i].status === "done" && shots[i].url) continue;
      bar.style.width = Math.round((i / shots.length) * 85) + "%";
      if (!(await genShot(i))) { goBtn.disabled = false; goBtn.replaceChildren(icon("refresh"), "Qolganini davom ettirish"); goBtn.onclick = () => run(i); return; }
    }
    if (cancelled) return;
    stage.textContent = "Montaj: kadrlar aniq uzunlikda birlashtirilmoqda…";
    try {
      let audio = null;
      if (voiceOn.checked) {
        // Har sahna (2 kadr) uchun diktor matni — tanlangan ovoz yoki o'z klon ovozingiz bilan
        const sc = (plan.scenes ?? []).map((x) => ({ narration: x.narration || x.summary || x.title, duration: slot * (x.shots?.length || 2) }));
        try {
          const nt = await narrationTrack({ scenes: sc, voice: state.settings.voice, onProgress: (p, l) => (stage.textContent = l), stretch: false });
          audio = nt.blob;
          if (nt.missed) toast(`${nt.missed} ta sahnaga ovoz tayyorlanmadi — ular ovozsiz.`);
        } catch (e) { toast("Diktor ovozi tayyorlanmadi — video ovozsiz yig‘iladi."); }
        stage.textContent = "Montaj: kadrlar va ovoz birlashtirilmoqda…";
      }
      const r = await stitch(shots.map((x) => x.url), slot, job.data.aspect, (p) => (bar.style.width = Math.round(85 + p * 13) + "%"), audio);
      stage.textContent = "Saqlanmoqda…";
      const path = `${state.user.id}/videos/${Date.now()}.${r.ext}`;
      const up = await sb.storage.from("media").upload(path, r.blob, { contentType: r.blob.type });
      if (up.error) throw new Error("Saqlash bosqichida xato: " + up.error.message);
      const url = sb.storage.from("media").getPublicUrl(path).data.publicUrl;
      await api("video-finish", { job_id: jobId, url, seconds: job.total_units });
      localStorage.removeItem(JOBKEY);
      bar.style.width = "100%";
      stage.textContent = `Tayyor: ${r.seconds.toFixed(1)} soniya (tanlangan ${job.total_units} s). Bu ${shots.length} ta AI kadrning montaji.`;
      out.append(h("div", { class: "col", style: { marginTop: "14px" } }, h("video", { src: url, controls: true, autoplay: true, playsInline: true, class: "motion-canvas" }),
        h("div", { class: "row" }, h("a", { class: "btn primary", href: url, download: `afeks-video.${r.ext}` }, icon("download"), `${r.ext.toUpperCase()} yuklab olish`), h("span", { class: "badge" }, "AI yaratgan"))));
      cancelBtn.remove();
      if (gal) myVideos(gal);
    } catch (e) { stage.textContent = "Montaj bosqichida xato: " + e.message + " — kadrlar saqlangan, qayta urinib ko‘ring."; goBtn.disabled = false; goBtn.onclick = () => run(shots.length); }
  };
  goBtn.onclick = () => run(0);
  if (approved) stage.textContent = "Ish saqlangan — “Davom ettirish” ni bosing.";
}

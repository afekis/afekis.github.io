// Chat (Claude uslubida): fikrlash jarayoni, veb-qidiruv manbalari, ovozli suhbat
import { h, icon, starLogo, drawMark, PLAN_RANK, planOf, state, sb, go, toast, md, api, apiStream, speech, Recorder, transcribe, displayName, saveSettings, canUse } from "./core.js";
import { shell, CAPS, MODELS, MODELS_SORTED, loadChats, renderSidebar, needCredits, upgradeModal } from "./shell.js";
import { maybeAd } from "./notify.js";

let ctrl = null;
let chatId = null;
let messages = [];

const STT_LANGS = [["uz", "O‘zbek"], ["ru", "Русский"], ["en", "English"], ["tr", "Türkçe"], ["auto", "Avto"]];

function modelButton() {
  const cur = MODELS.find((m) => m.id === state.settings.model && canUse(m.plan)) ?? MODELS[0];
  const btn = h("button", { class: "model-btn", type: "button", "aria-haspopup": "menu", onclick: (e) => {
    document.querySelectorAll(".menu").forEach((m) => m.remove());
    const r = e.currentTarget.getBoundingClientRect();
    const up = r.top > window.innerHeight / 2;
    const menu = h("div", { class: "menu", role: "menu", style: up ? { bottom: window.innerHeight - r.top + 6 + "px", right: Math.max(8, window.innerWidth - r.right) + "px" } : { top: r.bottom + 6 + "px", right: Math.max(8, window.innerWidth - r.right) + "px" } },
      MODELS_SORTED().map((m) => {
        const ok = canUse(m.plan);
        const locked = (PLAN_RANK[planOf()] ?? 0) < (PLAN_RANK[m.plan] ?? 0);
        return h("button", { type: "button", role: "menuitem", class: locked ? "locked" : "", onclick: async () => {
          menu.remove();
          if (!ok) return upgradeModal(m);
          await saveSettings({ model: m.id }); btn.replaceWith(modelButton());
        } },
          h("span", { class: "model-pick" }, h("b", {}, m.name, m.ball ? h("span", { class: "ball-badge", title: "Bir xabar narxi" }, `${m.ball} ball`) : null, locked ? h("span", { class: "plan-badge plan-" + m.plan, style: { marginLeft: "8px" } }, m.plan === "ultra" ? "Ultra" : "Pro") : null), h("small", {}, m.d)),
          locked ? h("span", { class: "lock", title: "Tarifni oshiring" }, icon("lock")) : state.settings.model === m.id ? icon("check") : null);
      }));
    document.body.append(menu);
    setTimeout(() => document.addEventListener("click", function off(ev) { if (!menu.contains(ev.target)) { menu.remove(); document.removeEventListener("click", off); } }), 0);
  } }, cur.name, h("span", { style: { fontSize: "11px" } }, "▾"));
  return btn;
}

/** AI javobi: xira fikrlash bloki + status + matn + manbalar */
function aiBubble(opts = {}) {
  const think = h("details", { class: "think hidden" }, h("summary", {}, h("span", { class: "think-label" }, "O‘ylanmoqda…")), h("div", { class: "think-body" }));
  const t0 = Date.now();
  const thoughtLabel = () => `${Math.max(1, Math.round((Date.now() - t0) / 1000))} soniya o‘yladi`;
  const status = h("div", { class: "ai-status hidden" });
  const body = h("div", { class: "answer" });
  const sources = h("div", { class: "sources hidden" });
  const meta = h("div", { class: "meta hidden" });
  let star = opts.loading ? drawMark("star") : starLogo("star");
  const settle = () => { if (star.classList.contains("draw-mark")) { const s2 = starLogo("star settled"); star.replaceWith(s2); star = s2; } };
  const wrap = h("div", { class: "msg ai" }, star, h("div", { class: "body" }, think, status, body, sources, meta));
  let thinkText = "";
  wrap.body = () => wrap.querySelector(".body");
  wrap.think = (t) => { if (state.settings.showThinking === false) return; thinkText += t; think.classList.remove("hidden"); if (!think.dataset.done) think.classList.add("live"); think.querySelector(".think-body").textContent = thinkText; if (!think.dataset.done) think.open = true; };
  wrap.status = (t) => { status.textContent = t; status.classList.toggle("hidden", !t); };
  wrap.sources = (list) => {
    if (!list?.length) return;
    sources.classList.remove("hidden");
    const meta = list.checked != null ? ` · ${list.checked} ta sahifa o‘qildi, ${list.length} tasi mos` : "";
    if (!list.length) { sources.replaceChildren(h("span", { class: "muted", style: { fontSize: "12px" } }, `Ishonchli manba topilmadi${meta}`)); return; }
    sources.replaceChildren(h("span", { class: "muted", style: { fontSize: "12px", width: "100%" } }, `Manbalar${meta}`), ...list.map((s, i) => {
      let host = ""; try { host = new URL(s.url).hostname.replace(/^www\./, ""); } catch { /* */ }
      return h("a", { class: "src-chip", href: s.url, target: "_blank", rel: "noopener", title: `${s.title}${s.org ? " — " + s.org : ""}${s.date ? " · " + s.date : ""}` }, h("b", {}, i + 1), s.org || host || s.title.slice(0, 30));
    }));
  };
  wrap.set = (text, done = false, attachments) => {
    if (thinkText && text && !think.dataset.done) { think.dataset.done = "1"; think.open = false; think.classList.remove("live"); think.querySelector(".think-label").textContent = thoughtLabel(); }
    if (text) wrap.status("");
    body.innerHTML = "";
    const m = md(text || "");
    if (!done) m.classList.add("cursor");
    body.append(m);
    if (attachments?.length) body.append(mediaGrid(attachments));
    if (done) {
      settle();
      if (!think.dataset.done && thinkText) { think.dataset.done = "1"; think.open = false; think.classList.remove("live"); think.querySelector(".think-label").textContent = thoughtLabel(); }
      meta.classList.remove("hidden");
      meta.replaceChildren(
        h("button", { class: "icon-btn", type: "button", "aria-label": "Nusxa olish", title: "Nusxa", onclick: () => { navigator.clipboard.writeText(text); toast("Nusxa olindi"); } }, icon("copy")),
        h("button", { class: "icon-btn", type: "button", "aria-label": "Ovoz bilan o‘qish", title: "O‘qib berish", onclick: () => speech.speak(text) }, icon("speaker")),
        opts.onRegen ? h("button", { class: "icon-btn", type: "button", "aria-label": "Qayta yozish", title: "Qayta yozish", onclick: opts.onRegen }, icon("refresh")) : null,
        opts.model ? h("small", {}, opts.model) : null);
    }
  };
  return wrap;
}

function mediaGrid(items) {
  return h("div", { class: "gen-media" }, items.map((a) => h("figure", {},
    a.type === "video" ? h("video", { src: a.url, controls: true, playsinline: true }) : h("a", { href: a.url, target: "_blank", rel: "noopener" }, h("img", { src: a.url, alt: a.prompt ?? "AI rasm", loading: "lazy" })),
    h("figcaption", {}, h("a", { class: "btn sm", href: a.url, download: "", target: "_blank", rel: "noopener" }, icon("download"), "Yuklab olish")))));
}
function userBubble(text, files = []) {
  return h("div", { class: "msg user" }, text, files.length ? h("div", { class: "muted", style: { fontSize: "12px", marginTop: "6px" } }, "📎 " + files.map((f) => f.name).join(", ")) : null);
}

async function ensureChat(firstText, mode = "chat") {
  if (chatId) return chatId;
  const title = firstText.replace(/\s+/g, " ").slice(0, 60) || "Yangi chat";
  const { data, error } = await sb.from("chats").insert({ user_id: state.user.id, title, mode, model: state.settings.model }).select("id").single();
  if (error) throw error;
  chatId = data.id;
  history.replaceState(null, "", "#/c/" + chatId);
  await loadChats();
  renderSidebar("c:" + chatId);
  return chatId;
}
async function saveMsg(m) {
  if (state.settings.saveHistory === false) return;
  await sb.from("messages").insert({ chat_id: chatId, user_id: state.user.id, role: m.role, content: m.content, attachments: m.attachments ?? [], model: m.model ?? null });
  await sb.from("chats").update({ updated_at: new Date().toISOString() }).eq("id", chatId);
}

const INTENT = [
  { kind: "image", re: /^\/(rasm|image|img)\s+/i },
  { kind: "image", re: /\b(rasm|surat|logo|banner|illyustratsiya|рисун|картин|изображ)\w*\b[^.?!]{0,40}\b(chiz|yasa|yarat|tayyorla|нарисуй|сгенерир|создай)/i },
  { kind: "video", re: /^\/(video|vid)\s+/i },
  { kind: "slides", re: /^\/(slayd|slides|prezentatsiya)\s+/i },
  { kind: "assign", re: /^\/(assignment|referat|kurs)\s+/i },
];

export async function chatView(id = null, query = "") {
  chatId = id;
  messages = [];
  ctrl?.abort();
  const view = shell(id ? "c:" + id : "chat", id ? (state.chats.find((c) => c.id === id)?.title ?? "Chat") : "", []);
  const list = h("div", { class: "msgs", "aria-live": "polite" });
  const wrap = h("div", { class: "wrap" });
  view.append(wrap);
  const scroll = () => { view.scrollTop = view.scrollHeight; };

  // ---------- composer
  const ta = h("textarea", { rows: "1", placeholder: "AFEKS’ga yozing…", "aria-label": "Xabar" });
  const files = [];
  const fileRow = h("div", { class: "files" });
  const fileInput = h("input", { type: "file", class: "hidden", multiple: true, accept: ".txt,.md,.csv,.json,.js,.ts,.py,.html,.css,.xml,.yaml,.yml,.sql,.java,.c,.cpp,.go,.rs,.php,.rb,.kt,.swift,text/*" });
  fileInput.onchange = async () => {
    for (const f of fileInput.files) {
      if (f.size > 400_000) { toast(f.name + ": 400 KB dan katta fayl qo‘shib bo‘lmaydi", "bad"); continue; }
      files.push({ name: f.name, text: await f.text() });
    }
    fileInput.value = "";
    drawFiles();
  };
  const drawFiles = () => {
    fileRow.innerHTML = "";
    files.forEach((f, i) => fileRow.append(h("span", { class: "chip" }, "📎 " + f.name, h("button", { type: "button", style: { border: 0, background: "none" }, "aria-label": "Olib tashlash", onclick: () => { files.splice(i, 1); drawFiles(); } }, "×"))));
  };
  const autoGrow = () => { ta.style.height = "auto"; ta.style.height = Math.min(240, ta.scrollHeight) + "px"; };
  ta.addEventListener("input", autoGrow);
  ta.addEventListener("keydown", (e) => {
    const sendKey = state.settings.sendOnEnter !== false ? (e.key === "Enter" && !e.shiftKey) : (e.key === "Enter" && (e.ctrlKey || e.metaKey));
    if (sendKey && !e.isComposing) { e.preventDefault(); send(); }
  });

  const webBtn = h("button", { class: "tool-toggle" + (state.settings.web ? " on" : ""), type: "button", "aria-pressed": String(!!state.settings.web), title: "Internetdan qidirish", onclick: async () => {
    await saveSettings({ web: !state.settings.web });
    webBtn.classList.toggle("on", !!state.settings.web); webBtn.setAttribute("aria-pressed", String(!!state.settings.web));
  } }, icon("globe"), "Qidiruv");
  const sendBtn = h("button", { class: "icon-btn accent", type: "button", "aria-label": "Yuborish", onclick: () => (ctrl ? stop() : send()) }, icon("send"));
  const rec = new Recorder();
  const langSel = h("select", { class: "lang-sel", "aria-label": "Mikrofon tili", title: "Qaysi tilda gapirasiz?", onchange: (e) => saveSettings({ sttLang: e.target.value }) },
    STT_LANGS.map(([v, l]) => h("option", { value: v, selected: (state.settings.sttLang ?? "uz") === v }, l)));
  const micBtn = h("button", { class: "icon-btn", type: "button", "aria-label": "Ovoz bilan yozish", title: "Gapiring — matnga aylanadi", onclick: async () => {
    if (rec.rec) {
      micBtn.classList.remove("rec");
      const blob = await rec.stop();
      micBtn.disabled = true;
      try { const t = await transcribe(blob); ta.value = (ta.value ? ta.value + " " : "") + t; autoGrow(); ta.focus(); }
      catch (e) { needCredits(e); }
      finally { micBtn.disabled = false; }
    } else {
      try { await rec.start(); micBtn.classList.add("rec"); }
      catch { toast("Mikrofonga ruxsat berilmadi", "bad"); }
    }
  } }, icon("mic"));
  const voiceBtn = h("button", { class: "icon-btn", type: "button", "aria-label": "Ovozli suhbat rejimi", title: "Ovozli suhbat", onclick: () => voiceMode(sendFromVoice) }, icon("wave"));

  const composer = h("div", { class: "composer-wrap" },
    h("div", { class: "composer" }, fileRow, ta,
      h("div", { class: "tools" },
        h("button", { class: "icon-btn", type: "button", "aria-label": "Fayl biriktirish", title: "Matnli fayl biriktirish", onclick: () => fileInput.click() }, icon("plus")),
        webBtn,
        h("span", { class: "spacer" }), modelButton(), langSel, micBtn, voiceBtn, sendBtn)),
    fileInput,
    h("p", { class: "foot-note" }, "AFEKS xato qilishi mumkin. Muhim ma’lumotni tekshiring."));
  const mainEl = view.parentElement;
  const dock = () => { if (composer.parentElement !== mainEl) { composer.classList.remove("hero-composer"); mainEl.append(composer); } };

  // ---------- tarix yoki xush kelibsiz
  if (id) {
    const { data, error } = await sb.from("messages").select("role,content,attachments,model,created_at").eq("chat_id", id).order("created_at");
    if (error || !data) { toast("Chat topilmadi", "bad"); go("/app"); return; }
    messages = data;
    wrap.append(list);
    for (const m of messages) {
      if (m.role === "user") list.append(userBubble(m.content));
      else { const b = aiBubble({ model: m.model }); b.set(m.content, true, m.attachments); list.append(b); }
    }
    mainEl.append(composer);
    setTimeout(scroll, 30);
  } else {
    const hr = new Date().getHours();
    const greet = hr < 5 ? "Xayrli tun" : hr < 12 ? "Xayrli tong" : hr < 18 ? "Xayrli kun" : "Xayrli kech";
    composer.classList.add("hero-composer");
    wrap.append(h("div", { class: "welcome" },
      h("h1", {}, starLogo("mark welcome-mark"), (() => { const n = displayName(); return n && n.length > 1 && !/^(foydalanuvchi|user)$/i.test(n) ? `${greet}, ${n}` : greet; })()),
      h("h2", {}, "Yozing, gapiring yoki studiyani tanlang — AFEKS qolganini qiladi."),
      composer,
      h("div", { class: "quick" }, CAPS.map((c) => h("button", { type: "button", title: c.d, onclick: async () => {
        if (c.id === "voice") return voiceMode(sendFromVoice);
        if (c.web) { await saveSettings({ web: true }); webBtn.classList.add("on"); ta.focus(); return; }
        if (c.prompt || c.route === "/app") { ta.value = c.prompt ?? ""; autoGrow(); ta.focus(); return; }
        go(c.route);
      } }, icon(c.icon), c.t)))), list);
  }
  ta.focus();
  if (new URLSearchParams(query).get("voice")) setTimeout(() => voiceMode(sendFromVoice), 300);

  function stop() { ctrl?.abort(); }
  function setBusy(b) { sendBtn.replaceChildren(icon(b ? "stop" : "send")); sendBtn.setAttribute("aria-label", b ? "To‘xtatish" : "Yuborish"); }

  async function send(textArg, { fromVoice = false, speaker = null } = {}) {
    const raw = (textArg ?? ta.value).trim();
    if (!raw || ctrl) return null;
    ta.value = ""; autoGrow();
    const welcome = wrap.querySelector(".welcome");
    if (welcome) { dock(); welcome.remove(); }
    for (const it of INTENT) {
      if (!it.re.test(raw)) continue;
      const clean = raw.replace(/^\/\S+\s+/, "");
      if (it.kind === "slides") { sessionStorage.setItem("afeks-slides-topic", clean); go("/slides"); return null; }
      if (it.kind === "assign") { sessionStorage.setItem("afeks-assign-topic", clean); go("/assignments"); return null; }
      if (it.kind === "video") { sessionStorage.setItem("afeks-video-topic", clean); go("/video"); return null; }
      return await imageInChat(clean, raw);
    }
    let content = raw;
    if (files.length) content += "\n\n" + files.map((f) => `--- Fayl: ${f.name} ---\n${f.text.slice(0, 60_000)}`).join("\n\n");
    const sentFiles = files.splice(0);
    drawFiles();
    list.append(userBubble(raw, sentFiles));
    messages.push({ role: "user", content });
    scroll();
    try { await ensureChat(raw); await saveMsg({ role: "user", content }); } catch (e) { toast("Chat saqlanmadi: " + e.message, "bad"); }
    return await answer({ fromVoice, speaker });
  }

  async function answer({ fromVoice = false, speaker = null, idem = null } = {}) {
    let text = "", modelLabel = "";
    idem = idem ?? (crypto.randomUUID?.() ?? String(Date.now()));
    const bubble = aiBubble({ loading: true });
    list.append(bubble);
    scroll();
    ctrl = new AbortController();
    setBusy(true);
    const near = () => view.scrollHeight - view.scrollTop - view.clientHeight < 220;
    // Javobsiz qolmaslik (TZ-14): har bir hodisada taymer yangilanadi
    let lastEv = Date.now(), stalled = false;
    bubble.status("So‘rov qabul qilindi…");
    const wd = setInterval(() => {
      const idle = (Date.now() - lastEv) / 1000;
      if (idle > 25 && !stalled) bubble.status(text ? "Javob sekinlashdi, kutilmoqda…" : "Model javobi kechikmoqda…");
      if (idle > 75 && !stalled) { stalled = true; ctrl?.abort(); }
    }, 1000);
    const tick = () => { lastEv = Date.now(); };
    let sources = null;
    try {
      await apiStream("chat", {
        idem, model: state.settings.model, web: !!state.settings.web && !fromVoice, voice: fromVoice, name: displayName(),
        messages: messages.map(({ role, content }) => ({ role, content })),
        temperature: state.settings.temperature, instructions: state.settings.instructions, language: state.settings.language,
      }, (ev) => {
        tick();
        if (ev.t === "start") { modelLabel = ev.model; bubble.status("Javob berilmoqda…"); }
        else if (ev.t === "think") { bubble.think(ev.v); if (near()) scroll(); }
        else if (ev.t === "status") bubble.status(ev.v);
        else if (ev.t === "note") toast(ev.v);
        else if (ev.t === "sources") { sources = ev.sources; bubble.sources(Object.assign(ev.sources, { checked: ev.checked })); }
        else if (ev.t === "delta") { text += ev.v; speaker?.push(ev.v); bubble.set(text); if (near()) scroll(); }
        else if (ev.t === "error") throw new Error(ev.error);
      }, ctrl.signal);
    } catch (e) {
      clearInterval(wd);
      if (["limit_h6", "limit_d7", "plan", "rate_minute"].includes(e.code)) {
        bubble.remove(); needCredits(e); if (e.code === "plan") upgradeModal(MODELS.find((m) => m.id === state.settings.model) ?? MODELS[1]); ctrl = null; setBusy(false); return null;
      }
      const reason = stalled ? "Model belgilangan vaqtda javob bermadi." : e.name === "AbortError" ? "" : e.message;
      if (e.name === "AbortError" && !stalled) { if (!text) text = "_To‘xtatildi._"; }
      else {
        // Tayyor qism saqlanadi, "Qayta urinish" va "Yopish" beriladi (bir xil idem — limit ikki marta yechilmaydi)
        ctrl = null; setBusy(false);
        if (text) bubble.set(text, true);
        bubble.status("");
        const box = h("div", { class: "notice bad retry-box" }, h("span", {}, reason || "Javob uzildi."), " ",
          h("button", { class: "btn sm", type: "button", onclick: () => { box.remove(); if (text) { messages.push({ role: "assistant", content: text }); messages.push({ role: "user", content: "Javobingiz uzilib qoldi. To‘xtagan joydan davom ettiring." }); } bubble.remove(); answer({ fromVoice, speaker, idem }); } }, icon("refresh"), "Qayta urinish"),
          h("button", { class: "btn sm ghost", type: "button", onclick: () => box.remove() }, "Yopish"));
        bubble.body().append(box);
        if (text) { const am = { role: "assistant", content: text, model: modelLabel }; messages.push(am); if (chatId) saveMsg(am); }
        speaker?.end();
        return null;
      }
    }
    clearInterval(wd);
    bubble.status("");
    ctrl = null;
    setBusy(false);
    speaker?.end();
    const am = { role: "assistant", content: text, model: modelLabel };
    messages.push(am);
    bubble.set(text, true);
    bubble.querySelector(".meta small")?.replaceWith(h("small", {}, modelLabel));
    const regen = bubble.querySelector('.meta [aria-label="Ovoz bilan o‘qish"]');
    if (regen) regen.after(h("button", { class: "icon-btn", type: "button", "aria-label": "Qayta yozish", title: "Qayta yozish", onclick: () => { if (ctrl) return; messages.pop(); bubble.remove(); answer(); } }, icon("refresh")), h("small", {}, modelLabel));
    if (chatId) saveMsg(am);
    if (state.settings.autoSpeak && !fromVoice) speech.speak(text);
    if (!fromVoice && text) maybeAd(bubble.body()).catch(() => {});
    return text;
  }

  async function imageInChat(prompt, raw) {
    list.append(userBubble(raw));
    const bubble = aiBubble({ loading: true });
    bubble.status("Rasm chizilmoqda…");
    list.append(bubble);
    scroll();
    try {
      await ensureChat(raw, "image");
      await saveMsg({ role: "user", content: raw });
      const d = await api("image", { prompt, aspect: "1:1", count: 1, public: !!state.settings.autoPublic });
      const atts = d.images.map((i) => ({ type: "image", url: i.url, prompt: d.prompt }));
      const txt = "Tayyor! Rasmlar bo‘limida ham saqlandi.";
      bubble.set(txt, true, atts);
      await saveMsg({ role: "assistant", content: txt, attachments: atts, model: "AFEKS Image" });
    } catch (e) { if (["limit_h6", "limit_d7", "plan"].includes(e.code)) { bubble.remove(); needCredits(e); } else bubble.set("Rasm chizish bosqichida xato: " + e.message, true); }
    scroll();
    return null;
  }

  async function sendFromVoice(text, speaker) { return await send(text, { fromVoice: true, speaker }); }
  mainEl.onkeydown = (e) => { if (e.key === "Escape" && ctrl) stop(); };
}

// ---------------------------------------------------------------- ovozli rejim
function voiceMode(sendFn) {
  let active = true, muted = false;
  const rec = new Recorder();
  // Free: bitta suhbatda 15 daqiqa FAOL vaqt; pauza va kutish hisoblanmaydi (TZ-25). Pro/Ultra — cheklovsiz.
  const freeMin = Number(state.appSettings.plan_limits?.voice?.free_session_minutes ?? 15);
  const limited = planOf() === "free" && state.profile?.role !== "admin";
  let activeMs = 0, segStart = 0, warned = false;
  const startSeg = () => { segStart = Date.now(); };
  const endSeg = () => { if (segStart) { activeMs += Date.now() - segStart; segStart = 0; } };
  const leftMs = () => freeMin * 60_000 - activeMs - (segStart ? Date.now() - segStart : 0);
  const orb = h("div", { class: "orb", role: "button", tabindex: "0", "aria-label": "Gapirayotgan AI ni to‘xtatish" });
  const status = h("b", { style: { fontSize: "20px" }, "aria-live": "polite" }, "Tinglayapman…");
  const transcript = h("div", { class: "vt-log", "aria-live": "polite" });
  const timer = h("span", { class: "vt-timer" });
  const langSel = h("select", { class: "lang-sel dark", "aria-label": "Tilni tanlang", onchange: (e) => saveSettings({ sttLang: e.target.value }) },
    STT_LANGS.map(([v, l]) => h("option", { value: v, selected: (state.settings.sttLang ?? "uz") === v }, l)));
  const line = (who, t) => { transcript.append(h("p", { class: who }, h("b", {}, who === "u" ? "Siz: " : "AFEKS: "), t)); transcript.scrollTop = transcript.scrollHeight; };
  const tick = setInterval(() => {
    if (!limited) { timer.textContent = ""; return; }
    const l = Math.max(0, leftMs());
    timer.textContent = `Qoldi: ${Math.floor(l / 60000)}:${String(Math.floor((l % 60000) / 1000)).padStart(2, "0")}`;
    if (l < 60_000 && !warned) { warned = true; toast("Ovozli suhbatda 1 daqiqa qoldi — keyin matnli chatda davom etasiz.", ""); }
    if (l <= 0) { toast("Free tarifda bitta ovozli suhbat 15 daqiqa. Suhbat saqlandi — matnli chatda davom eting yoki yangi ovozli suhbat boshlang."); close(); }
  }, 1000);
  const close = () => { active = false; clearInterval(tick); rec.stop(); speech.stop(); ov.remove(); };
  const interrupt = () => { if (orb.classList.contains("speaking")) { speech.stop(); listen(); } };
  orb.addEventListener("click", interrupt);
  orb.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); interrupt(); } });
  const muteBtn = h("button", { class: "btn vbtn", type: "button", "aria-pressed": "false", onclick: () => { muted = !muted; muteBtn.setAttribute("aria-pressed", String(muted)); muteBtn.replaceChildren(icon(muted ? "speaker" : "mic"), muted ? "Ovozni yoqish" : "Mikrofonni o‘chirish"); if (muted) { rec.stop(); endSeg(); status.textContent = "Mikrofon o‘chiq"; orb.className = "orb"; } else listen(); } }, icon("mic"), "Mikrofonni o‘chirish");
  const ov = h("div", { class: "voice-overlay", role: "dialog", "aria-label": "Ovozli suhbat" },
    h("div", { class: "row vt-top" }, h("span", { class: "vt-brand" }, "AFEKS ovozli suhbat"), h("span", { class: "spacer" }), timer),
    orb, status, transcript,
    h("div", { class: "row", style: { justifyContent: "center" } }, h("span", { style: { color: "#9AA69F" } }, "Til:"), langSel, muteBtn,
      h("button", { class: "btn vbtn", type: "button", onclick: () => { speech.stop(); if (!muted) listen(); } }, icon("refresh"), "Qayta tinglash"),
      h("button", { class: "btn", type: "button", style: { background: "#fff", color: "#111" }, onclick: close }, icon("chat"), "Matnli chatga qaytish")),
    h("small", { style: { color: "#8F9C94" } }, "Gapirib bo‘lgach bir soniya jim turing. AFEKS gapirayotganda doirani bossangiz — to‘xtab sizni tinglaydi. Ovozli xabarlar limitdan yechilmaydi."));
  document.body.append(ov);

  async function listen() {
    if (!active || muted) return;
    try {
      orb.className = "orb listening"; status.textContent = "Tinglayapman…";
      await rec.start(async () => {
        if (!active) return;
        const blob = await rec.stop();
        orb.className = "orb thinking"; status.textContent = "O‘ylayapman…";
        try {
          const text = (await transcribe(blob)).trim();
          if (!text) { listen(); return; }
          line("u", text);
          startSeg();
          let replyText = "";
          const speaker = speech.stream(() => { endSeg(); if (active) listen(); });
          let talking = false;
          const origPush = speaker.push;
          speaker.push = (d) => { replyText += d; if (!talking) { talking = true; orb.className = "orb speaking"; status.textContent = "Gapiryapman…"; } origPush(d); };
          const reply = await sendFn(text, speaker);
          if (!active) return;
          if (!reply) { endSeg(); speech.stop(); listen(); return; }
          line("a", reply);
        } catch (e) { endSeg(); status.textContent = "Xato: " + e.message; setTimeout(listen, 2000); }
      });
    } catch { status.textContent = "Mikrofonga ruxsat berilmadi — matnli chatdan foydalaning."; orb.className = "orb"; }
  }
  listen();
}

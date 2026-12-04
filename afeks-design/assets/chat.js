// Chat (Gemini uslubida) + ovozli suhbat
import { h, $, icon, starLogo, state, sb, go, toast, md, api, apiStream, speech, Recorder, transcribe, displayName, saveSettings } from "./core.js";
import { shell, CAPS, MODELS, loadChats, renderSidebar, needCredits } from "./shell.js";

let ctrl = null;           // AbortController joriy javob uchun
let chatId = null;
let messages = [];         // {role, content, attachments, model}

function modelButton() {
  const cur = MODELS.find((m) => m.id === state.settings.model) ?? MODELS[0];
  const btn = h("button", { class: "model-btn", type: "button", "aria-haspopup": "menu", onclick: (e) => {
    document.querySelectorAll(".menu").forEach((m) => m.remove());
    const r = e.currentTarget.getBoundingClientRect();
    const up = r.top > window.innerHeight / 2;
    const menu = h("div", { class: "menu", role: "menu", style: up ? { bottom: window.innerHeight - r.top + 6 + "px", right: Math.max(8, window.innerWidth - r.right) + "px" } : { top: r.bottom + 6 + "px", right: Math.max(8, window.innerWidth - r.right) + "px" } },
      MODELS.map((m) => h("button", { type: "button", role: "menuitem", onclick: async () => { await saveSettings({ model: m.id }); menu.remove(); btn.replaceWith(modelButton()); } },
        h("span", { class: "model-pick" }, h("b", {}, m.name), h("small", {}, m.d)), state.settings.model === m.id ? icon("check") : null)));
    document.body.append(menu);
    setTimeout(() => document.addEventListener("click", function off(ev) { if (!menu.contains(ev.target)) { menu.remove(); document.removeEventListener("click", off); } }), 0);
  } }, cur.name, h("span", { style: { fontSize: "11px" } }, "▾"));
  return btn;
}

function aiBubble(content, opts = {}) {
  const body = h("div", { class: "body" });
  const star = starLogo("star" + (opts.loading ? " spin" : ""));
  const wrap = h("div", { class: "msg ai" }, star, body);
  const set = (text, done = false) => {
    body.innerHTML = "";
    if (opts.notes?.length) opts.notes.forEach((n) => body.append(h("span", { class: "switch-note" }, n)));
    const m = md(text || "");
    if (!done) m.classList.add("cursor");
    body.append(m);
    if (opts.attachments?.length) body.append(mediaGrid(opts.attachments));
    if (done) {
      star.classList.remove("spin");
      body.append(h("div", { class: "meta" },
        h("button", { class: "icon-btn", type: "button", "aria-label": "Nusxa olish", title: "Nusxa", onclick: () => { navigator.clipboard.writeText(text); toast("Nusxa olindi"); } }, icon("copy")),
        h("button", { class: "icon-btn", type: "button", "aria-label": "Ovoz bilan o‘qish", title: "O‘qib berish", onclick: () => speech.speak(text) }, icon("speaker")),
        opts.onRegen ? h("button", { class: "icon-btn", type: "button", "aria-label": "Qayta yozish", title: "Qayta yozish", onclick: opts.onRegen }, icon("refresh")) : null,
        opts.model ? h("small", {}, opts.model) : null));
    }
  };
  set(content, !opts.loading);
  wrap.set = set;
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
  await sb.from("messages").insert({ chat_id: chatId, user_id: state.user.id, role: m.role, content: m.content, attachments: m.attachments ?? [], model: m.model ?? null });
  await sb.from("chats").update({ updated_at: new Date().toISOString() }).eq("id", chatId);
}

const INTENT = [
  { kind: "image", re: /^\/(rasm|image|img)\s+/i },
  { kind: "image", re: /\b(rasm|surat|logo|banner|illyustratsiya|рисун|картин|изображ)\w*\b[^.?!]{0,40}\b(chiz|yasa|yarat|tayyorla|нарисуй|сгенерир|создай)/i },
  { kind: "image", re: /^(draw|generate an image|create an image|нарисуй)/i },
  { kind: "video", re: /^\/(video|vid)\s+/i },
  { kind: "video", re: /\bvideo\w*\b[^.?!]{0,30}\b(yasa|yarat|qil|tayyorla|сделай|создай)/i },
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
  const ta = h("textarea", { rows: "1", placeholder: "AFEKS’dan so‘rang… ( /rasm, /video, /slayd, /assignment )", "aria-label": "Xabar" });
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
    files.forEach((f, i) => fileRow.append(h("span", { class: "chip" }, "📎 " + f.name, h("button", { type: "button", class: "x", style: { border: 0, background: "none" }, "aria-label": "Olib tashlash", onclick: () => { files.splice(i, 1); drawFiles(); } }, "×"))));
  };
  const autoGrow = () => { ta.style.height = "auto"; ta.style.height = Math.min(240, ta.scrollHeight) + "px"; };
  ta.addEventListener("input", autoGrow);
  ta.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && state.settings.sendOnEnter !== false && !e.isComposing) { e.preventDefault(); send(); }
  });

  const sendBtn = h("button", { class: "icon-btn accent", type: "button", "aria-label": "Yuborish", onclick: () => (ctrl ? stop() : send()) }, icon("send"));
  const rec = new Recorder();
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
        h("span", { class: "spacer" }), modelButton(), voiceBtn, micBtn, sendBtn)),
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
    for (const m of messages) list.append(m.role === "user" ? userBubble(m.content) : aiBubble(m.content, { attachments: m.attachments, model: m.model }));
    setTimeout(scroll, 30);
  } else {
    const hr = new Date().getHours();
    const greet = hr < 5 ? "Xayrli tun" : hr < 12 ? "Xayrli tong" : hr < 18 ? "Xayrli kun" : "Xayrli kech";
    composer.classList.add("hero-composer");
    wrap.append(h("div", { class: "welcome" },
      h("h1", {}, starLogo("mark welcome-mark"), `${greet}, ${displayName()}`),
      h("h2", {}, "Yozing, gapiring yoki studiyani tanlang — AFEKS qolganini qiladi."),
      composer,
      h("div", { class: "quick" }, CAPS.map((c) => h("button", { type: "button", title: c.d, onclick: () => {
        if (c.id === "voice") return voiceMode(sendFromVoice);
        if (c.prompt || c.route === "/app") { ta.value = c.prompt; autoGrow(); ta.focus(); return; }
        go(c.route);
      } }, icon(c.icon), c.t)))), list);
  }
  if (id) mainEl.append(composer);
  ta.focus();
  if (new URLSearchParams(query).get("voice")) setTimeout(() => voiceMode(sendFromVoice), 300);

  function stop() { ctrl?.abort(); }
  function setBusy(b) {
    sendBtn.replaceChildren(icon(b ? "stop" : "send"));
    sendBtn.setAttribute("aria-label", b ? "To‘xtatish" : "Yuborish");
  }

  async function send(textArg, { fromVoice = false } = {}) {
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
      return await mediaInChat(it.kind, clean, raw);
    }

    let content = raw;
    if (files.length) {
      content += "\n\n" + files.map((f) => `--- Fayl: ${f.name} ---\n${f.text.slice(0, 60_000)}`).join("\n\n");
    }
    const sentFiles = files.splice(0);
    drawFiles();
    list.append(userBubble(raw, sentFiles));
    messages.push({ role: "user", content });
    scroll();
    try { await ensureChat(raw); await saveMsg({ role: "user", content }); }
    catch (e) { toast("Chat saqlanmadi: " + e.message, "bad"); }
    return await answer({ fromVoice });
  }

  async function answer({ fromVoice = false } = {}) {
    const notes = [];
    let text = "", modelLabel = "";
    const bubble = aiBubble("", { loading: true, notes });
    list.append(bubble);
    scroll();
    ctrl = new AbortController();
    setBusy(true);
    const modelName = MODELS.find((m) => m.id === state.settings.model)?.name ?? "AFEKS 2.5";
    try {
      await apiStream("chat", {
        model: state.settings.model, messages: messages.map(({ role, content }) => ({ role, content })),
        temperature: state.settings.temperature, instructions: state.settings.instructions, language: state.settings.language,
      }, (ev) => {
        if (ev.t === "delta") { text += ev.v; bubble.set(text); if (view.scrollHeight - view.scrollTop - view.clientHeight < 200) scroll(); }
        else if (ev.t === "meta") modelLabel = `${modelName} · ${ev.provider}`;
        else if (ev.t === "switch") { notes.push(`${ev.from} javob bermadi — keyingi model davom ettirmoqda`); bubble.set(text); }
        else if (ev.t === "error") throw new Error(ev.error);
      }, ctrl.signal);
    } catch (e) {
      if (e.name === "AbortError") { if (!text) text = "_To‘xtatildi._"; }
      else { if (!text) { bubble.remove(); needCredits(e); ctrl = null; setBusy(false); return null; } notes.push("Uzilish: " + e.message); }
    }
    ctrl = null;
    setBusy(false);
    const am = { role: "assistant", content: text, model: modelLabel };
    messages.push(am);
    bubble.replaceWith(aiBubble(text, { model: modelLabel, notes, onRegen: regen }));
    scroll();
    if (chatId) saveMsg(am);
    if (state.settings.autoSpeak && !fromVoice) speech.speak(text);
    return text;
  }

  async function regen() {
    if (ctrl) return;
    const last = list.lastElementChild;
    if (messages.at(-1)?.role === "assistant") { messages.pop(); last?.remove(); }
    await answer();
  }

  async function mediaInChat(kind, prompt, raw) {
    list.append(userBubble(raw));
    const bubble = aiBubble(kind === "image" ? "Rasm chizilmoqda…" : "Video yaratilmoqda… (1–2 daqiqa)", { loading: true });
    list.append(bubble);
    scroll();
    try {
      await ensureChat(raw, kind);
      await saveMsg({ role: "user", content: raw });
      let atts, txt;
      if (kind === "image") {
        const d = await api("image", { prompt, aspect: "1:1", count: 1 });
        atts = d.images.map((i) => ({ type: "image", url: i.url, prompt: d.prompt }));
        txt = `Tayyor! **Prompt:** ${d.prompt}`;
      } else {
        const d = await api("video", { prompt, duration: 5 });
        atts = [{ type: "video", url: d.url }];
        txt = `Video tayyor (${d.provider}).`;
      }
      bubble.replaceWith(aiBubble(txt, { attachments: atts, model: kind }));
      await saveMsg({ role: "assistant", content: txt, attachments: atts, model: kind });
    } catch (e) {
      bubble.replaceWith(aiBubble("Afsus, hozir bajarib bo‘lmadi: " + e.message, {}));
      if (e.code === "credits") needCredits(e);
    }
    scroll();
    return null;
  }

  async function sendFromVoice(text) { return await send(text, { fromVoice: true }); }

  // Klaviatura
  view.parentElement.onkeydown = (e) => { if (e.key === "Escape" && ctrl) stop(); };
}

// ---------------------------------------------------------------- ovozli rejim
function voiceMode(sendFn) {
  let active = true;
  const rec = new Recorder();
  const orb = h("div", { class: "orb" });
  const status = h("b", { style: { fontSize: "20px" } }, "Tinglayapman…");
  const said = h("div", { class: "vt" });
  const close = () => { active = false; rec.stop(); speech.stop(); ov.remove(); };
  const ov = h("div", { class: "voice-overlay", role: "dialog", "aria-label": "Ovozli suhbat" },
    orb, status, said,
    h("div", { class: "row", style: { justifyContent: "center" } },
      h("button", { class: "btn", type: "button", style: { background: "#1B1E27", color: "#fff", borderColor: "#2E3240" }, onclick: () => { speech.stop(); listen(); } }, icon("mic"), "Gapirishni boshlash"),
      h("button", { class: "btn", type: "button", style: { background: "#fff", color: "#111318" }, onclick: close }, icon("x"), "Yakunlash")),
    h("small", { style: { color: "#9AA1AF" } }, "Gapirib bo‘lgach 1–2 soniya jim turing — AFEKS o‘zi javob beradi."));
  document.body.append(ov);

  async function listen() {
    if (!active) return;
    try {
      orb.className = "orb listening"; status.textContent = "Tinglayapman…";
      await rec.start(async () => {
        if (!active) return;
        const blob = await rec.stop();
        orb.className = "orb thinking"; status.textContent = "O‘ylayapman…";
        try {
          const text = (await transcribe(blob)).trim();
          if (!text) { listen(); return; }
          said.textContent = "“" + text + "”";
          const reply = await sendFn(text);
          if (!active) return;
          if (!reply) { listen(); return; }
          orb.className = "orb"; status.textContent = "Gapiryapman…";
          speech.speak(reply, () => active && listen());
        } catch (e) { status.textContent = "Xato: " + e.message; setTimeout(listen, 2000); }
      });
    } catch { status.textContent = "Mikrofonga ruxsat bering"; }
  }
  listen();
}

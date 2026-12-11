// AFEKS Ovoz studiyasi — ElevenLabs uslubida: matndan nutq, ovoz klonlash, ovozlar kutubxonasi, tarix.
import { h, icon, state, sb, toast, api, ago, VOICES, Recorder, saveSettings } from "./core.js";
import { shell } from "./shell.js";

const MAX = 2500;
const STYLES = [["tabiiy", "✨ AI hissiyot (avto)"], ["xotirjam", "Xotirjam"], ["quvnoq", "Quvnoq"], ["jiddiy", "Jiddiy (diktor)"], ["hikoya", "Hikoyachi"], ["sekin", "Sekin va aniq"]];
const SCRIPT = "Salom! Bugun kun juda yaxshi o‘tyapti. Ertalab do‘stim bilan choy ichdik, keyin ishga keldim. Rostini aytsam, yangi loyiha meni juda qiziqtiryapti — natijasini ko‘rishga shoshilyapman. Sizchi, bugun nima rejalaringiz bor? Kechqurun vaqtingiz bo‘lsa, albatta qo‘ng‘iroq qiling!";
const TABS = [["tts", "Matndan nutq", "wave"], ["clone", "Ovoz klonlash", "mic"], ["voices", "Mening ovozlarim", "speaker"], ["history", "Tarix", "refresh"]];
const cloneReady = () => !!(state.appSettings.clone_cloud || String(state.appSettings.voicestudio_url ?? "").trim() || String(state.appSettings.clone_url ?? "").trim());

export async function voiceView(tab = "tts") {
  const view = shell("voice", "Ovoz studiyasi");
  if (!TABS.some(([k]) => k === tab)) tab = "tts";
  const { data: mine } = await sb.from("voices").select("id,name,audio_url,created_at").eq("user_id", state.user.id).order("created_at", { ascending: false });
  const voices = mine ?? [];
  const body = h("div", { class: "vs-body" });
  view.append(h("div", { class: "wrap vs" },
    h("div", { class: "vs-head" },
      h("div", { class: "col", style: { gap: "4px" } }, h("h1", { style: { margin: 0 } }, "Ovoz studiyasi"),
        h("p", { class: "muted", style: { margin: 0 } }, "Matnni tabiiy ovozga aylantiring yoki o‘z ovozingizni klonlab, istalgan matnni shu ovozda gapirtiring.")),
      h("span", { class: "spacer" }),
      h("span", { class: "vs-status " + (cloneReady() ? "on" : "") }, h("i"), cloneReady() ? "Klon server ulangan" : "Klon server ulanmagan")),
    h("nav", { class: "vs-tabs", role: "tablist" }, TABS.map(([k, l, ic]) => h("a", { href: `#/voice/${k}`, role: "tab", class: k === tab ? "on" : "", "aria-selected": String(k === tab) }, icon(ic), l))),
    body));
  if (tab === "tts") ttsTab(body, voices);
  if (tab === "clone") cloneTab(body);
  if (tab === "voices") voicesTab(body, voices);
  if (tab === "history") historyTab(body);
}

// ------------------------------------------------------------- Matndan nutq
function ttsTab(body, voices) {
  const pre = sessionStorage.getItem("afeks-vs-voice");
  sessionStorage.removeItem("afeks-vs-voice");
  const f = { voice: pre || state.settings.voice || "Kore", style: "tabiiy", speed: 1 };
  const ta = h("textarea", { class: "vs-text", maxlength: String(MAX), placeholder: "Bu yerga matn yozing yoki joylang. Masalan: Assalomu alaykum! AFEKS Design ovoz studiyasiga xush kelibsiz…", "aria-label": "Matn" });
  ta.value = sessionStorage.getItem("afeks-vs-text") ?? "";
  const count = h("small", { class: "muted" });
  const upd = () => { count.textContent = `${ta.value.length} / ${MAX}`; sessionStorage.setItem("afeks-vs-text", ta.value); };
  ta.oninput = upd; upd();
  const out = h("div", { class: "vs-out" });
  const gen = h("button", { class: "btn primary lg", type: "button" }, icon("bolt"), "Ovoz yaratish");
  gen.onclick = async () => {
    const text = ta.value.trim();
    if (text.length < 2) { ta.focus(); return toast("Matn yozing."); }
    const isClone = f.voice.startsWith("clone:");
    if (isClone && !cloneReady()) return toast("Klon server hozir ulanmagan. Tayyor ovozlardan birini tanlang.", "bad");
    gen.disabled = true; gen.replaceChildren(h("span", { class: "spinner sm" }), isClone ? "Klon ovoz tayyorlanmoqda… (30–90 s)" : "Tayyorlanmoqda…");
    try {
      const r = await api("voice-gen", { text, voice: f.voice, style: f.style, speed: f.speed, idem: crypto.randomUUID() });
      out.prepend(resultCard({ url: r.url, prompt: text, model: r.voice, created_at: new Date().toISOString() }, true));
    } catch (e) { toast(e.message, "bad"); }
    finally { gen.disabled = false; gen.replaceChildren(icon("bolt"), "Ovoz yaratish"); }
  };

  const voiceList = h("div", { class: "vs-voices", role: "radiogroup", "aria-label": "Ovoz" });
  const drawVoices = () => voiceList.replaceChildren(
    ...(voices.length ? [h("small", { class: "vs-sub" }, "Mening ovozlarim")] : []),
    ...voices.map((v) => vItem("clone:" + v.id, v.name, cloneReady() ? "Klon ovoz" : "Klon · server ulanmagan", true)),
    h("small", { class: "vs-sub" }, "Tayyor ovozlar"),
    ...VOICES.map(([id, label]) => { const [n, d] = String(label).split(" — "); return vItem(id, n, d ?? "", false); }));
  const vItem = (id, name, desc, clone) => h("button", { type: "button", role: "radio", "aria-checked": String(f.voice === id), class: "vs-voice" + (f.voice === id ? " on" : ""), onclick: () => { f.voice = id; drawVoices(); } },
    h("span", { class: "vs-av" + (clone ? " clone" : "") }, (name[0] ?? "?").toUpperCase()), h("span", { class: "col", style: { gap: "1px", minWidth: 0 } }, h("b", {}, name), h("small", { class: "muted" }, desc)), f.voice === id ? icon("check") : null);
  drawVoices();
  const styleSeg = h("div", { class: "vs-chips" });
  const drawStyle = () => styleSeg.replaceChildren(...STYLES.map(([k, l]) => h("button", { type: "button", class: "chip" + (f.style === k ? " on" : ""), onclick: () => { f.style = k; drawStyle(); } }, l)));
  drawStyle();
  const spVal = h("small", { class: "muted" }, "1.00×");
  const speed = h("input", { type: "range", min: "0.7", max: "1.5", step: "0.05", value: "1", "aria-label": "Tezlik", oninput: (e) => { f.speed = Number(e.target.value); spVal.textContent = f.speed.toFixed(2) + "×"; } });

  body.append(h("div", { class: "vs-grid" },
    h("div", { class: "vs-main" },
      h("div", { class: "vs-editor" }, ta, h("div", { class: "vs-bar" }, count, h("span", { class: "spacer" }), gen)),
      out),
    h("aside", { class: "vs-side" },
      h("h3", {}, "Ovoz"), voiceList,
      h("h3", {}, "Uslub"), h("small", { class: "muted" }, "AI hissiyot: matn mazmuniga qarab quvonch, hayrat, jiddiylik va pauzalarni o‘zi qo‘yadi (klon ovozda ham)."), styleSeg,
      h("h3", {}, "Tezlik ", spVal), speed,
      h("a", { class: "btn ghost", href: "#/voice/clone", style: { marginTop: "6px" } }, icon("plus"), "O‘z ovozimni qo‘shish"))));
  loadRecent(out);
}

async function loadRecent(out) {
  const { data } = await sb.from("generations").select("id,prompt,model,result_url,created_at").eq("user_id", state.user.id).eq("kind", "voice").eq("status", "ok").not("result_url", "is", null).order("created_at", { ascending: false }).limit(5);
  (data ?? []).forEach((g) => out.append(resultCard(g)));
}

function resultCard(g, fresh = false) {
  const audio = h("audio", { src: g.result_url ?? g.url, controls: true, preload: "metadata", autoplay: fresh || undefined });
  return h("div", { class: "vs-res" + (fresh ? " fresh" : "") },
    h("div", { class: "row", style: { gap: "8px" } }, h("span", { class: "vs-av sm" }, icon("wave")), h("b", { class: "grow lib-title" }, String(g.prompt ?? "").slice(0, 140)),
      h("small", { class: "muted" }, [String(g.model ?? "").split(" · ").pop(), ago(g.created_at)].filter(Boolean).join(" · "))),
    h("div", { class: "row", style: { gap: "8px" } }, audio,
      h("a", { class: "icon-btn", href: g.result_url ?? g.url, download: "afeks-ovoz.wav", target: "_blank", rel: "noopener", "aria-label": "Yuklab olish", title: "Yuklab olish" }, icon("download"))));
}

// ------------------------------------------------------------- Ovoz klonlash
function cloneTab(body) {
  let blob = null, sec = 0, timer = null, mode = "rec";
  const rec = new Recorder();
  const name = h("input", { class: "input", maxlength: "40", placeholder: "Masalan: Mening ovozim", "aria-label": "Ovoz nomi" });
  const desc = h("input", { class: "input", maxlength: "80", placeholder: "Ixtiyoriy: erkak, yosh, xotirjam…", "aria-label": "Tavsif" });
  const consent = h("input", { type: "checkbox", id: "vs-consent" });
  const preview = h("div", { class: "vs-preview" });
  const time = h("b", { class: "mono vs-time" }, "0:00");
  const save = h("button", { class: "btn primary lg", type: "button", disabled: true }, icon("check"), "Ovozni saqlash");
  const ready = () => { save.disabled = !(blob && consent.checked && sec >= 6); };
  consent.onchange = ready;
  const setBlob = (b, seconds) => { blob = b; sec = seconds; preview.replaceChildren(h("audio", { src: URL.createObjectURL(b), controls: true })); ready(); };

  const recBtn = h("button", { class: "vs-rec", type: "button", "aria-label": "Yozishni boshlash" }, icon("mic"));
  recBtn.onclick = async () => {
    if (rec.rec?.state === "recording") {
      const b = await rec.stop(); clearInterval(timer); recBtn.classList.remove("on");
      if (sec < 6) toast("Kamida 10–30 soniya yozing.", "bad");
      return setBlob(b, sec);
    }
    try { await rec.start(); } catch { return toast("Mikrofonga ruxsat bering.", "bad"); }
    sec = 0; time.textContent = "0:00"; recBtn.classList.add("on");
    timer = setInterval(() => { sec++; time.textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`; if (sec >= 60) recBtn.click(); }, 1000);
  };
  const file = h("input", { type: "file", accept: "audio/*", hidden: true, onchange: async (e) => {
    const fl = e.target.files?.[0]; if (!fl) return;
    if (fl.size > 10 * 1024 * 1024) return toast("Fayl 10 MB dan oshmasin.", "bad");
    const dur = await new Promise((res) => { const a = new Audio(URL.createObjectURL(fl)); a.onloadedmetadata = () => res(a.duration || 0); a.onerror = () => res(0); });
    if (dur && dur < 6) return toast("Namuna kamida 10 soniya bo‘lsin.", "bad");
    setBlob(fl, Math.round(dur || 15));
    time.textContent = fl.name.slice(0, 40);
  } });
  const recPane = h("div", { class: "vs-recpane" },
    h("small", { class: "muted" }, "Quyidagi matnni tinch joyda, do‘stingiz bilan gaplashayotgandek odatdagi tezlik va ohangda o‘qing (20–30 soniya). Sekin yoki «diktor» bo‘lib o‘qimang — klon aynan siz qanday gapirsangiz, shunday gapiradi:"),
    h("blockquote", { class: "clone-text" }, SCRIPT),
    h("div", { class: "row", style: { gap: "14px" } }, recBtn, time));
  const upPane = h("div", { class: "vs-recpane" },
    h("button", { class: "vs-drop", type: "button", onclick: () => file.click() }, icon("upload"), h("b", {}, "Audio faylni tanlang"), h("small", { class: "muted" }, "MP3, WAV, M4A · 10–60 soniya · 10 MB gacha · faqat bitta odam ovozi, shovqinsiz")),
    file, time);
  const pane = h("div", {});
  const modeSeg = h("div", { class: "seg" });
  const drawMode = () => { modeSeg.replaceChildren(...[["rec", "Yozib olish"], ["up", "Fayl yuklash"]].map(([k, l]) => h("button", { type: "button", class: mode === k ? "on" : "", onclick: () => { mode = k; drawMode(); } }, l))); pane.replaceChildren(mode === "rec" ? recPane : upPane); };
  drawMode();

  save.onclick = async () => {
    if (!blob) return;
    save.disabled = true;
    const ext = /mpeg|mp3/.test(blob.type) ? "mp3" : /wav/.test(blob.type) ? "wav" : /mp4|m4a|aac/.test(blob.type) ? "m4a" : "webm";
    const path = `${state.user.id}/voices/${Date.now()}.${ext}`;
    const up = await sb.storage.from("media").upload(path, blob, { contentType: blob.type || "audio/webm" });
    if (up.error) { ready(); return toast(up.error.message, "bad"); }
    const nm = (name.value.trim() || "Mening ovozim") + (desc.value.trim() ? ` — ${desc.value.trim()}` : "");
    const { data, error } = await sb.from("voices").insert({ user_id: state.user.id, name: nm.slice(0, 120), audio_url: sb.storage.from("media").getPublicUrl(path).data.publicUrl, ref_text: mode === "rec" ? SCRIPT : "" }).select("id").single();
    if (error) { ready(); return toast(error.message, "bad"); }
    toast("Ovoz saqlandi! Endi uni «Matndan nutq»da tanlang.");
    sessionStorage.setItem("afeks-vs-voice", "clone:" + data.id);
    location.hash = "#/voice/tts";
  };

  body.append(h("div", { class: "vs-clone" },
    h("div", { class: "vs-card" },
      h("h3", {}, "1. Ovoz namunasi"), modeSeg, pane, preview),
    h("div", { class: "vs-card" },
      h("h3", {}, "2. Ovoz ma’lumotlari"),
      h("label", { class: "vs-field" }, h("span", {}, "Nomi"), name),
      h("label", { class: "vs-field" }, h("span", {}, "Tavsif"), desc),
      h("label", { class: "vs-consent", for: "vs-consent" }, consent, h("span", {}, "Bu mening ovozim yoki egasidan yozma ruxsat olganman. Boshqa odamni aldash yoki uning nomidan gapirish uchun ishlatmayman.")),
      !cloneReady() ? h("div", { class: "note" }, icon("shield"), "Klon server hozir ulanmagan. Ovozingiz saqlanadi va server ulanishi bilan shu ovozda gapira boshlaydi.") : null,
      save,
      h("small", { class: "muted" }, "Maslahat: mikrofonni og‘izdan 15–20 sm uzoqda tuting, fon musiqasi va aks-sado bo‘lmasin. Namuna qanchalik toza bo‘lsa, klon shunchalik o‘xshash chiqadi."))));
}

// ------------------------------------------------------------- Mening ovozlarim
function voicesTab(body, voices) {
  if (!voices.length) {
    body.append(h("div", { class: "vs-empty" }, icon("mic"), h("h3", {}, "Hali klon ovoz yo‘q"), h("p", { class: "muted" }, "15–30 soniyalik namuna yozing — AFEKS istalgan matnni shu ovozda o‘qiydi."), h("a", { class: "btn primary", href: "#/voice/clone" }, icon("plus"), "Ovoz qo‘shish")));
    return;
  }
  body.append(h("div", { class: "vs-cards" }, voices.map((v) => h("div", { class: "vs-card vs-vcard" },
    h("div", { class: "row", style: { gap: "10px" } }, h("span", { class: "vs-av clone" }, (v.name[0] ?? "?").toUpperCase()), h("div", { class: "col grow", style: { gap: "2px", minWidth: 0 } }, h("b", {}, v.name), h("small", { class: "muted" }, "Klon · " + ago(v.created_at)))),
    h("audio", { src: v.audio_url, controls: true, preload: "none" }),
    h("div", { class: "row", style: { gap: "8px", flexWrap: "wrap" } },
      h("button", { class: "btn primary sm", type: "button", onclick: () => { sessionStorage.setItem("afeks-vs-voice", "clone:" + v.id); location.hash = "#/voice/tts"; } }, icon("wave"), "Ishlatish"),
      h("button", { class: "btn sm", type: "button", onclick: async () => { await saveSettings({ voice: "clone:" + v.id }); toast("Chat va videolar uchun asosiy ovoz qilindi."); } }, icon("star"), "Asosiy ovoz"),
      h("span", { class: "spacer" }),
      h("button", { class: "icon-btn danger", type: "button", "aria-label": "O‘chirish", onclick: async () => { if (!confirm(`«${v.name}» ovozi o‘chirilsinmi? Buni qaytarib bo‘lmaydi.`)) return; await sb.from("voices").delete().eq("id", v.id); if (state.settings.voice === "clone:" + v.id) await saveSettings({ voice: "Kore" }); voiceView("voices"); } }, icon("trash")))))));
}

// ------------------------------------------------------------- Tarix
async function historyTab(body) {
  const list = h("div", { class: "vs-out" }, h("div", { class: "spinner" }));
  body.append(list);
  const { data } = await sb.from("generations").select("id,prompt,model,result_url,created_at").eq("user_id", state.user.id).eq("kind", "voice").eq("status", "ok").not("result_url", "is", null).order("created_at", { ascending: false }).limit(60);
  list.replaceChildren(...((data ?? []).length ? data.map((g) => resultCard(g)) : [h("p", { class: "muted" }, "Hali yaratilgan audio yo‘q.")]));
}

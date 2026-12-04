// Bosh sahifa va kirish
import { h, $, icon, starLogo, logo, state, sb, go, toast, CONFIG, configured } from "./core.js";
import { CAPS, MODELS } from "./shell.js";

function nav() {
  return h("header", { style: { borderBottom: "1px solid var(--line)" } },
    h("div", { class: "land-nav" },
      logo("#/"),
      h("nav", { "aria-label": "Asosiy" },
        h("a", { href: "#imk" }, "Imkoniyatlar"), h("a", { href: "#modellar" }, "Modellar"), h("a", { href: "#narx" }, "Tariflar")),
      h("span", { class: "spacer" }),
      state.user
        ? h("a", { class: "btn primary", href: "#/app" }, "Ilovani ochish")
        : [h("a", { class: "btn ghost", href: "#/login" }, "Kirish"), h("a", { class: "btn dark", href: "#/login?signup=1" }, "Bepul boshlash")]));
}

export function landing() {
  const app = $("#app");
  app.innerHTML = "";
  const lim = state.appSettings.limits ?? {};
  const costs = state.appSettings.costs ?? {};
  const plan = (id, title, hot, feats) => h("article", { class: "price-card" + (hot ? " hot" : "") },
    h("div", { class: "row" }, h("h3", { style: { fontSize: "22px" } }, title), hot ? h("span", { class: "badge acc" }, "Ko‘p tanlanadi") : null),
    h("div", { class: "p" }, id === "free" ? "0 so‘m" : (() => { const t = (state.appSettings.topup ?? []).find((x) => x.plan === id); return t ? Number(t.amount_uzs).toLocaleString("ru-RU") + " so‘m / oy" : "Admin bilan kelishiladi"; })()),
    h("ul", {}, feats.map((f) => h("li", {}, f))),
    h("a", { class: "btn " + (hot ? "primary" : ""), href: state.user ? "#/settings/billing" : "#/login?signup=1", style: { marginTop: "auto" } }, id === "free" ? "Bepul boshlash" : "Tanlash"));

  app.append(
    nav(),
    h("section", { class: "hero" },
      h("img", { src: new URL("./brand/mark-256.png", import.meta.url).href, alt: "", style: { width: "84px", height: "84px" } }),
      h("span", { class: "pill" }, icon("bolt"), "Yangi: AFEKS 3.5 Pro — ikki model birga fikrlaydi"),
      h("h1", {}, "Rasm, video, prezentatsiya va ilmiy ish — bitta chatda"),
      h("p", { class: "lead" }, "AFEKS Design o‘zbek tilini tushunadi. Yozing yoki gapiring: u rasm chizadi, video yasaydi, slaydlarni diktor ovozi bilan tayyorlaydi va mavzuni internetdan izlab, haqiqiy manbalar bilan referat yozadi."),
      h("div", { class: "row", style: { justifyContent: "center" } },
        h("a", { class: "btn primary lg", href: state.user ? "#/app" : "#/login?signup=1" }, state.user ? "Davom etish" : "Bepul boshlash"),
        h("a", { class: "btn lg", href: "#imk" }, "Nimalar qila oladi?")),
      h("p", { class: "muted", style: { margin: 0, fontSize: "14px" } }, `Ro‘yxatdan o‘tganda ${lim.free?.credits_month ?? 30} kredit sovg‘a · Google yoki Telegram bilan 10 soniyada`)),

    h("section", { class: "sec", id: "imk" },
      h("h2", {}, "AFEKS nimalar qila oladi"),
      h("p", { class: "sub" }, "Har bir kartani bosing — o‘sha studiya ochiladi. Hammasi bitta akkaunt va bitta tarixda saqlanadi."),
      h("div", { class: "grid" }, CAPS.map((c) => h("a", { class: "cap", href: state.user ? "#" + c.route : "#/login" },
        h("div", { class: "ic" }, icon(c.icon)), h("h3", {}, c.t), h("p", {}, c.d))))),

    h("section", { class: "dark-band", id: "modellar" },
      h("div", { class: "sec" },
        h("h2", {}, "Uch model. Birini biri to‘ldiradi."),
        h("p", { class: "sub" }, "Bir model javob bermasa, keyingisi aynan to‘xtagan joydan davom ettiradi — javob hech qachon yarim yo‘lda qolmaydi."),
        h("div", { class: "models" },
          h("div", { class: "model-card" }, h("span", { class: "badge acc", style: { alignSelf: "flex-start" } }, "Bepul"),
            h("h3", {}, MODELS[0].name), h("p", { style: { margin: 0 } }, "Tez va yengil. Kundalik savollar, matn, tarjima, kod."),
            h("ul", {}, h("li", {}, "Bir nechta model zanjiri — javob uzilmaydi"), h("li", {}, "Soniyalarda javob"), h("li", {}, "Ovozli suhbat"))),
          h("div", { class: "model-card pro" }, h("span", { class: "badge acc", style: { alignSelf: "flex-start" } }, `${costs.chat_3_5_pro ?? 1} kredit / javob`),
            h("h3", {}, MODELS[1].name), h("p", { style: { margin: 0 } }, "Avval tezkor model reja tuzadi, keyin kuchli model chuqur javob yozadi."),
            h("ul", {}, h("li", {}, "Murakkab tahlil, ilmiy ish, biznes-reja"), h("li", {}, "Uzun javoblar (8 000 tokengacha)"), h("li", {}, "Assignmentlarda yozuvchi model")))))),

    h("section", { class: "sec band", style: { maxWidth: "none" } },
      h("div", { style: { maxWidth: "1200px", margin: "0 auto" } },
        h("h2", {}, "Qanday ishlaydi"),
        h("div", { class: "grid", style: { marginTop: "24px" } },
          [["1", "Kiring", "Google, Telegram yoki email orqali."], ["2", "Yozing yoki gapiring", "Mikrofon tugmasi — ovozingiz matnga aylanadi."], ["3", "Studiyani tanlang", "Chat, rasm, video, slayd yoki assignment."], ["4", "Yuklab oling", "PNG, MP4, WebM, PDF, Word — yoki havola bilan ulashing."]]
            .map(([n, t, d]) => h("div", { class: "col", style: { borderTop: "2px solid var(--ink)", paddingTop: "14px" } },
              h("b", { style: { color: "var(--accent)", fontFamily: "var(--display)" } }, n + "-qadam"), h("b", { style: { fontSize: "18px" } }, t), h("span", { class: "muted" }, d)))))),

    h("section", { class: "sec", id: "narx" },
      h("h2", {}, "Tariflar"),
      h("p", { class: "sub" }, "Oylik tarif yoki faqat kerakli kreditni sotib oling. Promo-kod bilan Pro’ni bepul sinab ko‘ring."),
      h("div", { class: "grid" },
        plan("free", "Bepul", false, [`${lim.free?.credits_month ?? 30} kredit`, `Daqiqasiga ${lim.free?.per_minute ?? 6}, kuniga ${lim.free?.per_day ?? 60} so‘rov`, "AFEKS 2.5 cheksiz", "Rasm, slayd, assignment"]),
        plan("pro", "Pro", true, [`${lim.pro?.credits_month ?? 600} kredit / oy`, `Daqiqasiga ${lim.pro?.per_minute ?? 20} so‘rov`, "AFEKS 3.1 Pro", "AI video", "Ustuvor navbat"]),
        plan("ultra", "Ultra", false, [`${lim.ultra?.credits_month ?? 3000} kredit / oy`, `Daqiqasiga ${lim.ultra?.per_minute ?? 60} so‘rov`, "AFEKS 3.5 Pro — eng kuchli", "Klon ovoz, uzun assignmentlar"]))),

    h("section", { class: "sec" }, h("div", { class: "cta-box" },
      h("h2", {}, "Birinchi prezentatsiyangizni hoziroq yarating"),
      h("p", {}, "Ro‘yxatdan o‘tish 10 soniya."),
      h("a", { class: "btn lg", href: state.user ? "#/slides" : "#/login?signup=1" }, "Boshlash"))),

    h("footer", { class: "land-foot" }, h("div", { class: "in" },
      h("span", {}, "© 2026 AFEKS COMPANY · AFEKS Design"),
      h("div", { class: "row", style: { gap: "18px" } },
        h("a", { href: "https://t.me/amirhonsh", target: "_blank", rel: "noopener" }, "Telegram: @amirhonsh"),
        h("a", { href: "#/terms" }, "Foydalanish shartlari"), h("a", { href: "#/privacy" }, "Maxfiylik")))));
}

const AUTH = () => `${CONFIG.SUPABASE_URL}/functions/v1/afeks-auth`;
async function authCall(path, body) {
  const r = await fetch(`${AUTH()}/${path}`, { method: "POST", headers: { "Content-Type": "application/json", apikey: CONFIG.SUPABASE_ANON_KEY, Authorization: `Bearer ${CONFIG.SUPABASE_ANON_KEY}` }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(d.error || `Xato (${r.status})`); e.code = d.code; throw e; }
  return d;
}
async function finishWithHash(token_hash) {
  const { error } = await sb.auth.verifyOtp({ token_hash, type: "magiclink" });
  if (error) throw error;
  go("/app");
}
function loadGis() {
  if (window.google?.accounts?.id) return Promise.resolve();
  return new Promise((res, rej) => {
    const sc = document.createElement("script");
    sc.src = "https://accounts.google.com/gsi/client"; sc.async = true;
    sc.onload = () => res(); sc.onerror = () => rej(new Error("Google skripti yuklanmadi"));
    document.head.append(sc);
  });
}
const GSVG = '<svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>';

export async function login(query = "") {
  const params = new URLSearchParams(query);
  const signup = !!params.get("signup");
  let method = "email"; // email | phone
  let emailStep = "start"; // start | code | password
  const app = $("#app");
  app.innerHTML = "";
  const clientId = CONFIG.GOOGLE_CLIENT_ID || state.appSettings.google_client_id || "";

  const errBox = h("div", { class: "notice bad hidden", role: "alert" });
  const okBox = h("div", { class: "notice hidden", role: "status" });
  const showErr = (m) => { okBox.classList.add("hidden"); errBox.textContent = m; errBox.classList.remove("hidden"); };
  const showOk = (m) => { errBox.classList.add("hidden"); okBox.textContent = m; okBox.classList.remove("hidden"); };
  const clear = () => { errBox.classList.add("hidden"); okBox.classList.add("hidden"); };
  const busy = (btn, on, label) => { btn.disabled = on; btn.textContent = on ? "Kuting…" : label; };

  // ---------- Google (GIS) ----------
  const gHost = h("div", { class: "gis-host" });
  const gFallback = h("button", { class: "oauth", type: "button", onclick: () => showErr("Google oynasi ochilmadi. Brauzeringizda uchinchi tomon cookie’lari yoki reklama bloklagich Google’ni to‘sayotgan bo‘lishi mumkin.") }, h("span", { html: GSVG }), "Google orqali davom etish");
  const googleBox = h("div", { class: "gis-wrap" }, gFallback, gHost);
  if (clientId) loadGis().then(() => {
    window.google.accounts.id.initialize({
      client_id: clientId, ux_mode: "popup", auto_select: false, cancel_on_tap_outside: true, use_fedcm_for_prompt: true,
      callback: async ({ credential }) => {
        clear(); showOk("Google orqali kirilmoqda…");
        try { const d = await authCall("google", { credential }); await finishWithHash(d.token_hash); }
        catch (e) { showErr("Google orqali kirib bo‘lmadi: " + e.message); }
      },
    });
    const w = Math.min(400, Math.max(240, (googleBox.clientWidth || 360)));
    window.google.accounts.id.renderButton(gHost, { type: "standard", theme: document.documentElement.dataset.theme === "light" ? "outline" : "filled_black", size: "large", shape: "pill", text: "continue_with", logo_alignment: "center", width: w, locale: "uz" });
    googleBox.classList.add("ready");
  }).catch(() => {});

  // ---------- Email ----------
  const emailPane = h("div", { class: "col", style: { gap: "10px" } });
  let curEmail = "";
  const drawEmail = () => {
    emailPane.innerHTML = "";
    if (emailStep === "start") {
      const email = h("input", { class: "input", type: "email", autocomplete: "email", placeholder: "Email manzilingiz", required: true, value: curEmail, "aria-label": "Email" });
      const btn = h("button", { class: "btn primary lg", type: "submit", style: { width: "100%" } }, "Email bilan davom etish");
      emailPane.append(h("form", { class: "col", style: { gap: "10px" }, onsubmit: async (e) => {
        e.preventDefault(); clear();
        curEmail = email.value.trim().toLowerCase();
        busy(btn, true);
        try {
          await authCall("email-send", { email: curEmail });
          emailStep = "code"; drawEmail(); showOk(`6 xonali kod ${curEmail} manziliga yuborildi. Spam papkasini ham tekshiring.`);
        } catch (err) {
          emailStep = "password"; drawEmail();
          if (err.code !== "email_off") showOk("Kod yuborib bo‘lmadi — parol bilan davom eting.");
        } finally { busy(btn, false, "Email bilan davom etish"); }
      } }, email, btn));
      setTimeout(() => email.focus(), 30);
    } else if (emailStep === "code") {
      const code = h("input", { class: "input otp", inputmode: "numeric", autocomplete: "one-time-code", maxlength: "6", placeholder: "• • • • • •", "aria-label": "Tasdiqlash kodi" });
      const btn = h("button", { class: "btn primary lg", type: "submit", style: { width: "100%" } }, "Tasdiqlash");
      emailPane.append(h("form", { class: "col", style: { gap: "10px" }, onsubmit: async (e) => {
        e.preventDefault(); clear(); busy(btn, true);
        try { const d = await authCall("email-verify", { email: curEmail, code: code.value.trim() }); await finishWithHash(d.token_hash); }
        catch (err) { showErr(err.message); busy(btn, false, "Tasdiqlash"); }
      } }, h("small", { class: "muted" }, curEmail), code, btn,
        h("div", { class: "row", style: { justifyContent: "space-between" } }, h("button", { type: "button", class: "btn ghost sm", onclick: () => { emailStep = "start"; drawEmail(); } }, "← Boshqa email"), h("button", { type: "button", class: "btn ghost sm", onclick: () => { emailStep = "password"; drawEmail(); } }, "Parol bilan kirish"))));
      code.addEventListener("input", () => { code.value = code.value.replace(/\D/g, "").slice(0, 6); if (code.value.length === 6) code.form.requestSubmit(); });
      setTimeout(() => code.focus(), 30);
    } else {
      let isNew = signup;
      const name = h("input", { class: "input", autocomplete: "name", placeholder: "Ismingiz", "aria-label": "Ism" });
      const pass = h("input", { class: "input", type: "password", autocomplete: "current-password", placeholder: "Parol (kamida 8 belgi)", minlength: "8", required: true, "aria-label": "Parol" });
      const btn = h("button", { class: "btn primary lg", type: "submit", style: { width: "100%" } });
      const nameWrap = h("div", {}, name);
      const sw = h("button", { type: "button", class: "btn ghost sm" });
      const upd = () => { btn.textContent = isNew ? "Akkaunt yaratish" : "Kirish"; nameWrap.classList.toggle("hidden", !isNew); pass.autocomplete = isNew ? "new-password" : "current-password"; sw.textContent = isNew ? "Akkauntim bor — kirish" : "Yangi akkaunt ochish"; };
      sw.onclick = () => { isNew = !isNew; upd(); };
      emailPane.append(h("form", { class: "col", style: { gap: "10px" }, onsubmit: async (e) => {
        e.preventDefault(); clear(); btn.disabled = true;
        try {
          if (isNew) await authCall("signup", { email: curEmail, password: pass.value, name: name.value.trim() });
          const { error } = await sb.auth.signInWithPassword({ email: curEmail, password: pass.value });
          if (error) throw error;
          go("/app");
        } catch (err) {
          const m = err.message || String(err);
          showErr(/Invalid login/i.test(m) ? "Parol noto‘g‘ri yoki akkaunt yo‘q. Yangi bo‘lsangiz — “Yangi akkaunt ochish”ni bosing." : m);
        } finally { btn.disabled = false; }
      } }, h("small", { class: "muted" }, curEmail), nameWrap, pass, btn,
        h("div", { class: "row", style: { justifyContent: "space-between" } }, h("button", { type: "button", class: "btn ghost sm", onclick: () => { emailStep = "start"; drawEmail(); } }, "← Orqaga"), sw,
          h("button", { type: "button", class: "btn ghost sm", onclick: async () => {
            const { error } = await sb.auth.resetPasswordForEmail(curEmail, { redirectTo: location.origin + location.pathname });
            if (error) showErr(error.message); else showOk("Parolni tiklash havolasi yuborildi.");
          } }, "Parolni unutdim"))));
      upd();
      setTimeout(() => pass.focus(), 30);
    }
  };

  // ---------- Telefon (Telegram orqali kod) ----------
  const phonePane = h("div", { class: "col", style: { gap: "10px" } });
  let nonce = null;
  const drawPhone = (step = "start", link = "") => {
    phonePane.innerHTML = "";
    if (step === "start") {
      const phone = h("input", { class: "input", type: "tel", autocomplete: "tel", inputmode: "tel", placeholder: "+998 90 123 45 67", value: "+998 ", "aria-label": "Telefon raqam" });
      const btn = h("button", { class: "btn primary lg", type: "submit", style: { width: "100%" } }, "Kod olish");
      phonePane.append(h("form", { class: "col", style: { gap: "10px" }, onsubmit: async (e) => {
        e.preventDefault(); clear(); busy(btn, true);
        try { const d = await authCall("phone-start", { phone: phone.value }); nonce = d.nonce; drawPhone("code", d.link); window.open(d.link, "_blank", "noopener"); }
        catch (err) { showErr(err.message); busy(btn, false, "Kod olish"); }
      } }, phone, btn, h("small", { class: "muted" }, "Kod SMS emas, Telegram orqali keladi: bot sizdan raqamingizni ulashishni so‘raydi va 6 xonali kod yuboradi.")));
      setTimeout(() => { phone.focus(); phone.setSelectionRange(phone.value.length, phone.value.length); }, 30);
    } else {
      const code = h("input", { class: "input otp", inputmode: "numeric", autocomplete: "one-time-code", maxlength: "6", placeholder: "• • • • • •", "aria-label": "Telegramdan kelgan kod" });
      const btn = h("button", { class: "btn primary lg", type: "submit", style: { width: "100%" } }, "Kirish");
      phonePane.append(
        h("ol", { class: "tg-steps" }, h("li", {}, "Telegram’da ", h("a", { href: link, target: "_blank", rel: "noopener" }, "@" + (CONFIG.TELEGRAM_BOT || "bot")), " ochiladi — ", h("b", {}, "START"), " ni bosing"),
          h("li", {}, h("b", {}, "“Raqamni ulashish”"), " tugmasini bosing"), h("li", {}, "Bot yuborgan 6 xonali kodni shu yerga yozing")),
        h("a", { class: "btn lg", href: link, target: "_blank", rel: "noopener", style: { width: "100%" } }, icon("tg"), "Telegram’ni ochish"),
        h("form", { class: "col", style: { gap: "10px" }, onsubmit: async (e) => {
          e.preventDefault(); clear(); busy(btn, true);
          try { const d = await authCall("phone-verify", { nonce, code: code.value.trim() }); await finishWithHash(d.token_hash); }
          catch (err) { showErr(err.message); busy(btn, false, "Kirish"); }
        } }, code, btn),
        h("button", { type: "button", class: "btn ghost sm", onclick: () => drawPhone() }, "← Boshqa raqam"));
      code.addEventListener("input", () => { code.value = code.value.replace(/\D/g, "").slice(0, 6); if (code.value.length === 6) code.form.requestSubmit(); });
    }
  };

  const seg = h("div", { class: "seg auth-seg", role: "tablist" });
  const pane = h("div", {});
  const drawSeg = () => {
    seg.replaceChildren(...[["email", "Email", "mail"], ["phone", "Telefon", "tg"]].map(([v, l, ic]) => h("button", { type: "button", role: "tab", "aria-selected": String(v === method), class: v === method ? "on" : "", onclick: () => { method = v; clear(); drawSeg(); } }, icon(ic), l)));
    pane.replaceChildren(method === "email" ? emailPane : phonePane);
  };
  drawEmail(); drawPhone(); drawSeg();

  // Telegram widget (ixtiyoriy, domen BotFather’da ulangan bo‘lsa ishlaydi)
  const tgBox = h("div", { class: "tg-widget" });
  window.onTelegramAuth = async (user) => {
    try { const r = await fetch(`${CONFIG.SUPABASE_URL}/functions/v1/afeks/telegram-auth`, { method: "POST", headers: { "Content-Type": "application/json", apikey: CONFIG.SUPABASE_ANON_KEY, Authorization: `Bearer ${CONFIG.SUPABASE_ANON_KEY}` }, body: JSON.stringify(user) });
      const d = await r.json(); if (!r.ok) throw new Error(d.error || "Telegram xatosi"); await finishWithHash(d.token_hash);
    } catch (e) { showErr("Telegram orqali kirib bo‘lmadi: " + e.message); }
  };
  if (CONFIG.TELEGRAM_BOT) {
    const sc = document.createElement("script");
    sc.async = true; sc.src = "https://telegram.org/js/telegram-widget.js?22";
    sc.setAttribute("data-telegram-login", CONFIG.TELEGRAM_BOT); sc.setAttribute("data-size", "medium"); sc.setAttribute("data-radius", "14");
    sc.setAttribute("data-onauth", "onTelegramAuth(user)"); sc.setAttribute("data-request-access", "write");
    tgBox.append(sc);
  }

  const card = h("div", { class: "card2" },
    h("div", { style: { display: "flex", justifyContent: "center" } }, starLogo("welcome-mark")),
    h("h1", {}, signup ? "AFEKS’ga xush kelibsiz" : "Qaytganingizdan xursandmiz"),
    h("p", { class: "sub" }, signup ? "Akkaunt oching — bepul kreditlar sovg‘a." : "Davom etish uchun kiring yoki ro‘yxatdan o‘ting."),
    errBox, okBox, googleBox,
    h("div", { class: "or" }, "yoki"), seg, pane,
    h("div", { class: "or" }, "Telegram akkaunti bilan"), tgBox,
    h("div", { class: "auth-feats" }, ["Chat", "Rasm", "Video", "Prezentatsiya", "Assignment", "Ovozli suhbat"].map((t) => h("span", {}, t))));

  app.append(h("div", { class: "auth2" },
    h("div", { class: "row", style: { width: "100%", maxWidth: "1100px" } }, logo("#/"), h("span", { class: "spacer" }), h("a", { class: "btn ghost sm", href: "#/" }, "Bosh sahifa")),
    card,
    h("footer", {}, "Davom etish orqali ", h("a", { href: "#/terms" }, "Foydalanish shartlari"), " va ", h("a", { href: "#/privacy" }, "Maxfiylik siyosati"), "ga rozilik bildirasiz.")));
}

export function setupNeeded() {
  const app = $("#app");
  app.innerHTML = "";
  app.append(h("div", { class: "sec", style: { maxWidth: "720px" } },
    logo("#/"),
    h("h1", { style: { margin: "32px 0 12px" } }, "Sayt sozlanmoqda"),
    h("p", { class: "muted" }, "Server (Supabase) hali ulanmagan. Admin assets/config.js faylida SUPABASE_URL va SUPABASE_ANON_KEY ni to‘ldirishi kerak. README.md da qadam-baqadam yozilgan.")));
}

export function legal(kind) {
  const app = $("#app");
  app.innerHTML = "";
  const terms = kind === "terms";
  app.append(nav(), h("article", { class: "sec md", style: { maxWidth: "760px" } },
    h("h1", {}, terms ? "Foydalanish shartlari" : "Maxfiylik siyosati"),
    ...(terms ? [
      "AFEKS Design — AI yordamida matn, rasm, video va prezentatsiya yaratish xizmati. AI natijalari xato bo‘lishi mumkin; muhim ma’lumotlarni tekshiring.",
      "Noqonuniy, zararli, kattalar uchun yoki boshqalarning huquqlarini buzuvchi kontent yaratish taqiqlanadi. Qoidani buzgan akkaunt bloklanadi.",
      "Assignment bo‘limi o‘qish uchun yordamchi vosita. O‘qish muassasangizning akademik halollik qoidalariga o‘zingiz javobgarsiz.",
      "Kreditlar va tariflar sozlamalar sahifasida ko‘rsatiladi. Promo-kodlar muddati va limiti bilan beriladi.",
    ] : [
      "Biz faqat ishlash uchun kerakli ma’lumotlarni saqlaymiz: email yoki Telegram ID, ism, chatlar, yaratilgan fayllar va foydalanish statistikasi.",
      "So‘rovlaringiz javob olish uchun AFEKS’ning AI hamkor serverlariga shifrlangan holda yuboriladi.",
      "Ma’lumotlaringizni sotmaymiz. Sozlamalar → Ma’lumotlar bo‘limida chatlaringizni yuklab olish yoki o‘chirish mumkin.",
      "Savollar uchun: Telegram @amirhonsh.",
    ]).map((p) => h("p", {}, p))));
}

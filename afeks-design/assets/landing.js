// Bosh sahifa va kirish
import { h, $, icon, starLogo, state, sb, go, toast, CONFIG, configured } from "./core.js";
import { CAPS, MODELS } from "./shell.js";

function nav() {
  return h("header", { style: { borderBottom: "1px solid var(--line)" } },
    h("div", { class: "land-nav" },
      h("a", { class: "logo", href: "#/" }, starLogo(), "AFEKS Design"),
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
    h("div", { class: "p" }, id === "free" ? "0 so‘m" : (CONFIG.PRICES?.[id] ?? "Admin bilan kelishiladi")),
    h("ul", {}, feats.map((f) => h("li", {}, f))),
    h("a", { class: "btn " + (hot ? "primary" : ""), href: state.user ? "#/settings/account" : "#/login?signup=1", style: { marginTop: "auto" } }, id === "free" ? "Bepul boshlash" : "Tanlash"));

  app.append(
    nav(),
    h("section", { class: "hero" },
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
        h("h2", {}, "Ikki model. Birini biri to‘ldiradi."),
        h("p", { class: "sub" }, "Bir model javob bermasa, keyingisi aynan to‘xtagan joydan davom ettiradi — javob hech qachon yarim yo‘lda qolmaydi."),
        h("div", { class: "models" },
          h("div", { class: "model-card" }, h("span", { class: "badge acc", style: { alignSelf: "flex-start" } }, "Bepul"),
            h("h3", {}, MODELS[0].name), h("p", { style: { margin: 0 } }, "Tez va yengil. Kundalik savollar, matn, tarjima, kod."),
            h("ul", {}, h("li", {}, "5 ta provayder zanjiri: Groq, Gemini, SambaNova, Mistral, OpenRouter"), h("li", {}, "Soniyalarda javob"), h("li", {}, "Ovozli suhbat"))),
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
      h("p", { class: "sub" }, "Promo-kod bilan Pro tarifni bepul sinab ko‘ring."),
      h("div", { class: "grid" },
        plan("free", "Bepul", false, [`${lim.free?.credits_month ?? 30} kredit`, `Daqiqasiga ${lim.free?.per_minute ?? 6}, kuniga ${lim.free?.per_day ?? 60} so‘rov`, "AFEKS 2.5 cheksiz", "Rasm, slayd, assignment"]),
        plan("pro", "Pro", true, [`${lim.pro?.credits_month ?? 600} kredit / oy`, `Daqiqasiga ${lim.pro?.per_minute ?? 20} so‘rov`, "AFEKS 3.5 Pro", "AI video", "Ustuvor navbat"]),
        plan("business", "Biznes", false, [`${lim.business?.credits_month ?? 3000} kredit / oy`, `Daqiqasiga ${lim.business?.per_minute ?? 60} so‘rov`, "Jamoa uchun", "Shaxsiy yordam"]))),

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

export function login(query = "") {
  const params = new URLSearchParams(query);
  let mode = params.get("signup") ? "signup" : "login";
  const app = $("#app");
  app.innerHTML = "";
  const errBox = h("div", { class: "notice bad hidden", role: "alert" });
  const showErr = (m) => { errBox.textContent = m; errBox.classList.remove("hidden"); };
  const redirectTo = location.origin + location.pathname;

  const box = h("div", { class: "box" });
  const draw = () => {
    box.innerHTML = "";
    const name = h("input", { class: "input", id: "f-name", autocomplete: "name", placeholder: "Ism Familiya" });
    const email = h("input", { class: "input", id: "f-email", type: "email", autocomplete: "email", placeholder: "siz@gmail.com", required: true });
    const pass = h("input", { class: "input", id: "f-pass", type: "password", autocomplete: mode === "signup" ? "new-password" : "current-password", placeholder: "Kamida 8 ta belgi", minlength: "8" });
    const submit = h("button", { class: "btn dark lg", type: "submit", style: { width: "100%" } }, mode === "signup" ? "Ro‘yxatdan o‘tish" : "Kirish");
    const form = h("form", { class: "col", style: { gap: "12px" }, onsubmit: async (e) => {
      e.preventDefault(); errBox.classList.add("hidden");
      submit.disabled = true;
      try {
        if (!pass.value) {
          const { error } = await sb.auth.signInWithOtp({ email: email.value.trim(), options: { emailRedirectTo: redirectTo, data: { full_name: name.value } } });
          if (error) throw error;
          box.innerHTML = "";
          box.append(h("h1", {}, "Pochtangizni tekshiring"), h("p", { class: "muted" }, email.value + " manziliga kirish havolasi yuborildi. Havolani bosing — shu sahifaga qaytasiz."), h("button", { class: "btn", type: "button", onclick: draw }, "Orqaga"));
          return;
        }
        if (mode === "signup") {
          const { data, error } = await sb.auth.signUp({ email: email.value.trim(), password: pass.value, options: { emailRedirectTo: redirectTo, data: { full_name: name.value } } });
          if (error) throw error;
          if (!data.session) { toast("Tasdiqlash xati yuborildi. Pochtangizni oching."); return; }
        } else {
          const { error } = await sb.auth.signInWithPassword({ email: email.value.trim(), password: pass.value });
          if (error) throw error;
        }
        go("/app");
      } catch (err) {
        const m = err.message || String(err);
        showErr(/Invalid login/i.test(m) ? "Email yoki parol noto‘g‘ri." : /registered/i.test(m) ? "Bu email allaqachon ro‘yxatdan o‘tgan — Kirish bo‘limidan kiring." : /rate limit/i.test(m) ? "Juda ko‘p urinish. Bir necha daqiqadan keyin urinib ko‘ring." : m);
      } finally { submit.disabled = false; }
    } },
      mode === "signup" ? h("label", { class: "field" }, "Ismingiz", name) : null,
      h("label", { class: "field" }, "Email", email),
      h("label", { class: "field" }, h("span", { class: "row" }, "Parol", h("span", { class: "spacer" }), h("small", { class: "muted", style: { fontWeight: 400 } }, "bo‘sh qoldirsangiz — emailga havola keladi")), pass),
      submit);

    const tgBox = h("div", { id: "tg-widget" });
    box.append(
      h("div", { class: "seg", style: { alignSelf: "flex-start" } },
        h("button", { type: "button", class: mode === "login" ? "on" : "", onclick: () => { mode = "login"; draw(); } }, "Kirish"),
        h("button", { type: "button", class: mode === "signup" ? "on" : "", onclick: () => { mode = "signup"; draw(); } }, "Ro‘yxatdan o‘tish")),
      h("h1", {}, mode === "signup" ? "AFEKS’ga xush kelibsiz" : "Qaytganingizdan xursandmiz"),
      h("p", { class: "muted", style: { margin: 0 } }, mode === "signup" ? "Akkaunt oching va bepul kreditlarni oling." : "Davom etish uchun kiring."),
      errBox,
      h("button", { class: "oauth", type: "button", onclick: async () => {
        const { error } = await sb.auth.signInWithOAuth({ provider: "google", options: { redirectTo, queryParams: { prompt: "select_account" } } });
        if (error) showErr(/not enabled|Unsupported provider/i.test(error.message) ? "Google orqali kirish hali yoqilmagan (admin Supabase’da Google provider’ni yoqishi kerak). Hozircha email yoki Telegram’dan foydalaning." : error.message);
      } },
        h("span", { html: '<svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>' }),
        "Google orqali davom etish"),
      tgBox,
      h("div", { class: "or" }, "yoki email bilan"),
      form,
      h("p", { class: "muted", style: { fontSize: "13px", margin: 0 } }, "Davom etish orqali ", h("a", { href: "#/terms" }, "Foydalanish shartlari"), " va ", h("a", { href: "#/privacy" }, "Maxfiylik siyosati"), "ga rozilik bildirasiz."));

    // Telegram Login Widget
    window.onTelegramAuth = async (user) => {
      try {
        const r = await fetch(`${CONFIG.SUPABASE_URL}/functions/v1/afeks/telegram-auth`, {
          method: "POST", headers: { "Content-Type": "application/json", apikey: CONFIG.SUPABASE_ANON_KEY, Authorization: `Bearer ${CONFIG.SUPABASE_ANON_KEY}` }, body: JSON.stringify(user),
        });
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || "Telegram xatosi");
        const { error } = await sb.auth.verifyOtp({ token_hash: d.token_hash, type: "magiclink" });
        if (error) throw error;
        go("/app");
      } catch (e) { showErr("Telegram orqali kirib bo‘lmadi: " + e.message); }
    };
    if (CONFIG.TELEGRAM_BOT) {
      const s = document.createElement("script");
      s.async = true;
      s.src = "https://telegram.org/js/telegram-widget.js?22";
      s.setAttribute("data-telegram-login", CONFIG.TELEGRAM_BOT);
      s.setAttribute("data-size", "large");
      s.setAttribute("data-radius", "999");
      s.setAttribute("data-onauth", "onTelegramAuth(user)");
      s.setAttribute("data-request-access", "write");
      tgBox.append(s);
    }
  };
  draw();

  app.append(h("div", { class: "auth" },
    h("main", {}, h("a", { class: "logo", href: "#/" }, starLogo(), "AFEKS Design"), box),
    h("aside", { "aria-label": "Imkoniyatlar" },
      h("span", { style: { color: "#A9B4FF", fontWeight: 600, fontSize: "14px" } }, "Bitta akkaunt — barcha studiyalar"),
      h("h2", { style: { fontSize: "38px", lineHeight: 1.1, maxWidth: "520px" } }, "Yozing yoki gapiring. AFEKS qolganini qiladi."),
      ...[["image", "#2F54EB", "Rasm yasash", "4 ta model zanjiri: FLUX, Gemini Image va boshqalar"],
        ["slides", "#7C3AED", "Prezentatsiya + Motion video", "Slaydlar, rasmlar, diktor ovozi — bir bosishda"],
        ["book", "#0E7490", "Assignment", "Internetdan izlanish va haqiqiy manbalar"],
        ["wave", "#B45309", "Ovozli suhbat", "Gapiring — ovoz bilan javob oling"]].map(([ic, c, t, d]) =>
        h("div", { class: "feat" }, h("div", { class: "ic", style: { background: c } }, icon(ic)), h("div", { class: "col", style: { gap: "2px" } }, h("b", {}, t), h("span", {}, d)))))));
}

export function setupNeeded() {
  const app = $("#app");
  app.innerHTML = "";
  app.append(h("div", { class: "sec", style: { maxWidth: "720px" } },
    h("a", { class: "logo", href: "#/" }, starLogo(), "AFEKS Design"),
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
      "So‘rovlaringiz javob olish uchun AI provayderlarga (Groq, Google Gemini, SambaNova, Mistral, OpenRouter, Pollinations, Hugging Face) yuboriladi.",
      "Ma’lumotlaringizni sotmaymiz. Sozlamalar → Ma’lumotlar bo‘limida chatlaringizni yuklab olish yoki o‘chirish mumkin.",
      "Savollar uchun: Telegram @amirhonsh.",
    ]).map((p) => h("p", {}, p))));
}

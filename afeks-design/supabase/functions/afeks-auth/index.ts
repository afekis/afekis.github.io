// AFEKS Design — kirish: email+parol, Google (ID token), email kodi (Brevo), telefon + Telegram bot kodi
import { db, env, loadSecrets, json, CORS, settings, errText, sha256 } from "../afeks/lib.ts";

const BOT = "afeks_Authentication_bot";
const SITE = "https://afekis.github.io/afeks-design/";
const ip = (req: Request) => (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";

async function rateOk(req: Request, action: string, max: number) {
  const since = new Date(Date.now() - 3600_000).toISOString();
  const { count } = await db.from("afeks_signup_log").select("id", { count: "exact", head: true }).eq("ip", ip(req)).eq("email", action).gte("created_at", since);
  if ((count ?? 0) >= max) return false;
  await db.from("afeks_signup_log").insert({ ip: ip(req), email: action });
  return true;
}
const code6 = () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, "0");

/** Foydalanuvchini topadi yoki yaratadi va brauzerda sessiya ochish uchun token_hash qaytaradi. */
async function sessionFor(email: string, meta: Record<string, unknown>) {
  const { error } = await db.auth.admin.createUser({ email, email_confirm: true, user_metadata: meta });
  if (error && !/already|registered|exists/i.test(error.message)) throw new Error(error.message);
  const { data, error: le } = await db.auth.admin.generateLink({ type: "magiclink", email });
  if (le) throw new Error(le.message);
  return { token_hash: data.properties.hashed_token, user_id: data.user?.id };
}

async function tg(method: string, payload: Record<string, unknown>) {
  const r = await fetch(`https://api.telegram.org/bot${env("TELEGRAM_BOT_TOKEN")}/${method}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
  return r.json();
}
const normPhone = (p: string) => {
  let d = String(p ?? "").replace(/\D/g, "");
  if (d.length === 9) d = "998" + d;
  return d.length >= 11 && d.length <= 15 ? d : "";
};

// ------------------------------------------------------------ email + parol
async function signup(req: Request) {
  const { email, password, name } = await req.json();
  const em = String(email ?? "").trim().toLowerCase();
  const pw = String(password ?? "");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em)) return json({ error: "Email manzil noto'g'ri" }, 400);
  if (pw.length < 8) return json({ error: "Parol kamida 8 belgidan iborat bo'lsin" }, 400);
  if (!(await rateOk(req, "signup", 5))) return json({ error: "Bir soatda juda ko'p urinish. Keyinroq qayta urining." }, 429);
  const { error } = await db.auth.admin.createUser({ email: em, password: pw, email_confirm: true, user_metadata: { full_name: String(name ?? "").trim().slice(0, 80) || em.split("@")[0] } });
  if (error) {
    if (/already|registered|exists/i.test(error.message)) return json({ error: "Bu email allaqachon ro'yxatdan o'tgan — \"Kirish\" orqali kiring." }, 409);
    return json({ error: error.message }, 400);
  }
  return json({ ok: true });
}

// ------------------------------------------------------------ Google (Google Identity Services ID token)
async function google(req: Request) {
  const { credential } = await req.json();
  if (!credential) return json({ error: "Google token yo'q" }, 400);
  const s = await settings();
  const clientId = String(s.google_client_id ?? "").trim();
  const r = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`);
  const t = await r.json();
  if (!r.ok || t.error) return json({ error: "Google token yaroqsiz" }, 401);
  if (clientId && t.aud !== clientId) return json({ error: "Google token boshqa ilova uchun berilgan" }, 401);
  if (!["accounts.google.com", "https://accounts.google.com"].includes(t.iss)) return json({ error: "Google token manbasi noto'g'ri" }, 401);
  if (String(t.email_verified) !== "true") return json({ error: "Google email tasdiqlanmagan" }, 401);
  if (Number(t.exp) * 1000 < Date.now()) return json({ error: "Google token eskirgan" }, 401);
  const out = await sessionFor(String(t.email).toLowerCase(), { full_name: t.name ?? "", avatar_url: t.picture ?? null, provider: "google" });
  if (out.user_id && t.picture) await db.from("profiles").update({ avatar_url: t.picture }).eq("id", out.user_id).is("avatar_url", null);
  return json({ token_hash: out.token_hash });
}

// ------------------------------------------------------------ email kodi (Brevo)
async function emailSend(req: Request) {
  const { email } = await req.json();
  const em = String(email ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em)) return json({ error: "Email manzil noto'g'ri" }, 400);
  if (!env("BREVO_API_KEY")) return json({ error: "Email orqali kod yuborish hali sozlanmagan", code: "email_off" }, 503);
  if (!(await rateOk(req, "email-code", 6))) return json({ error: "Juda ko'p urinish. Bir soatdan keyin qayta urining." }, 429);
  const code = code6();
  await db.from("login_codes").insert({ kind: "email", target: em, code_hash: await sha256(code + em), ip: ip(req) });
  const s = await settings();
  const from = String(s.mail_from ?? "amirhonjumanyozv@gmail.com");
  const r = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST", headers: { "api-key": env("BREVO_API_KEY"), "Content-Type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      sender: { name: "AFEKS Design", email: from }, to: [{ email: em }], subject: `AFEKS kirish kodi: ${code}`,
      htmlContent: `<div style="font-family:Inter,Arial,sans-serif;max-width:480px;margin:auto;padding:28px;background:#0B0F0D;color:#ECF2EE;border-radius:18px"><h2 style="margin:0 0 8px;color:#2BD563">AFEKS Design</h2><p>Kirish kodingiz:</p><p style="font-size:34px;letter-spacing:8px;font-weight:700;margin:12px 0">${code}</p><p style="color:#8F9C94;font-size:13px">Kod 10 daqiqa amal qiladi. Agar siz so'ramagan bo'lsangiz, bu xatni e'tiborsiz qoldiring.</p></div>`,
    }),
  });
  if (!r.ok) return json({ error: "Xat yuborilmadi: " + (await r.text()).slice(0, 160), code: "email_off" }, 502);
  return json({ ok: true });
}

async function verifyCode(kind: "email" | "phone", where: Record<string, string>, code: string, salt: string) {
  let q = db.from("login_codes").select("*").eq("kind", kind).eq("used", false).gt("expires_at", new Date().toISOString()).order("created_at", { ascending: false }).limit(1);
  for (const [k, v] of Object.entries(where)) q = q.eq(k, v);
  const { data: row } = await q.maybeSingle();
  if (!row || !row.code_hash) return { ok: false, error: "Kod topilmadi yoki muddati tugagan. Yangi kod so'rang." };
  if (row.attempts >= 5) return { ok: false, error: "Juda ko'p noto'g'ri urinish. Yangi kod so'rang." };
  if ((await sha256(String(code).trim() + salt)) !== row.code_hash) {
    await db.from("login_codes").update({ attempts: row.attempts + 1 }).eq("id", row.id);
    return { ok: false, error: "Kod noto'g'ri" };
  }
  await db.from("login_codes").update({ used: true }).eq("id", row.id);
  return { ok: true, row };
}

async function emailVerify(req: Request) {
  const { email, code } = await req.json();
  const em = String(email ?? "").trim().toLowerCase();
  const v = await verifyCode("email", { target: em }, code, em);
  if (!v.ok) return json({ error: v.error }, 401);
  const out = await sessionFor(em, { full_name: em.split("@")[0] });
  return json({ token_hash: out.token_hash });
}

// ------------------------------------------------------------ telefon + Telegram bot
async function phoneStart(req: Request) {
  const { phone } = await req.json();
  const p = normPhone(phone);
  if (!p) return json({ error: "Telefon raqamni to'liq kiriting, masalan +998 90 123 45 67" }, 400);
  if (!(await rateOk(req, "phone-start", 8))) return json({ error: "Juda ko'p urinish. Keyinroq qayta urining." }, 429);
  const nonce = crypto.randomUUID().replace(/-/g, "").slice(0, 24);
  await db.from("login_codes").insert({ kind: "phone", target: p, nonce, ip: ip(req), expires_at: new Date(Date.now() + 15 * 60_000).toISOString() });
  return json({ nonce, link: `https://t.me/${BOT}?start=${nonce}` });
}

async function phoneVerify(req: Request) {
  const { nonce, code } = await req.json();
  const { data: row } = await db.from("login_codes").select("target,chat_id").eq("nonce", String(nonce ?? "")).eq("kind", "phone").maybeSingle();
  if (!row) return json({ error: "Sessiya topilmadi. Qaytadan boshlang." }, 404);
  const v = await verifyCode("phone", { nonce: String(nonce) }, code, row.target);
  if (!v.ok) return json({ error: v.error }, 401);
  const out = await sessionFor(`p${row.target}@phone.afeks.uz`, { full_name: "+" + row.target, phone: "+" + row.target });
  if (out.user_id) {
    await db.from("profiles").update({ phone: "+" + row.target }).eq("id", out.user_id);
    // Telegram chat — admin takliflarini Telegram orqali yuborish uchun (boshqa akkauntda bo'lsa o'tkazib yuboriladi)
    if (row.chat_id) await db.from("profiles").update({ telegram_id: row.chat_id }).eq("id", out.user_id).is("telegram_id", null);
  }
  return json({ token_hash: out.token_hash });
}

async function tgWebhook(req: Request) {
  const { data: sec } = await db.from("afeks_private").select("value").eq("key", "tg_webhook_secret").single();
  if (!sec || req.headers.get("x-telegram-bot-api-secret-token") !== sec.value) return new Response("forbidden", { status: 403 });
  const u = await req.json();
  const m = u.message;
  if (!m?.chat?.id || m.chat.type !== "private") return json({ ok: true });
  const chat = m.chat.id;
  const text: string = m.text ?? "";
  if (text.startsWith("/start")) {
    const nonce = text.split(" ")[1]?.trim();
    if (nonce?.startsWith("adm_")) {
      // Admin panel: Telegram akkauntni birinchi marta bog'lash
      const n = nonce.slice(4);
      const { data: row } = await db.from("login_codes").select("id,expires_at,used,chat_id").eq("nonce", n).eq("kind", "admin").maybeSingle();
      const { data: linked } = await db.from("afeks_private").select("value").eq("key", "admin_tg_chat").maybeSingle();
      if (!row || row.used || new Date(row.expires_at) < new Date() || (linked && String(linked.value) !== String(chat))) {
        await tg("sendMessage", { chat_id: chat, text: "Bu havola yaroqsiz." });
        return json({ ok: true });
      }
      if (!linked) await db.from("afeks_private").upsert({ key: "admin_tg_chat", value: String(chat) });
      const code = code6();
      await db.from("login_codes").update({ chat_id: chat, code_hash: await sha256(code + n), expires_at: new Date(Date.now() + 5 * 60_000).toISOString() }).eq("id", row.id);
      await tg("sendMessage", { chat_id: chat, parse_mode: "HTML", text: `🛡 Telegram admin panelga bog'landi.\n\n<b>Kirish kodi:</b> <code>${code}</code>\n5 daqiqa amal qiladi.` });
      return json({ ok: true });
    }
    if (nonce) {
      const { data: row } = await db.from("login_codes").select("id,expires_at,used").eq("nonce", nonce).maybeSingle();
      if (!row || row.used || new Date(row.expires_at) < new Date()) {
        await tg("sendMessage", { chat_id: chat, text: "Bu havola eskirgan. Saytda qaytadan \"Telefon raqam bilan kirish\" ni bosing." });
        return json({ ok: true });
      }
      await db.from("login_codes").update({ chat_id: chat }).eq("id", row.id);
      await tg("sendMessage", {
        chat_id: chat, text: "AFEKS Design'ga kirish uchun pastdagi tugma orqali telefon raqamingizni yuboring. Raqam saytda kiritilgan raqam bilan bir xil bo'lishi kerak.",
        reply_markup: { keyboard: [[{ text: "📱 Raqamni yuborish", request_contact: true }]], resize_keyboard: true, one_time_keyboard: true },
      });
      return json({ ok: true });
    }
    await tg("sendMessage", { chat_id: chat, text: `Assalomu alaykum! Men AFEKS Design kirish botiman.\nSaytga kirish: ${SITE}\nSaytda "Telefon raqam bilan kirish" ni tanlang — kodni shu yerga yuboraman.` });
    return json({ ok: true });
  }
  if (m.contact) {
    if (m.contact.user_id !== m.from?.id) { await tg("sendMessage", { chat_id: chat, text: "Iltimos, o'zingizning raqamingizni tugma orqali yuboring." }); return json({ ok: true }); }
    const phone = normPhone(m.contact.phone_number);
    const { data: row } = await db.from("login_codes").select("id,target").eq("kind", "phone").eq("chat_id", chat).eq("used", false).gt("expires_at", new Date().toISOString()).order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (!row) { await tg("sendMessage", { chat_id: chat, text: "Faol kirish so'rovi topilmadi. Saytda qaytadan boshlang.", reply_markup: { remove_keyboard: true } }); return json({ ok: true }); }
    if (row.target !== phone) { await tg("sendMessage", { chat_id: chat, text: `Raqam mos kelmadi. Saytda +${row.target.slice(0, 5)}… kiritilgan, siz +${phone.slice(0, 5)}… yubordingiz.`, reply_markup: { remove_keyboard: true } }); return json({ ok: true }); }
    const code = code6();
    await db.from("login_codes").update({ code_hash: await sha256(code + row.target), expires_at: new Date(Date.now() + 10 * 60_000).toISOString() }).eq("id", row.id);
    await tg("sendMessage", { chat_id: chat, parse_mode: "HTML", text: `🔐 AFEKS Design kirish kodi: <b>${code}</b>\n\nKodni saytga kiriting. 10 daqiqa amal qiladi. Hech kimga bermang.`, reply_markup: { remove_keyboard: true } });
    return json({ ok: true });
  }
  await tg("sendMessage", { chat_id: chat, text: `Saytga kirish: ${SITE}` });
  return json({ ok: true });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const route = new URL(req.url).pathname.split("/").filter(Boolean).pop() ?? "";
  try {
    await loadSecrets();
    switch (route) {
      case "signup": return await signup(req);
      case "google": return await google(req);
      case "email-send": return await emailSend(req);
      case "email-verify": return await emailVerify(req);
      case "phone-start": return await phoneStart(req);
      case "phone-verify": return await phoneVerify(req);
      case "tg-webhook": return await tgWebhook(req);
      default: return json({ error: "?" }, 404);
    }
  } catch (e) {
    return json({ error: "Server xatosi: " + errText(e).slice(0, 200) }, 500);
  }
});

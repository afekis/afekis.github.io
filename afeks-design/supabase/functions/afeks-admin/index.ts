// AFEKS Design — alohida admin server funksiyasi.
// Kirish: murakkab parol (PBKDF2) + Telegram'ga yuboriladigan bir martalik kod → 12 soatlik admin sessiyasi.
// Barcha amallar service_role bilan bajariladi; brauzerga hech qanday kalit qaytarilmaydi.
import { db, env, loadSecrets, json, CORS, settings, errText, sha256, OPENAI_COMPAT, hasKey, clearSettingsCache, type Step } from "../afeks/lib.ts";
import { completeOnce } from "../afeks/llm.ts";

const BOT = "afeks_Authentication_bot";
const ip = (req: Request) => (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
const code6 = () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, "0");
const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const priv = async (key: string) => (await db.from("afeks_private").select("value").eq("key", key).maybeSingle()).data?.value as string | undefined;
const setPriv = (key: string, value: string) => db.from("afeks_private").upsert({ key, value });

async function tg(method: string, payload: Record<string, unknown>) {
  const r = await fetch(`https://api.telegram.org/bot${env("TELEGRAM_BOT_TOKEN")}/${method}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
  return r.json();
}

async function pbkdf2(pw: string, saltHex: string, iter: number) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveBits"]);
  const salt = new Uint8Array(saltHex.match(/../g)!.map((x) => parseInt(x, 16)));
  return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: iter }, key, 256));
}
async function checkPassword(pw: string) {
  const stored = await priv("admin_pw_hash");
  if (!stored) return false;
  const [, iter, salt, h] = stored.split("$");
  const got = await pbkdf2(pw, salt, Number(iter));
  let diff = got.length ^ h.length;
  for (let i = 0; i < Math.min(got.length, h.length); i++) diff |= got.charCodeAt(i) ^ h.charCodeAt(i);
  return diff === 0;
}
async function hashPassword(pw: string) {
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  return `pbkdf2$210000$${salt}$${await pbkdf2(pw, salt, 210000)}`;
}
async function rateOk(req: Request, action: string, max: number, minutes = 60) {
  const since = new Date(Date.now() - minutes * 60_000).toISOString();
  const { count } = await db.from("afeks_signup_log").select("id", { count: "exact", head: true }).eq("ip", ip(req)).eq("email", action).gte("created_at", since);
  if ((count ?? 0) >= max) return false;
  await db.from("afeks_signup_log").insert({ ip: ip(req), email: action });
  return true;
}

// ------------------------------------------------------------ kirish
async function login(req: Request) {
  const { password } = await req.json();
  if (!(await rateOk(req, "admin-login", 6))) return json({ error: "Juda ko'p urinish. 1 soatdan keyin." }, 429);
  if (!password || !(await checkPassword(String(password)))) {
    await db.from("issues").insert({ level: "warn", source: "admin", title: "Admin panelga noto'g'ri parol bilan kirishga urinish", details: `IP: ${ip(req)}` });
    await new Promise((r) => setTimeout(r, 800));
    return json({ error: "Parol noto'g'ri" }, 401);
  }
  const nonce = hex(crypto.getRandomValues(new Uint8Array(12)));
  const chat = await priv("admin_tg_chat");
  if (!chat) {
    await db.from("login_codes").insert({ kind: "admin", target: "admin", nonce, ip: ip(req), expires_at: new Date(Date.now() + 10 * 60_000).toISOString() });
    return json({ nonce, link: `https://t.me/${BOT}?start=adm_${nonce}`, linking: true });
  }
  const code = code6();
  await db.from("login_codes").insert({ kind: "admin", target: "admin", nonce, chat_id: Number(chat), code_hash: await sha256(code + nonce), ip: ip(req), expires_at: new Date(Date.now() + 5 * 60_000).toISOString() });
  const r = await tg("sendMessage", { chat_id: Number(chat), parse_mode: "HTML", text: `🛡 <b>AFEKS admin panelga kirish kodi:</b> <code>${code}</code>\n\nIP: ${ip(req)}\n5 daqiqa amal qiladi. Siz so'ramagan bo'lsangiz — parolni darhol almashtiring.` });
  if (!r.ok) return json({ error: "Telegram'ga kod yuborilmadi: " + (r.description ?? "") }, 502);
  return json({ nonce, sent: true });
}

async function verify(req: Request) {
  const { nonce, code } = await req.json();
  const { data: row } = await db.from("login_codes").select("*").eq("nonce", String(nonce ?? "")).eq("kind", "admin").maybeSingle();
  if (!row || row.used || new Date(row.expires_at) < new Date()) return json({ error: "Kod eskirgan. Qaytadan kiring." }, 401);
  if (row.attempts >= 5) return json({ error: "Urinishlar tugadi. Qaytadan kiring." }, 429);
  await db.from("login_codes").update({ attempts: row.attempts + 1 }).eq("id", row.id);
  if (!row.code_hash || row.code_hash !== (await sha256(String(code ?? "").trim() + row.nonce))) return json({ error: "Kod noto'g'ri" }, 401);
  await db.from("login_codes").update({ used: true }).eq("id", row.id);
  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  await db.from("admin_sessions").insert({ token_hash: await sha256(token), ip: ip(req), expires_at: new Date(Date.now() + 12 * 3600_000).toISOString() });
  await db.from("admin_sessions").delete().lt("expires_at", new Date().toISOString());
  const chat = await priv("admin_tg_chat");
  if (chat) tg("sendMessage", { chat_id: Number(chat), text: `✅ Admin panelga kirildi. IP: ${ip(req)}` });
  return json({ token, expires_in: 12 * 3600 });
}

async function sessionOk(req: Request) {
  const t = req.headers.get("x-admin-token") ?? "";
  if (t.length < 40) return false;
  const h = await sha256(t);
  const { data } = await db.from("admin_sessions").select("expires_at").eq("token_hash", h).maybeSingle();
  if (!data || new Date(data.expires_at) < new Date()) return false;
  db.from("admin_sessions").update({ last_seen: new Date().toISOString() }).eq("token_hash", h).then(() => {});
  return true;
}

// ------------------------------------------------------------ xabarlarni Telegram'ga jo'natish
async function dispatch() {
  const now = new Date().toISOString();
  const { data: list } = await db.from("notifications").select("*").contains("channels", ["telegram"]).is("tg_sent_at", null).lte("send_at", now).limit(20);
  let total = 0;
  for (const n of list ?? []) {
    await db.from("notifications").update({ tg_sent_at: now }).eq("id", n.id);
    let q = db.from("profiles").select("telegram_id").not("telegram_id", "is", null).eq("banned", false);
    if (n.user_id) q = q.eq("id", n.user_id);
    else if (n.audience_plan) q = q.eq("plan", n.audience_plan);
    const { data: users } = await q.limit(5000);
    const text = `<b>${esc(n.title)}</b>\n\n${esc(n.body)}${n.promo_code ? `\n\n🎁 Promo-kod: <code>${esc(n.promo_code)}</code>` : ""}`;
    const markup = n.cta_url ? { inline_keyboard: [[{ text: n.cta_label || "Ochish", url: n.cta_url }]] } : { inline_keyboard: [[{ text: "AFEKS Design’ni ochish", url: "https://afekis.github.io/afeks-design/" }]] };
    let sent = 0;
    for (const u of users ?? []) {
      const r = await tg("sendMessage", { chat_id: u.telegram_id, parse_mode: "HTML", text, reply_markup: markup }).catch(() => null);
      if (r?.ok) sent++;
      await new Promise((r) => setTimeout(r, 40));
    }
    total += sent;
    await db.from("notifications").update({ tg_sent_count: sent }).eq("id", n.id);
  }
  return total;
}
const esc = (s: string) => String(s ?? "").replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]!));

// ------------------------------------------------------------ amallar
type H = (b: any, req: Request) => Promise<Response>;
const A: Record<string, H> = {
  async stats() {
    const { data } = await db.rpc("afeks_admin_stats_srv");
    return json(data);
  },

  async users(b) {
    const page = Math.max(0, Number(b.page ?? 0));
    let q = db.from("profiles").select("id,email,full_name,phone,telegram_id,plan,plan_expires_at,credits,role,banned,created_at", { count: "exact" }).order("created_at", { ascending: false }).range(page * 50, page * 50 + 49);
    if (b.q) { const s = String(b.q).replace(/[%,()]/g, ""); q = q.or(`email.ilike.%${s}%,full_name.ilike.%${s}%,phone.ilike.%${s}%`); }
    if (b.plan) q = q.eq("plan", b.plan);
    const { data, count, error } = await q;
    if (error) return json({ error: error.message }, 400);
    const ids = (data ?? []).map((u) => u.id);
    const since = new Date(Date.now() - 30 * 86400_000).toISOString();
    const { data: act } = ids.length ? await db.from("requests").select("user_id,created_at").in("user_id", ids).gte("created_at", since).order("created_at", { ascending: false }).limit(5000) : { data: [] };
    const last: Record<string, string> = {}, n30: Record<string, number> = {};
    for (const a of act ?? []) { last[a.user_id] ??= a.created_at; n30[a.user_id] = (n30[a.user_id] ?? 0) + 1; }
    return json({ users: (data ?? []).map((u) => ({ ...u, last_active: last[u.id] ?? null, requests_30d: n30[u.id] ?? 0 })), count });
  },

  async "user-update"(b) {
    const patch: Record<string, unknown> = {};
    for (const k of ["credits", "plan", "plan_expires_at", "role", "banned", "full_name"]) if (k in b) patch[k] = b[k];
    if (patch.plan && !["free", "pro", "ultra", "business"].includes(String(patch.plan))) return json({ error: "Tarif noto'g'ri" }, 400);
    const { error } = await db.from("profiles").update(patch).eq("id", b.id);
    return error ? json({ error: error.message }, 400) : json({ ok: true });
  },

  async "user-detail"(b) {
    const [p, g, pay, chats] = await Promise.all([
      db.from("profiles").select("*").eq("id", b.id).single(),
      db.from("generations").select("kind,status,credits,created_at,prompt").eq("user_id", b.id).order("created_at", { ascending: false }).limit(30),
      db.from("payment_requests").select("title,amount_uzs,status,created_at").eq("user_id", b.id).order("created_at", { ascending: false }).limit(20),
      db.from("chats").select("id", { count: "exact", head: true }).eq("user_id", b.id),
    ]);
    return json({ profile: p.data, gens: g.data, payments: pay.data, chats: chats.count });
  },

  async notify(b) {
    const ids: (string | null)[] = Array.isArray(b.user_ids) && b.user_ids.length ? b.user_ids : [null];
    const channels = (Array.isArray(b.channels) ? b.channels : ["app"]).filter((c: string) => ["app", "telegram"].includes(c));
    if (!b.title || !channels.length) return json({ error: "Sarlavha va kanal kerak" }, 400);
    const rows = ids.map((uid) => ({
      user_id: uid, audience_plan: uid ? null : (b.audience_plan || null), kind: b.kind ?? "message",
      title: String(b.title).slice(0, 160), body: String(b.body ?? "").slice(0, 3000),
      cta_label: b.cta_label || null, cta_url: b.cta_url || null, promo_code: b.promo_code || null,
      channels, send_at: b.send_at || new Date().toISOString(), expires_at: b.expires_at || null,
    }));
    const { error } = await db.from("notifications").insert(rows);
    if (error) return json({ error: error.message }, 400);
    let tgSent = 0;
    if (channels.includes("telegram") && (!b.send_at || new Date(b.send_at) <= new Date())) tgSent = await dispatch();
    return json({ ok: true, created: rows.length, tg_sent: tgSent });
  },

  async notifications() {
    const { data } = await db.from("notifications").select("*, profiles(email,full_name)").order("created_at", { ascending: false }).limit(200);
    const ids = (data ?? []).map((n) => n.id);
    const { data: reads } = ids.length ? await db.from("notification_reads").select("notification_id,clicked").in("notification_id", ids) : { data: [] };
    const r: Record<string, { read: number; clicked: number }> = {};
    for (const x of reads ?? []) { r[x.notification_id] ??= { read: 0, clicked: 0 }; r[x.notification_id].read++; if (x.clicked) r[x.notification_id].clicked++; }
    return json((data ?? []).map((n) => ({ ...n, reads: r[n.id]?.read ?? 0, clicks: r[n.id]?.clicked ?? 0 })));
  },
  async "notification-delete"(b) { await db.from("notifications").delete().eq("id", b.id); return json({ ok: true }); },

  async ads() { const { data } = await db.from("ads").select("*").order("created_at", { ascending: false }); return json(data ?? []); },
  async "ad-save"(b) {
    const row: Record<string, unknown> = {};
    for (const k of ["advertiser", "title", "body", "image_url", "cta_label", "url", "plans", "active", "starts_at", "ends_at", "display_seconds"]) if (k in b) row[k] = b[k] === "" ? null : b[k];
    if (!row.title || !row.url) return json({ error: "Sarlavha va havola kerak" }, 400);
    const r = b.id ? await db.from("ads").update(row).eq("id", b.id) : await db.from("ads").insert(row);
    return r.error ? json({ error: r.error.message }, 400) : json({ ok: true });
  },
  async "ad-delete"(b) { await db.from("ads").delete().eq("id", b.id); return json({ ok: true }); },

  async payments(b) {
    let q = db.from("payment_requests").select("*, profiles(email,full_name,phone)").order("created_at", { ascending: false }).limit(200);
    if (b.status && b.status !== "all") q = q.eq("status", b.status);
    const { data } = await q;
    return json(data ?? []);
  },
  async "payment-decide"(b) {
    const { data, error } = await db.rpc("afeks_decide_payment_srv", { p_id: b.id, p_approve: !!b.approve, p_note: b.note ?? null });
    if (error) return json({ error: error.message }, 400);
    if (data?.ok) {
      await db.from("notifications").insert({ user_id: data.user_id, kind: "update", title: b.approve ? "To‘lovingiz tasdiqlandi" : "To‘lov so‘rovi rad etildi", body: b.approve ? `${data.title}: hisobingizga qo‘shildi. Rahmat!` : `${data.title}. ${b.note ?? ""}`, channels: ["app", "telegram"] });
      await dispatch();
    }
    return json(data);
  },

  async promos() { const { data } = await db.from("promo_codes").select("*").order("created_at", { ascending: false }); return json(data ?? []); },
  async "promo-save"(b) {
    const row: Record<string, unknown> = {};
    for (const k of ["code", "credits", "plan", "plan_days", "max_uses", "starts_at", "expires_at", "active", "note", "bonus_feature", "bonus_units", "bonus_days"]) if (k in b) row[k] = b[k] === "" ? null : b[k];
    if (row.code) row.code = String(row.code).toUpperCase().trim();
    const r = b.id ? await db.from("promo_codes").update(row).eq("id", b.id) : await db.from("promo_codes").insert(row);
    return r.error ? json({ error: r.error.message }, 400) : json({ ok: true });
  },
  async "promo-delete"(b) { await db.from("promo_codes").delete().eq("id", b.id); return json({ ok: true }); },

  async "settings-get"() { clearSettingsCache(); return json(await settings()); },
  async "settings-set"(b) {
    if (!/^[a-z_]{2,40}$/.test(String(b.key))) return json({ error: "Kalit nomi noto'g'ri" }, 400);
    const { error } = await db.from("app_settings").upsert({ key: b.key, value: b.value, updated_at: new Date().toISOString() });
    clearSettingsCache();
    return error ? json({ error: error.message }, 400) : json({ ok: true });
  },

  async secrets() {
    const { data, error } = await db.rpc("afeks_secret_names");
    if (error) return json({ error: error.message }, 400);
    return json((data ?? []).map((s: any) => ({ name: s.name, updated_at: s.updated_at, tail: s.tail ? "…" + s.tail : "" })));
  },
  async "secret-set"(b) {
    const name = String(b.name ?? "").trim().toUpperCase();
    const value = String(b.value ?? "").trim();
    if (value.length < 8) return json({ error: "Kalit juda qisqa" }, 400);
    const { error } = await db.rpc("afeks_set_secret", { p_name: name, p_value: value });
    clearSettingsCache();
    return error ? json({ error: error.message }, 400) : json({ ok: true });
  },

  async issues(b) {
    let q = db.from("issues").select("*").order("created_at", { ascending: false }).limit(200);
    if (!b.all) q = q.eq("resolved", false);
    return json((await q).data ?? []);
  },
  async "issue-resolve"(b) {
    if (b.all) await db.from("issues").update({ resolved: true }).eq("resolved", false);
    else await db.from("issues").update({ resolved: true }).eq("id", b.id);
    return json({ ok: true });
  },
  async gens(b) {
    let q = db.from("generations").select("id,kind,provider,model,status,prompt,error,result_url,credits,duration_ms,created_at,profiles(email)").order("created_at", { ascending: false }).limit(200);
    if (b.errors) q = q.eq("status", "error");
    return json((await q).data ?? []);
  },

  async health() {
    clearSettingsCache();
    await loadSecrets();
    const s = await settings();
    const seen = new Set<string>();
    const checks: Promise<any>[] = [];
    for (const name of Object.keys(s.models ?? {})) {
      for (const st of (s.models[name] ?? []) as Step[]) {
        const id = st.provider + ":" + st.model;
        if (seen.has(id) || !OPENAI_COMPAT[st.provider] || /tts|whisper/.test(st.model)) continue;
        seen.add(id);
        checks.push((async () => {
          const t0 = Date.now();
          if (!hasKey(st.provider)) return { ...st, ok: false, error: "Kalit yo'q" };
          try { await completeOnce(st, [{ role: "user", content: "Reply with OK." }], { max_tokens: 300, timeout: 25_000 }); return { ...st, ok: true, ms: Date.now() - t0 }; }
          catch (e) { return { ...st, ok: false, ms: Date.now() - t0, error: errText(e).slice(0, 200) }; }
        })());
      }
    }
    return json({ results: await Promise.all(checks) });
  },

  async "change-password"(b) {
    if (!(await checkPassword(String(b.old ?? "")))) return json({ error: "Eski parol noto'g'ri" }, 401);
    const pw = String(b.new ?? "");
    if (pw.length < 16 || !/[A-Z]/.test(pw) || !/[a-z]/.test(pw) || !/\d/.test(pw) || !/[^A-Za-z0-9]/.test(pw)) return json({ error: "Kamida 16 belgi: katta, kichik harf, raqam va belgi bo'lsin" }, 400);
    await setPriv("admin_pw_hash", await hashPassword(pw));
    await db.from("admin_sessions").delete().neq("token_hash", "");
    return json({ ok: true });
  },
  async "logout-all"() { await db.from("admin_sessions").delete().neq("token_hash", ""); return json({ ok: true }); },
  async logout(_b, req) { await db.from("admin_sessions").delete().eq("token_hash", await sha256(req.headers.get("x-admin-token") ?? "")); return json({ ok: true }); },
  async sessions() { const { data } = await db.from("admin_sessions").select("ip,created_at,last_seen,expires_at").order("created_at", { ascending: false }); return json(data ?? []); },
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const route = new URL(req.url).pathname.split("/").filter(Boolean).pop() ?? "";
  try {
    await loadSecrets();
    if (route === "login") return await login(req);
    if (route === "verify") return await verify(req);
    if (route === "dispatch") {
      const tok = await priv("cron_token");
      if (!tok || req.headers.get("x-cron") !== tok) return json({ error: "forbidden" }, 403);
      return json({ sent: await dispatch() });
    }
    if (!(await sessionOk(req))) return json({ error: "Sessiya tugagan. Qaytadan kiring.", code: "auth" }, 401);
    const fn = A[route];
    if (!fn) return json({ error: "Noma'lum amal" }, 404);
    const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};
    return await fn(body, req);
  } catch (e) {
    return json({ error: "Server xatosi: " + errText(e).slice(0, 300) }, 500);
  }
});

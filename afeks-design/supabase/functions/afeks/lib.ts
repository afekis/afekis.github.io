// AFEKS Design — umumiy server yordamchilari
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";

export const SB_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
export const db: SupabaseClient = createClient(SB_URL, SERVICE, { auth: { persistSession: false } });

// Kalitlar: Edge Function Secrets, bo'lmasa Supabase Vault (faqat service_role o'qiydi)
let VAULT: Record<string, string> = {};
let vaultAt = 0;
export async function loadSecrets() {
  if (Date.now() - vaultAt < 60_000) return;
  const { data } = await db.rpc("afeks_get_secrets");
  if (data && typeof data === "object") VAULT = data as Record<string, string>;
  vaultAt = Date.now();
}
export const env = (k: string) => (Deno.env.get(k) || VAULT[k] || "").trim();

export const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-selftest, x-admin-token",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};
export const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...CORS, "Content-Type": "application/json" } });

export type Step = { provider: string; model: string; extra?: Record<string, unknown> };
export const OPENAI_COMPAT: Record<string, { base: string; key: string; headers?: Record<string, string> }> = {
  groq: { base: "https://api.groq.com/openai/v1", key: "GROQ_API_KEY" },
  gemini: { base: "https://generativelanguage.googleapis.com/v1beta/openai", key: "GEMINI_API_KEY" },
  sambanova: { base: "https://api.sambanova.ai/v1", key: "SAMBANOVA_API_KEY" },
  mistral: { base: "https://api.mistral.ai/v1", key: "MISTRAL_API_KEY" },
  openrouter: {
    base: "https://openrouter.ai/api/v1", key: "OPENROUTER_API_KEY",
    headers: { "HTTP-Referer": "https://afekis.github.io/afeks-design/", "X-Title": "AFEKS Design" },
  },
  pollinations: { base: "https://gen.pollinations.ai/v1", key: "POLLINATIONS_API_KEY" },
  // Bepul / bepul kreditli provayderlar — kalit Vault'ga qo'shilsa avtomatik yoqiladi
  hf: { base: "https://router.huggingface.co/v1", key: "HF_TOKEN" },
  cerebras: { base: "https://api.cerebras.ai/v1", key: "CEREBRAS_API_KEY" },
  github: { base: "https://models.github.ai/inference", key: "GITHUB_MODELS_TOKEN" },
  nvidia: { base: "https://integrate.api.nvidia.com/v1", key: "NVIDIA_API_KEY" },
  cloudflare: { base: "https://api.cloudflare.com/client/v4/accounts/{CF_ACCOUNT_ID}/ai/v1", key: "CLOUDFLARE_API_TOKEN" },
  together: { base: "https://api.together.xyz/v1", key: "TOGETHER_API_KEY" },
  chutes: { base: "https://llm.chutes.ai/v1", key: "CHUTES_API_KEY" },
  zhipu: { base: "https://open.bigmodel.cn/api/paas/v4", key: "ZHIPU_API_KEY" },
  cohere: { base: "https://api.cohere.ai/compatibility/v1", key: "COHERE_API_KEY" },
  deepseek: { base: "https://api.deepseek.com/v1", key: "DEEPSEEK_API_KEY" },
  modelscope: { base: "https://api-inference.modelscope.cn/v1", key: "MODELSCOPE_API_KEY" },
};

/** {CF_ACCOUNT_ID} kabi joylarni Vault'dan to'ldiradi */
export const baseOf = (p: { base: string }) => p.base.replace(/\{(\w+)\}/g, (_, k) => env(k));
/** Bitta provayderga bir nechta kalit: GROQ_API_KEY, GROQ_API_KEY_2, GROQ_API_KEY_3 … (limit tugasa keyingisi) */
export const keysOf = (p: { key: string }) => [env(p.key), env(p.key + "_2"), env(p.key + "_3"), env(p.key + "_4")].filter(Boolean);

// Yaqinda limitga urilgan provayder/model'ni bir muddat chetlab o'tamiz (javob tezroq chiqadi)
const COOL = new Map<string, number>();
export function coolDown(key: string, err: string) {
  const ms = /\b402\b|payment|billing|subscription|balance|Tunnel Unavailable|\b530\b|kvota tugagan/i.test(err) ? 15 * 60_000 : /\b429\b|rate|quota|high demand|\b503\b|navbati band/i.test(err) ? 60_000 : 0;
  if (ms) COOL.set(key, Date.now() + ms);
}
export const isCool = (key: string) => (COOL.get(key) ?? 0) > Date.now();
export const LAST_RESORT: Step = { provider: "pollinations", model: "openai" };

export function hasKey(provider: string) {
  if (["colab", "colab-image", "cloudflare", "web"].includes(provider)) return true;
  if (provider === "hf-video") return !!env("HF_TOKEN");
  if (provider === "hf-space") return true;
  if (provider === "gemini-image") return !!env("GEMINI_API_KEY");
  if (provider === "openrouter-image") return !!env("OPENROUTER_API_KEY");
  if (provider === "openrouter-video") return !!env("OPENROUTER_API_KEY");
  const p = OPENAI_COMPAT[provider];
  if (p) return !!env(p.key) && [...p.base.matchAll(/\{(\w+)\}/g)].every((m) => !!env(m[1]));
  if (provider === "huggingface") return !!env("HF_TOKEN");
  return false;
}

const settingsCache: { at: number; data: Record<string, any> } = { at: 0, data: {} };
export async function settings(): Promise<Record<string, any>> {
  if (Date.now() - settingsCache.at < 30_000) return settingsCache.data;
  const { data } = await db.from("app_settings").select("key,value");
  const out: Record<string, any> = {};
  for (const r of data ?? []) out[r.key] = r.value;
  settingsCache.at = Date.now();
  settingsCache.data = out;
  // Admin paneldan qo'shilgan yangi OpenAI-mos provayderlar: {"nomi":{"base":"https://.../v1","key":"KALIT_NOMI"}}
  for (const [name, p] of Object.entries((out.providers ?? {}) as Record<string, any>)) {
    if (p?.base && p?.key && !["groq", "gemini"].includes(name)) OPENAI_COMPAT[name] = { base: String(p.base).replace(/\/$/, ""), key: String(p.key) };
  }
  return out;
}
export async function chain(name: string): Promise<Step[]> {
  const s = await settings();
  return (s.models?.[name] ?? []).filter((x: Step) => hasKey(x.provider));
}
export async function cost(name: string): Promise<number> {
  const s = await settings();
  return Number(s.costs?.[name] ?? 0);
}

export const MODEL_NAMES: Record<string, string> = {
  "afeks-2.5": "AFEKS 2.5", "afeks-2.5-flash": "AFEKS 2.5 Flash", "afeks-kod": "AFEKS Kod", "afeks-tarjimon": "AFEKS Tarjimon",
  "afeks-3.1-pro": "AFEKS 3.1 Pro", "afeks-fikr": "AFEKS Fikr", "afeks-3.5-pro": "AFEKS 3.5 Pro",
  "afeks-luna": "Afeks Luna", "afeks-deepseek": "DeepSeek V4.1 Flash", "afeks-kimi": "Afeks Kimi Pro", "afeks-sonnet": "Afeks Sonnet",
  "afeks-sol": "Afeks Sol", "afeks-neon": "Afeks Neon", "afeks-opus": "Afeks Opus",
};
/** OpenRouter orqali chaqiriladigan premium modellar: asosiy model va bir xabar narxi (ball). */
export const PREMIUM: Record<string, { or: string; ball: number; extra?: Record<string, unknown> }> = {
  "afeks-luna": { or: "openai/gpt-6-luna", ball: 1 },
  "afeks-deepseek": { or: "deepseek/deepseek-v4.1-flash-1017", ball: 1 },
  "afeks-kimi": { or: "moonshotai/kimi-k3.1-pro", ball: 4 },
  "afeks-sonnet": { or: "anthropic/claude-sonnet-5.5", ball: 5 },
  "afeks-sol": { or: "openai/gpt-6.2-sol", ball: 5 },
  "afeks-neon": { or: "google/gemini-4-neon", ball: 5, extra: { reasoning: { effort: "low" } } },
  "afeks-opus": { or: "anthropic/claude-opus-5.5", ball: 10 },
};
const PLAN_RANK: Record<string, number> = { free: 0, pro: 1, ultra: 2, business: 2 };
export const MODEL_MIN: Record<string, number> = { "afeks-2.5": 0, "afeks-2.5-flash": 0, "afeks-kod": 0, "afeks-tarjimon": 0, "afeks-3.1-pro": 1, "afeks-fikr": 1, "afeks-3.5-pro": 2,
  "afeks-luna": 1, "afeks-deepseek": 1, "afeks-kimi": 1, "afeks-sonnet": 1, "afeks-sol": 1, "afeks-neon": 1, "afeks-opus": 2 };
/** Har model o'z vazifasiga moslangan qo'shimcha ko'rsatma */
export const MODEL_ROLE: Record<string, string> = {
  "afeks-2.5-flash": "You are the fastest AFEKS model: answer in as few words as fully answer the question; no long intros.",
  "afeks-kod": "You are a senior software engineer. Give working, complete code in fenced blocks with the language tag, then a short explanation of how to run it. Point out bugs and security issues you notice. Prefer standard libraries; mention exact versions when they matter.",
  "afeks-tarjimon": "You are a professional translator and editor (Uzbek Latin/Cyrillic, Russian, English, Chinese, Turkish, Korean). If the user gives text without saying the target language: translate Uzbek→English, anything else→Uzbek (Latin). Keep meaning, tone and formatting; give one best translation, then at most 2 short notes on tricky words. Convert between Uzbek Latin and Cyrillic when asked.",
  "afeks-luna": "You are a fast everyday assistant: quick answers, short texts, ideas and brief analysis.",
  "afeks-deepseek": "You are a fast everyday assistant: quick answers, short texts, ideas and brief analysis.",
  "afeks-kimi": "You are a senior engineer and architect: complex code, algorithms, large analyses and technical plans. Give complete working code and a clear plan.",
  "afeks-sonnet": "You are an expert writer and editor: natural, human-sounding prose for essays, assignments and edits. Avoid AI clichés, vary sentence length, keep the author's voice (humanizer).",
  "afeks-sol": "You are a deep-analysis model for large-context tasks: structure the reasoning, compare options, state assumptions.",
  "afeks-neon": "You are a deep-analysis model for large-context tasks: structure the reasoning, compare options, state assumptions.",
  "afeks-opus": "You are the most capable model for the hardest, most nuanced analyses. Be rigorous, careful and precise.",
  "afeks-fikr": "You are a careful reasoning model. For math, logic, science and planning: think step by step, check each step, show the key steps briefly in the answer and give a clearly marked final answer. If the problem is ambiguous, state your assumption.",
};
export function modelAllowed(model: string, plan: string, role: string) {
  if (role === "admin") return true;
  return (PLAN_RANK[plan] ?? 0) >= (MODEL_MIN[model] ?? 0);
}
export const normModel = (m: string) => (m in MODEL_NAMES ? m : "afeks-2.5");

export async function getUser(req: Request) {
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const { data } = await db.auth.getUser(token);
  return data.user ?? null;
}
export async function profile(uid: string) {
  const { data } = await db.from("profiles").select("role,plan,plan_expires_at,credits,settings").eq("id", uid).single();
  return data ?? { role: "user", plan: "free", credits: 0, settings: {} };
}

// ---------------------------------------------------------------- 6 soat / 7 kun limitlari (TZ-04)
const tkTime = (iso?: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  const same = d.toDateString() === new Date().toDateString();
  return new Intl.DateTimeFormat("uz-UZ", { timeZone: "Asia/Tashkent", hour: "2-digit", minute: "2-digit", ...(same ? {} : { day: "numeric", month: "long" }) }).format(d) + " (Toshkent vaqti)";
};
const fmtN = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
export function limitMessage(r: any) {
  const st = r.state ?? {};
  if (r.code === "limit_h6" || r.code === "limit_d7") {
    const h6 = r.code === "limit_h6";
    const lim = Number(h6 ? st.h6 : st.d7), used = Number(h6 ? st.used_h6 : st.used_d7);
    const left = Math.max(0, lim - used);
    return `${st.label ?? "Bu amal"}: ${h6 ? "so‘nggi 6 soatlik" : "so‘nggi 7 kunlik"} limit yetdi — ${fmtN(used)}/${fmtN(lim)} ${st.unit ?? ""} ishlatilgan, qoldi ${fmtN(left)}, bu ish uchun ${fmtN(Number(r.need))} kerak. Joy ${tkTime(h6 ? st.next_h6 : st.next_d7)} dan bo‘shay boshlaydi.`;
  }
  return r.error ?? "Limit tekshiruvi ishlamadi";
}
export type Reservation = { ok: boolean; id?: string; error?: string; code?: string; state?: any; duplicate?: boolean };
/** Ish boshida maksimal birlikni rezerv qiladi. */
export async function reserve(uid: string, feature: string, units: number, idem?: string | null, job?: string | null): Promise<Reservation> {
  if (units <= 0) return { ok: true };
  const { data, error } = await db.rpc("afeks_reserve", { p_user: uid, p_feature: feature, p_units: units, p_idem: idem ?? null, p_job: job ?? null });
  if (error) return { ok: false, error: "Limit hisobi vaqtincha ishlamadi. Qayta urinib ko‘ring.", code: "server" };
  const r = data as Reservation;
  if (!r.ok) return { ...r, error: limitMessage(r) };
  return r;
}
/** Faqat yetkazilgan qism sarf bo'ladi. */
export async function settle(r: Reservation | undefined, units?: number) {
  if (r?.id) await db.rpc("afeks_settle", { p_id: r.id, p_units: units ?? null });
}
export async function release(r: Reservation | undefined) {
  if (r?.id) await db.rpc("afeks_release", { p_id: r.id });
}
export const limitStatus = (code?: string) => (code === "plan" ? 403 : code === "server" ? 503 : 429);

export async function logGen(g: {
  user_id?: string | null; kind: string; provider?: string; model?: string; status: "ok" | "error";
  prompt?: string; result_url?: string; error?: string; credits?: number; duration_ms?: number;
}): Promise<string | null> {
  const { data } = await db.from("generations").insert({ ...g, prompt: g.prompt?.slice(0, 2000), error: g.error?.slice(0, 2000) }).select("id").single();
  if (g.status === "error") {
    const title = `${g.provider ?? "?"} / ${g.model ?? "?"}: ${g.kind} xatosi`;
    const since = new Date(Date.now() - 3600_000).toISOString();
    const { count } = await db.from("issues").select("id", { count: "exact", head: true }).eq("title", title).eq("resolved", false).gte("created_at", since);
    if (!count) await db.from("issues").insert({ level: "error", source: g.provider, title, details: g.error?.slice(0, 2000), user_id: g.user_id ?? null });
  }
  return data?.id ?? null;
}

export function withTimeout(ms: number) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(new Error(`timeout ${ms}ms`)), ms);
  return { signal: c.signal, done: () => clearTimeout(t) };
}
export const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function uploadMedia(uid: string, bytes: Uint8Array, contentType: string, ext: string, folder = "") {
  const path = `${uid}/${folder ? folder + "/" : ""}${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
  const { error } = await db.storage.from("media").upload(path, bytes, { contentType, upsert: false });
  if (error) throw new Error("Storage: " + error.message);
  return db.storage.from("media").getPublicUrl(path).data.publicUrl;
}
export function b64ToBytes(b64: string) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
export function bytesToB64(bytes: Uint8Array) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
export async function sha256(s: string) {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
  return [...d].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function clearSettingsCache() { settingsCache.at = 0; vaultAt = 0; }

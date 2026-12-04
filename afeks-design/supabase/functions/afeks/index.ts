// AFEKS Design — yagona server funksiyasi (Supabase Edge Function, Deno)
// Marshrutlar: /afeks/chat, /image, /video, /slides, /research, /transcribe, /tts, /health, /telegram-auth
// Barcha API kalitlar faqat Supabase Secrets'da saqlanadi — kodda hech qanday kalit yo'q.

import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";

const SB_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const db: SupabaseClient = createClient(SB_URL, SERVICE, { auth: { persistSession: false } });
// Kalitlar: avval Edge Function Secrets, bo'lmasa Supabase Vault (faqat service_role o'qiy oladi)
let VAULT: Record<string, string> = {};
let vaultAt = 0;
async function loadSecrets() {
  if (Date.now() - vaultAt < 60_000) return;
  const { data } = await db.rpc("afeks_get_secrets");
  if (data && typeof data === "object") VAULT = data as Record<string, string>;
  vaultAt = Date.now();
}
const env = (k: string) => (Deno.env.get(k) || VAULT[k] || "").trim();

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...CORS, "Content-Type": "application/json" } });

// ---------------------------------------------------------------- provayderlar
type Step = { provider: string; model: string };
const OPENAI_COMPAT: Record<string, { base: string; key: string; headers?: Record<string, string> }> = {
  groq: { base: "https://api.groq.com/openai/v1", key: "GROQ_API_KEY" },
  gemini: { base: "https://generativelanguage.googleapis.com/v1beta/openai", key: "GEMINI_API_KEY" },
  sambanova: { base: "https://api.sambanova.ai/v1", key: "SAMBANOVA_API_KEY" },
  mistral: { base: "https://api.mistral.ai/v1", key: "MISTRAL_API_KEY" },
  openrouter: {
    base: "https://openrouter.ai/api/v1", key: "OPENROUTER_API_KEY",
    headers: { "HTTP-Referer": "https://afekis.github.io/afeks-design/", "X-Title": "AFEKS Design" },
  },
  pollinations: { base: "https://gen.pollinations.ai/v1", key: "POLLINATIONS_API_KEY" },
};
// Har doim oxirgi zaxira sifatida ishlaydigan qadam
const LAST_RESORT: Step = { provider: "pollinations", model: "openai" };

function hasKey(provider: string) {
  if (provider === "colab" || provider === "cloudflare") return true; // url sozlamalarda
  const p = OPENAI_COMPAT[provider];
  if (p) return !!env(p.key);
  if (provider === "huggingface") return !!env("HF_TOKEN");
  return false;
}

// ---------------------------------------------------------------- yordamchilar
const settingsCache: { at: number; data: Record<string, any> } = { at: 0, data: {} };
async function settings(): Promise<Record<string, any>> {
  if (Date.now() - settingsCache.at < 30_000) return settingsCache.data;
  const { data } = await db.from("app_settings").select("key,value");
  const out: Record<string, any> = {};
  for (const r of data ?? []) out[r.key] = r.value;
  settingsCache.at = Date.now();
  settingsCache.data = out;
  return out;
}
async function chain(name: string): Promise<Step[]> {
  const s = await settings();
  const list: Step[] = (s.models?.[name] ?? []).filter((x: Step) => hasKey(x.provider));
  return list;
}
async function cost(name: string): Promise<number> {
  const s = await settings();
  return Number(s.costs?.[name] ?? 0);
}

async function getUser(req: Request) {
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const { data } = await db.auth.getUser(token);
  return data.user ?? null;
}

async function spend(uid: string, kind: string, c: number) {
  const { data, error } = await db.rpc("afeks_spend", { p_user: uid, p_kind: kind, p_cost: c });
  if (error) return { ok: false, error: error.message };
  return data as { ok: boolean; error?: string; code?: string; plan?: string; credits?: number };
}
async function refund(uid: string, c: number) {
  if (c > 0) await db.rpc("afeks_refund", { p_user: uid, p_cost: c });
}

async function logGen(g: {
  user_id?: string | null; kind: string; provider?: string; model?: string; status: "ok" | "error";
  prompt?: string; result_url?: string; error?: string; credits?: number; duration_ms?: number;
}) {
  await db.from("generations").insert({ ...g, prompt: g.prompt?.slice(0, 2000), error: g.error?.slice(0, 2000) });
  if (g.status === "error") {
    const title = `${g.provider ?? "?"} / ${g.model ?? "?"}: ${g.kind} xatosi`;
    const since = new Date(Date.now() - 3600_000).toISOString();
    const { count } = await db.from("issues").select("id", { count: "exact", head: true })
      .eq("title", title).eq("resolved", false).gte("created_at", since);
    if (!count) {
      await db.from("issues").insert({ level: "error", source: g.provider, title, details: g.error?.slice(0, 2000), user_id: g.user_id ?? null });
    }
  }
}

function withTimeout(ms: number) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(new Error(`timeout ${ms}ms`)), ms);
  return { signal: c.signal, done: () => clearTimeout(t) };
}
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function uploadMedia(uid: string, bytes: Uint8Array, contentType: string, ext: string) {
  const path = `${uid}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
  const { error } = await db.storage.from("media").upload(path, bytes, { contentType, upsert: false });
  if (error) throw new Error("Storage: " + error.message);
  return db.storage.from("media").getPublicUrl(path).data.publicUrl;
}
function b64ToBytes(b64: string) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// ---------------------------------------------------------------- matn (LLM)
type Msg = { role: "system" | "user" | "assistant"; content: any };

async function completeOnce(step: Step, messages: Msg[], opts: { max_tokens?: number; temperature?: number; json?: boolean; timeout?: number; extra?: Record<string, unknown> } = {}) {
  const p = OPENAI_COMPAT[step.provider];
  if (!p) throw new Error("Noma'lum provayder: " + step.provider);
  const t = withTimeout(opts.timeout ?? 60_000);
  try {
    const body: Record<string, unknown> = {
      model: step.model, messages, temperature: opts.temperature ?? 0.7, max_tokens: opts.max_tokens ?? 2048, ...(opts.extra ?? {}),
    };
    if (opts.json) body.response_format = { type: "json_object" };
    const r = await fetch(`${p.base}/chat/completions`, {
      method: "POST", signal: t.signal,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${env(p.key)}`, ...(p.headers ?? {}) },
      body: JSON.stringify(body),
    });
    const txt = await r.text();
    if (!r.ok) throw new Error(`${step.provider} ${r.status}: ${txt.slice(0, 300)}`);
    const d = JSON.parse(txt);
    const msg = d.choices?.[0]?.message ?? {};
    const content = typeof msg.content === "string" ? msg.content : (msg.content ?? []).map((x: any) => x.text ?? "").join("");
    if (!content && !msg.images) throw new Error(`${step.provider}: bo'sh javob`);
    return { content: content as string, raw: d, msg };
  } finally { t.done(); }
}

/** Zanjir bo'yicha: biri ishlamasa keyingisi. */
async function completeChain(steps: Step[], messages: Msg[], opts: Parameters<typeof completeOnce>[2] = {}, uid?: string, kind = "chat") {
  const errors: string[] = [];
  for (const step of [...steps, LAST_RESORT]) {
    if (!hasKey(step.provider)) continue;
    const t0 = Date.now();
    try {
      const r = await completeOnce(step, messages, opts);
      return { ...r, step, ms: Date.now() - t0 };
    } catch (e) {
      errors.push(errText(e));
      await logGen({ user_id: uid, kind, provider: step.provider, model: step.model, status: "error", error: errText(e), duration_ms: Date.now() - t0 });
    }
  }
  throw new Error("Barcha modellar javob bermadi: " + errors.join(" | ").slice(0, 600));
}

/** Streaming: tokenlar boshlangandan keyin uzilsa — keyingi model aynan shu joydan davom ettiradi. */
async function* streamChain(steps: Step[], messages: Msg[], opts: { max_tokens?: number; temperature?: number }, uid: string) {
  let acc = "";
  const all = [...steps, LAST_RESORT].filter((s) => hasKey(s.provider));
  for (let i = 0; i < all.length; i++) {
    const step = all[i];
    const p = OPENAI_COMPAT[step.provider];
    const msgs: Msg[] = acc
      ? [...messages, { role: "assistant", content: acc }, { role: "user", content: "Javobingiz uzilib qoldi. Aynan to'xtagan joydan, hech narsani takrorlamasdan davom ettiring." }]
      : messages;
    const t0 = Date.now();
    const t = withTimeout(90_000);
    try {
      const r = await fetch(`${p.base}/chat/completions`, {
        method: "POST", signal: t.signal,
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${env(p.key)}`, ...(p.headers ?? {}) },
        body: JSON.stringify({ model: step.model, messages: msgs, stream: true, temperature: opts.temperature ?? 0.7, max_tokens: opts.max_tokens ?? 4096 }),
      });
      if (!r.ok || !r.body) throw new Error(`${step.provider} ${r.status}: ${(await r.text()).slice(0, 300)}`);
      yield { t: "meta", provider: step.provider, model: step.model, resumed: !!acc };
      const reader = r.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      let got = false;
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const lines = buf.split("\n");
        buf = lines.pop() ?? "";
        for (const line of lines) {
          const l = line.trim();
          if (!l.startsWith("data:")) continue;
          const data = l.slice(5).trim();
          if (data === "[DONE]") continue;
          try {
            const d = JSON.parse(data);
            if (d.error) throw new Error(JSON.stringify(d.error).slice(0, 300));
            const delta = d.choices?.[0]?.delta?.content;
            if (delta) { got = true; acc += delta; yield { t: "delta", v: delta }; }
          } catch (e) {
            if (e instanceof SyntaxError) continue;
            throw e;
          }
        }
      }
      if (!got) throw new Error(`${step.provider}: bo'sh javob`);
      await logGen({ user_id: uid, kind: "chat", provider: step.provider, model: step.model, status: "ok", duration_ms: Date.now() - t0 });
      yield { t: "done", text: acc, provider: step.provider, model: step.model };
      return;
    } catch (e) {
      await logGen({ user_id: uid, kind: "chat", provider: step.provider, model: step.model, status: "error", error: errText(e), duration_ms: Date.now() - t0 });
      if (i < all.length - 1) yield { t: "switch", from: step.provider, reason: errText(e).slice(0, 160) };
    } finally { t.done(); }
  }
  yield { t: "error", error: "Hozir barcha modellar band. Bir daqiqadan keyin qayta urining." };
}

const SYSTEM = (lang: string, custom: string, model: string) => `Siz AFEKS Design platformasining yordamchisisiz, nomingiz "${model === "afeks-3.5-pro" ? "AFEKS 3.5 Pro" : "AFEKS 2.5"}". AFEKS COMPANY tomonidan yaratilgan.
Platforma imkoniyatlari: chat, rasm yasash, video yasash, prezentatsiya (slaydlar + diktor ovozi + motion video), assignment (manbali chuqur ilmiy ish), ovozli suhbat.
Foydalanuvchi rasm/video/prezentatsiya so'rasa — tegishli studiyani (pastdagi rejim tugmalari) ishlatishni qisqa tavsiya qiling.
Javob tili: ${lang === "auto" ? "foydalanuvchi yozgan til (asosan o'zbek, lotin yozuvida)" : lang}. Markdown ishlating: sarlavha, ro'yxat, jadval, kod bloklari.
Faktlarni to'qib chiqarmang; bilmasangiz ochiq ayting. Qisqa va aniq yozing, kerak bo'lsa batafsil.
${custom ? "\nFoydalanuvchining shaxsiy ko'rsatmalari:\n" + custom.slice(0, 2000) : ""}`;

// ---------------------------------------------------------------- marshrutlar
async function routeChat(req: Request, uid: string) {
  const body = await req.json();
  const model = body.model === "afeks-3.5-pro" ? "afeks-3.5-pro" : "afeks-2.5";
  const c = await cost(model === "afeks-3.5-pro" ? "chat_3_5_pro" : "chat_2_5");
  const sp = await spend(uid, "chat", c);
  if (!sp.ok) return json({ error: sp.error, code: sp.code }, 429);

  const history: Msg[] = (body.messages ?? []).slice(-24).map((m: any) => ({
    role: m.role === "assistant" ? "assistant" : "user", content: String(m.content ?? "").slice(0, 24_000),
  }));
  const system: Msg = { role: "system", content: SYSTEM(body.language ?? "auto", body.instructions ?? "", model) };
  const steps = await chain(model);
  const temperature = Math.min(Math.max(Number(body.temperature ?? 0.7), 0), 1.5);

  // AFEKS 3.5 Pro: tezkor model avval reja tuzadi, kuchli model shu reja asosida yakuniy javob yozadi.
  let planner: Msg[] = [];
  if (model === "afeks-3.5-pro" && history.length) {
    try {
      const fast = (await chain("afeks-2.5")).slice(0, 2);
      if (fast.length) {
        const r = await completeChain(fast, [
          { role: "system", content: "Siz rejalovchi modelsiz. Foydalanuvchi savoliga javob berish uchun 3-7 bandlik qisqa reja, e'tibor beriladigan nozik joylar va tekshirilishi kerak bo'lgan faktlarni yozing. Javobning o'zini yozmang." },
          history[history.length - 1],
        ], { max_tokens: 1500, temperature: 0.3, timeout: 15_000 }, uid);
        planner = [{ role: "system", content: "Yordamchi model tuzgan reja (foydalanuvchiga ko'rsatmang, faqat yo'l-yo'riq):\n" + r.content }];
      }
    } catch { /* reja bo'lmasa ham davom etamiz */ }
  }

  const stream = new ReadableStream({
    async start(ctrl) {
      const enc = new TextEncoder();
      const send = (o: unknown) => ctrl.enqueue(enc.encode(`data: ${JSON.stringify(o)}\n\n`));
      send({ t: "start", credits: sp.credits, planned: planner.length > 0 });
      let finished = false;
      for await (const ev of streamChain(steps, [system, ...planner, ...history], { temperature, max_tokens: model === "afeks-3.5-pro" ? 8192 : 4096 }, uid)) {
        send(ev);
        if (ev.t === "done") finished = true;
      }
      if (!finished) await refund(uid, c);
      ctrl.close();
    },
  });
  return new Response(stream, { headers: { ...CORS, "Content-Type": "text/event-stream", "Cache-Control": "no-cache" } });
}

async function enhancePrompt(prompt: string, uid: string, kind: "image" | "video") {
  try {
    const fast = (await chain("afeks-2.5")).slice(0, 2);
    if (!fast.length) return prompt;
    const r = await completeChain(fast, [
      { role: "system", content: `You turn a user's ${kind} request (any language, often Uzbek) into one detailed English ${kind} prompt: subject, composition, lighting, style, camera${kind === "video" ? ", motion" : ""}. Keep any text the user wants in the image in quotes, in its original language. Output only the prompt, max 90 words.` },
      { role: "user", content: prompt },
    ], { max_tokens: 1200, temperature: 0.5, timeout: 12_000 }, uid);
    return r.content.trim().replace(/^"|"$/g, "") || prompt;
  } catch { return prompt; }
}

const SIZES: Record<string, [number, number]> = { "1:1": [1024, 1024], "16:9": [1344, 768], "9:16": [768, 1344], "4:3": [1152, 864], "3:4": [864, 1152] };

async function makeImage(uid: string, prompt: string, aspect: string): Promise<{ url: string; provider: string; model: string }> {
  const [w, h] = SIZES[aspect] ?? SIZES["1:1"];
  const s = await settings();
  const errors: string[] = [];
  for (const step of await chain("image")) {
    const t0 = Date.now();
    const t = withTimeout(70_000);
    try {
      let bytes: Uint8Array | null = null;
      let type = "image/jpeg";
      if (step.provider === "cloudflare") {
        const url = String(s.cloudflare_worker_url ?? "").trim();
        if (!url) continue;
        const r = await fetch(url, {
          method: "POST", signal: t.signal,
          headers: { "Content-Type": "application/json", ...(env("CF_WORKER_KEY") ? { Authorization: `Bearer ${env("CF_WORKER_KEY")}` } : {}) },
          body: JSON.stringify({ prompt, steps: 6 }),
        });
        if (!r.ok) throw new Error(`cloudflare ${r.status}: ${(await r.text()).slice(0, 200)}`);
        type = r.headers.get("content-type") ?? type;
        bytes = new Uint8Array(await r.arrayBuffer());
      } else if (step.provider === "pollinations") {
        const u = `https://gen.pollinations.ai/image/${encodeURIComponent(prompt)}?model=${encodeURIComponent(step.model)}&width=${w}&height=${h}&nologo=true&enhance=false&seed=${Math.floor(Math.random() * 1e9)}`;
        const r = await fetch(u, { signal: t.signal, headers: { Authorization: `Bearer ${env("POLLINATIONS_API_KEY")}` } });
        if (!r.ok) throw new Error(`pollinations ${r.status}: ${(await r.text()).slice(0, 200)}`);
        type = r.headers.get("content-type") ?? type;
        if (!type.startsWith("image/")) throw new Error("pollinations: rasm qaytmadi (" + type + ")");
        bytes = new Uint8Array(await r.arrayBuffer());
      } else if (step.provider === "huggingface") {
        const r = await fetch(`https://router.huggingface.co/hf-inference/models/${step.model}`, {
          method: "POST", signal: t.signal,
          headers: { Authorization: `Bearer ${env("HF_TOKEN")}`, "Content-Type": "application/json", Accept: "image/jpeg" },
          body: JSON.stringify({ inputs: prompt, parameters: { width: Math.min(w, 1024), height: Math.min(h, 1024) } }),
        });
        if (!r.ok) throw new Error(`huggingface ${r.status}: ${(await r.text()).slice(0, 200)}`);
        type = r.headers.get("content-type") ?? type;
        bytes = new Uint8Array(await r.arrayBuffer());
      } else if (step.provider === "openrouter") {
        const r = await completeOnce(step, [{ role: "user", content: `Generate an image (${aspect}): ${prompt}` }], {
          timeout: 90_000, max_tokens: 1024, extra: { modalities: ["image", "text"], image_config: { aspect_ratio: aspect } },
        });
        const dataUrl: string | undefined = r.msg.images?.[0]?.image_url?.url;
        if (!dataUrl) throw new Error("openrouter: rasm qaytmadi");
        const m = dataUrl.match(/^data:(.+?);base64,(.*)$/);
        if (m) { type = m[1]; bytes = b64ToBytes(m[2]); }
        else { const rr = await fetch(dataUrl); type = rr.headers.get("content-type") ?? type; bytes = new Uint8Array(await rr.arrayBuffer()); }
      } else continue;

      if (!bytes || bytes.length < 1000) throw new Error(`${step.provider}: rasm juda kichik/bo'sh`);
      const ext = type.includes("png") ? "png" : type.includes("webp") ? "webp" : "jpg";
      const url = await uploadMedia(uid, bytes, type, ext);
      await logGen({ user_id: uid, kind: "image", provider: step.provider, model: step.model, status: "ok", prompt, result_url: url, duration_ms: Date.now() - t0 });
      return { url, provider: step.provider, model: step.model };
    } catch (e) {
      errors.push(errText(e));
      await logGen({ user_id: uid, kind: "image", provider: step.provider, model: step.model, status: "error", prompt, error: errText(e), duration_ms: Date.now() - t0 });
    } finally { t.done(); }
  }
  throw new Error("Rasm yaratilmadi: " + errors.join(" | ").slice(0, 500));
}

async function routeImage(req: Request, uid: string) {
  const body = await req.json();
  const prompt = String(body.prompt ?? "").trim().slice(0, 2000);
  if (!prompt) return json({ error: "Rasm tavsifini yozing" }, 400);
  const n = Math.min(Math.max(Number(body.count ?? 1), 1), 4);
  const c = (await cost("image")) * n;
  const sp = await spend(uid, "image", c);
  if (!sp.ok) return json({ error: sp.error, code: sp.code }, 429);
  const finalPrompt = body.enhance === false ? prompt : await enhancePrompt(prompt + (body.style ? `, style: ${body.style}` : ""), uid, "image");
  const results = await Promise.allSettled(Array.from({ length: n }, () => makeImage(uid, finalPrompt, body.aspect ?? "1:1")));
  const ok = results.filter((r): r is PromiseFulfilledResult<{ url: string; provider: string; model: string }> => r.status === "fulfilled").map((r) => r.value);
  const failed = n - ok.length;
  if (failed) await refund(uid, (c / n) * failed);
  if (!ok.length) return json({ error: (results[0] as PromiseRejectedResult).reason?.message ?? "Rasm yaratilmadi" }, 502);
  return json({ images: ok, prompt: finalPrompt, credits: (sp.credits ?? 0) + (c / n) * failed });
}

async function routeVideo(req: Request, uid: string) {
  const body = await req.json();
  const prompt = String(body.prompt ?? "").trim().slice(0, 1500);
  if (!prompt) return json({ error: "Video tavsifini yozing" }, 400);
  const c = await cost("video");
  const sp = await spend(uid, "video", c);
  if (!sp.ok) return json({ error: sp.error, code: sp.code }, 429);
  const finalPrompt = await enhancePrompt(prompt, uid, "video");
  const duration = Math.min(Math.max(Number(body.duration ?? 5), 2), 10);
  const s = await settings();
  const errors: string[] = [];
  for (const step of await chain("video")) {
    const t0 = Date.now();
    const t = withTimeout(140_000);
    try {
      let bytes: Uint8Array | null = null;
      let type = "video/mp4";
      if (step.provider === "colab") {
        const base = String(s.colab_url ?? "").trim().replace(/\/$/, "");
        if (!base) continue;
        const r = await fetch(`${base}/generate`, {
          method: "POST", signal: t.signal,
          headers: { "Content-Type": "application/json", "bypass-tunnel-reminder": "true", "User-Agent": "afeks-design" },
          body: JSON.stringify({ prompt: finalPrompt, image_url: body.image_url ?? null, duration }),
        });
        if (!r.ok) throw new Error(`colab ${r.status}: ${(await r.text()).slice(0, 200)}`);
        type = r.headers.get("content-type") ?? type;
        if (type.includes("json")) {
          const d = await r.json();
          if (d.url) { const rr = await fetch(d.url, { headers: { "bypass-tunnel-reminder": "true" } }); type = rr.headers.get("content-type") ?? "video/mp4"; bytes = new Uint8Array(await rr.arrayBuffer()); }
          else if (d.video_base64) bytes = b64ToBytes(d.video_base64);
          else throw new Error("colab: javobda video yo'q");
        } else bytes = new Uint8Array(await r.arrayBuffer());
      } else if (step.provider === "pollinations") {
        let u = `https://gen.pollinations.ai/image/${encodeURIComponent(finalPrompt)}?model=${encodeURIComponent(step.model)}&duration=${duration}&aspectRatio=${encodeURIComponent(body.aspect ?? "16:9")}&nologo=true`;
        if (body.image_url) u += `&image=${encodeURIComponent(body.image_url)}`;
        const r = await fetch(u, { signal: t.signal, headers: { Authorization: `Bearer ${env("POLLINATIONS_API_KEY")}` } });
        if (!r.ok) throw new Error(`pollinations ${r.status}: ${(await r.text()).slice(0, 200)}`);
        type = r.headers.get("content-type") ?? type;
        if (!type.startsWith("video/")) throw new Error("pollinations: video qaytmadi (" + type + ")");
        bytes = new Uint8Array(await r.arrayBuffer());
      } else continue;
      if (!bytes || bytes.length < 10_000) throw new Error(`${step.provider}: video bo'sh`);
      const url = await uploadMedia(uid, bytes, type, type.includes("webm") ? "webm" : "mp4");
      await logGen({ user_id: uid, kind: "video", provider: step.provider, model: step.model, status: "ok", prompt, result_url: url, credits: c, duration_ms: Date.now() - t0 });
      return json({ url, provider: step.provider, model: step.model, prompt: finalPrompt, credits: sp.credits });
    } catch (e) {
      errors.push(errText(e));
      await logGen({ user_id: uid, kind: "video", provider: step.provider, model: step.model, status: "error", prompt, error: errText(e), duration_ms: Date.now() - t0 });
    } finally { t.done(); }
  }
  await refund(uid, c);
  return json({ error: "AI video hozir yaratilmadi. Prezentatsiya studiyasidagi “Motion video” har doim ishlaydi.", details: errors.join(" | ").slice(0, 500) }, 502);
}

function parseJsonLoose(s: string) {
  const m = s.match(/```(?:json)?\s*([\s\S]*?)```/);
  const raw = (m ? m[1] : s).trim();
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  return JSON.parse(raw.slice(start, end + 1));
}

async function routeSlides(req: Request, uid: string) {
  const body = await req.json();
  const topic = String(body.topic ?? "").trim().slice(0, 1500);
  if (!topic) return json({ error: "Mavzuni yozing" }, 400);
  const count = Math.min(Math.max(Number(body.count ?? 7), 3), 15);
  const withImages = body.images !== false;
  const c = (await cost("slides")) + (withImages ? count * Math.max(1, Math.round((await cost("image")) / 2)) : 0);
  const sp = await spend(uid, "slides", c);
  if (!sp.ok) return json({ error: sp.error, code: sp.code }, 429);
  try {
    const steps = await chain(body.model === "afeks-3.5-pro" ? "afeks-3.5-pro" : "afeks-2.5");
    const r = await completeChain(steps, [
      { role: "system", content: `Siz professional prezentatsiya dizayneri va ssenariy muallifisiz. Faqat JSON qaytaring:
{"title":"...","subtitle":"...","theme":{"bg":"#hex","fg":"#hex","accent":"#hex"},"slides":[{"title":"...","bullets":["..."],"narration":"diktor matni 2-4 gap","image_prompt":"English image prompt, ${body.style ?? "3D minimal, soft light"}","layout":"split|full|text|quote|stats","stat":{"value":"","label":""}}]}
Til: ${body.language ?? "o'zbek (lotin)"}. ${count} ta slayd. Birinchisi — muqova, oxirgisi — xulosa/taklif. Har slaydda 2-4 qisqa band. Raqam va faktlarni to'qimang; aniq bo'lmasa umumiy yozing.` },
      { role: "user", content: `Mavzu: ${topic}${body.audience ? `\nAuditoriya: ${body.audience}` : ""}` },
    ], { json: true, max_tokens: 6000, temperature: 0.6, timeout: 80_000 }, uid, "slides");
    const deck = parseJsonLoose(r.content);
    deck.slides = (deck.slides ?? []).slice(0, count);
    if (withImages) {
      const queue = deck.slides.map((sl: any, i: number) => async () => {
        try { sl.image = (await makeImage(uid, sl.image_prompt || sl.title, "16:9")).url; } catch { sl.image = null; }
        return i;
      });
      const workers = Array.from({ length: 4 }, async () => { while (queue.length) await queue.shift()!(); });
      await Promise.all(workers);
    }
    await logGen({ user_id: uid, kind: "slides", provider: r.step.provider, model: r.step.model, status: "ok", prompt: topic, credits: c, duration_ms: r.ms });
    return json({ deck, credits: sp.credits });
  } catch (e) {
    await refund(uid, c);
    return json({ error: "Prezentatsiya tuzilmadi: " + errText(e).slice(0, 300) }, 502);
  }
}

// Assignment: 1) Google Search bilan izlanish (haqiqiy manbalar) 2) kuchli model bilan yozish
async function researchWithSources(topic: string, lang: string, uid: string) {
  const errors: string[] = [];
  for (const step of await chain("research")) {
    const t0 = Date.now();
    const t = withTimeout(90_000);
    try {
      const prompt = `Mavzu: "${topic}". Ushbu mavzu bo'yicha chuqur izlanish qiling: ta'riflar, tarix, asosiy nazariyalar, statistik ma'lumotlar (manbasi bilan), so'nggi tadqiqotlar, O'zbekiston kontekstidagi ma'lumotlar (agar bo'lsa), turli qarashlar. Faqat topilgan manbalarga tayaning. Har bir faktdan keyin [manba raqami] qo'ying. Til: ${lang}.`;
      if (step.provider === "gemini") {
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${step.model}:generateContent`, {
          method: "POST", signal: t.signal,
          headers: { "Content-Type": "application/json", "x-goog-api-key": env("GEMINI_API_KEY") },
          body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }] }], tools: [{ google_search: {} }], generationConfig: { temperature: 0.3, maxOutputTokens: 8192 } }),
        });
        const txt = await r.text();
        if (!r.ok) throw new Error(`gemini ${r.status}: ${txt.slice(0, 300)}`);
        const d = JSON.parse(txt);
        const cand = d.candidates?.[0];
        const notes = (cand?.content?.parts ?? []).map((p: any) => p.text ?? "").join("");
        const chunks = cand?.groundingMetadata?.groundingChunks ?? [];
        const sources = chunks.map((ch: any) => ({ title: ch.web?.title ?? ch.web?.domain ?? "Manba", url: ch.web?.uri })).filter((x: any) => x.url);
        if (!notes) throw new Error("gemini: bo'sh javob");
        await logGen({ user_id: uid, kind: "research", provider: step.provider, model: step.model, status: "ok", prompt: topic, duration_ms: Date.now() - t0 });
        return { notes, sources, step };
      }
      if (step.provider === "openrouter") {
        const r = await completeOnce(step, [{ role: "user", content: prompt }], { timeout: 90_000, max_tokens: 6000, temperature: 0.3, extra: { plugins: [{ id: "web", max_results: 10 }] } });
        const ann = r.msg.annotations ?? [];
        const sources = ann.filter((a: any) => a.type === "url_citation").map((a: any) => ({ title: a.url_citation?.title ?? "Manba", url: a.url_citation?.url }));
        await logGen({ user_id: uid, kind: "research", provider: step.provider, model: step.model, status: "ok", prompt: topic, duration_ms: Date.now() - t0 });
        return { notes: r.content, sources, step };
      }
    } catch (e) {
      errors.push(errText(e));
      await logGen({ user_id: uid, kind: "research", provider: step.provider, model: step.model, status: "error", prompt: topic, error: errText(e), duration_ms: Date.now() - t0 });
    } finally { t.done(); }
  }
  throw new Error("Internetdan izlanish ishlamadi: " + errors.join(" | ").slice(0, 400));
}

async function routeResearch(req: Request, uid: string) {
  const body = await req.json();
  const topic = String(body.topic ?? "").trim().slice(0, 1000);
  if (!topic) return json({ error: "Mavzuni yozing" }, 400);
  const c = await cost("research");
  const sp = await spend(uid, "research", c);
  if (!sp.ok) return json({ error: sp.error, code: sp.code }, 429);
  const lang = body.language === "ru" ? "rus tili" : body.language === "en" ? "ingliz tili" : "o'zbek tili (lotin)";
  const kindName: Record<string, string> = { referat: "referat", kurs: "kurs ishi", maqola: "ilmiy maqola", esse: "esse", mustaqil: "mustaqil ish", taqdimot: "taqdimot matni" };
  const pages = Math.min(Math.max(Number(body.pages ?? 5), 2), 20);

  const { data: row } = await db.from("assignments").insert({
    user_id: uid, topic, kind: body.kind ?? "referat", level: body.level ?? null, language: body.language ?? "uz", pages, status: "researching",
  }).select("id").single();

  try {
    const research = await researchWithSources(topic, lang, uid);
    const sourceList = research.sources.map((s: any, i: number) => `[${i + 1}] ${s.title} — ${s.url}`).join("\n");
    await db.from("assignments").update({ status: "writing", sources: research.sources }).eq("id", row!.id);

    const writer = await completeChain(await chain("afeks-3.5-pro"), [
      { role: "system", content: `Siz akademik yozuv bo'yicha mutaxassissiz. ${kindName[body.kind] ?? "referat"} yozing, hajmi taxminan ${pages} bet (${pages * 320} so'z). Til: ${lang}. Daraja: ${body.level ?? "talaba"}.
Tuzilma (Markdown): # Sarlavha; Reja; Kirish (dolzarblik, maqsad, vazifalar); 2-4 ta asosiy bob va bo'limlar; Xulosa; Foydalanilgan adabiyotlar.
QOIDALAR: faqat quyidagi izlanish eslatmalari va manbalardagi faktlardan foydalaning; har bir fakt yoki raqamdan keyin [n] havola qo'ying (n — manba raqami). Manba ro'yxatini o'zgartirmang va yangi manba to'qimang. Akademik, ravon, takrorsiz yozing.${body.requirements ? "\nQo'shimcha talablar: " + String(body.requirements).slice(0, 1000) : ""}` },
      { role: "user", content: `Mavzu: ${topic}\n\nIZLANISH ESLATMALARI:\n${research.notes.slice(0, 30_000)}\n\nMANBALAR:\n${sourceList || "(manba topilmadi)"}` },
    ], { max_tokens: Math.min(16000, pages * 900), temperature: 0.5, timeout: 120_000 }, uid, "research");

    let content = writer.content;
    if (research.sources.length && !/Foydalanilgan adabiyotlar|Список литературы|References/i.test(content.slice(-4000))) {
      content += "\n\n## Foydalanilgan adabiyotlar\n" + research.sources.map((s: any, i: number) => `${i + 1}. [${s.title}](${s.url})`).join("\n");
    }
    await db.from("assignments").update({ status: "done", content, model: `${research.step.provider}+${writer.step.provider}` }).eq("id", row!.id);
    return json({ id: row!.id, content, sources: research.sources, credits: sp.credits });
  } catch (e) {
    await refund(uid, c);
    await db.from("assignments").update({ status: "error", content: errText(e) }).eq("id", row!.id);
    return json({ error: errText(e).slice(0, 400), id: row!.id }, 502);
  }
}

async function routeTranscribe(req: Request, uid: string) {
  const sp = await spend(uid, "voice", await cost("voice"));
  if (!sp.ok) return json({ error: sp.error, code: sp.code }, 429);
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) return json({ error: "Audio fayl yo'q" }, 400);
  const errors: string[] = [];
  for (const step of [...(await chain("stt")), { provider: "openrouter", model: "" }]) {
    if (step.provider !== "groq") continue;
    const t0 = Date.now();
    try {
      const f = new FormData();
      f.append("file", file, file.name || "audio.webm");
      f.append("model", step.model);
      if (form.get("language")) f.append("language", String(form.get("language")));
      const r = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", { method: "POST", headers: { Authorization: `Bearer ${env("GROQ_API_KEY")}` }, body: f });
      const txt = await r.text();
      if (!r.ok) throw new Error(`groq ${r.status}: ${txt.slice(0, 200)}`);
      await logGen({ user_id: uid, kind: "voice", provider: step.provider, model: step.model, status: "ok", duration_ms: Date.now() - t0 });
      return json({ text: JSON.parse(txt).text ?? "" });
    } catch (e) {
      errors.push(errText(e));
      await logGen({ user_id: uid, kind: "voice", provider: step.provider, model: step.model, status: "error", error: errText(e) });
    }
  }
  return json({ error: "Ovozni matnga aylantirib bo'lmadi", details: errors.join(" | ") }, 502);
}

// Gemini TTS (PCM 24kHz) — ishlamasa brauzer ovozi ishlatiladi
async function routeTts(req: Request, uid: string) {
  const body = await req.json();
  const text = String(body.text ?? "").slice(0, 3000);
  if (!text || !env("GEMINI_API_KEY")) return json({ error: "TTS yo'q" }, 400);
  const s = await settings();
  const model = s.models?.tts?.[0]?.model ?? "gemini-2.5-flash-preview-tts";
  const t = withTimeout(60_000);
  try {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST", signal: t.signal,
      headers: { "Content-Type": "application/json", "x-goog-api-key": env("GEMINI_API_KEY") },
      body: JSON.stringify({
        contents: [{ parts: [{ text }] }],
        generationConfig: { responseModalities: ["AUDIO"], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: body.voice ?? "Kore" } } } },
      }),
    });
    const txt = await r.text();
    if (!r.ok) throw new Error(`gemini-tts ${r.status}: ${txt.slice(0, 200)}`);
    const d = JSON.parse(txt);
    const audio = d.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    if (!audio) throw new Error("gemini-tts: audio yo'q");
    await logGen({ user_id: uid, kind: "voice", provider: "gemini", model, status: "ok" });
    return json({ pcm_base64: audio, sample_rate: 24000 });
  } catch (e) {
    await logGen({ user_id: uid, kind: "voice", provider: "gemini", model, status: "error", error: errText(e) });
    return json({ error: errText(e) }, 502);
  } finally { t.done(); }
}

// Admin: har bir provayderni tekshirish
async function routeHealth(uid: string) {
  const { data: p } = await db.from("profiles").select("role").eq("id", uid).single();
  if (p?.role !== "admin") return json({ error: "Faqat admin" }, 403);
  const s = await settings();
  const seen = new Set<string>();
  const checks: Promise<any>[] = [];
  const keys = ["GROQ_API_KEY", "GEMINI_API_KEY", "SAMBANOVA_API_KEY", "MISTRAL_API_KEY", "OPENROUTER_API_KEY", "POLLINATIONS_API_KEY", "HF_TOKEN", "TELEGRAM_BOT_TOKEN", "CF_WORKER_KEY"];
  for (const name of ["afeks-2.5", "afeks-3.5-pro", "research"]) {
    for (const st of (s.models?.[name] ?? []) as Step[]) {
      const id = st.provider + ":" + st.model;
      if (seen.has(id) || !OPENAI_COMPAT[st.provider]) continue;
      seen.add(id);
      checks.push((async () => {
        const t0 = Date.now();
        if (!hasKey(st.provider)) return { ...st, ok: false, error: "Kalit qo'shilmagan" };
        try {
          await completeOnce(st, [{ role: "user", content: "Faqat OK deb javob bering." }], { max_tokens: 400, timeout: 30_000 });
          return { ...st, ok: true, ms: Date.now() - t0 };
        } catch (e) { return { ...st, ok: false, ms: Date.now() - t0, error: errText(e).slice(0, 200) }; }
      })());
    }
  }
  checks.push((async () => {
    const t0 = Date.now();
    const base = String(s.colab_url ?? "").trim();
    if (!base) return { provider: "colab", model: "colab-server", ok: false, error: "URL kiritilmagan" };
    try {
      const r = await fetch(base, { headers: { "bypass-tunnel-reminder": "true" }, signal: AbortSignal.timeout(10_000) });
      return { provider: "colab", model: base, ok: r.status < 500, ms: Date.now() - t0, error: r.status < 500 ? undefined : `HTTP ${r.status}` };
    } catch (e) { return { provider: "colab", model: base, ok: false, error: errText(e) }; }
  })());
  const results = await Promise.all(checks);
  for (const r of results) if (!r.ok && r.error !== "Kalit qo'shilmagan" && r.error !== "URL kiritilmagan") {
    await db.from("issues").insert({ level: "warn", source: r.provider, title: `Tekshiruv: ${r.provider} / ${r.model} ishlamayapti`, details: r.error });
  }
  return json({ results, keys: keys.map((k) => ({ name: k, set: !!env(k) })) });
}

// Telegram Login Widget tekshiruvi -> Supabase sessiyasi
async function routeTelegramAuth(req: Request) {
  const token = env("TELEGRAM_BOT_TOKEN");
  if (!token) return json({ error: "Telegram sozlanmagan" }, 500);
  const d = await req.json();
  const hash = String(d.hash ?? "");
  const check = Object.keys(d).filter((k) => k !== "hash" && d[k] !== undefined && d[k] !== null).sort().map((k) => `${k}=${d[k]}`).join("\n");
  const secret = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)));
  const key = await crypto.subtle.importKey("raw", secret, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(check)));
  const hex = [...sig].map((b) => b.toString(16).padStart(2, "0")).join("");
  if (hex !== hash) return json({ error: "Telegram imzosi noto'g'ri" }, 401);
  if (Date.now() / 1000 - Number(d.auth_date) > 86400) return json({ error: "Telegram sessiyasi eskirgan, qayta kiring" }, 401);

  const email = `tg${d.id}@telegram.afeks.uz`;
  const name = [d.first_name, d.last_name].filter(Boolean).join(" ") || d.username || "Telegram";
  const { data: existing } = await db.from("profiles").select("id").eq("telegram_id", d.id).maybeSingle();
  if (!existing) {
    const { error } = await db.auth.admin.createUser({
      email, email_confirm: true,
      user_metadata: { full_name: name, avatar_url: d.photo_url ?? null, telegram_id: String(d.id), telegram_username: d.username ?? null },
    });
    if (error && !/already/i.test(error.message)) return json({ error: error.message }, 500);
  }
  const { data: link, error: le } = await db.auth.admin.generateLink({ type: "magiclink", email });
  if (le) return json({ error: le.message }, 500);
  return json({ token_hash: link.properties.hashed_token, email });
}

// ---------------------------------------------------------------- server
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const route = new URL(req.url).pathname.split("/").filter(Boolean).pop() ?? "";
  try {
    await loadSecrets();
    if (route === "telegram-auth") return await routeTelegramAuth(req);
    if (route === "ping") return json({ ok: true, name: "AFEKS Design API" });
    const user = await getUser(req);
    if (!user) return json({ error: "Tizimga kiring" }, 401);
    switch (route) {
      case "chat": return await routeChat(req, user.id);
      case "image": return await routeImage(req, user.id);
      case "video": return await routeVideo(req, user.id);
      case "slides": return await routeSlides(req, user.id);
      case "research": return await routeResearch(req, user.id);
      case "transcribe": return await routeTranscribe(req, user.id);
      case "tts": return await routeTts(req, user.id);
      case "health": return await routeHealth(user.id);
      default: return json({ error: "Noma'lum yo'l: " + route }, 404);
    }
  } catch (e) {
    await db.from("issues").insert({ level: "error", source: "server", title: `Server xatosi: /${route}`, details: errText(e).slice(0, 2000) });
    return json({ error: "Server xatosi: " + errText(e).slice(0, 300) }, 500);
  }
});

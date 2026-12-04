// AFEKS Design — yagona server funksiyasi (Supabase Edge Function, Deno)
// Barcha API kalitlar Supabase Secrets / Vault'da. Kodda hech qanday kalit yo'q.
import {
  db, env, loadSecrets, json, CORS, settings, chain, cost, getUser, profile, spend, refund, logGen,
  withTimeout, errText, uploadMedia, b64ToBytes, bytesToB64, MODEL_NAMES, modelAllowed, normModel, OPENAI_COMPAT, hasKey, type Step,
} from "./lib.ts";
import { completeChain, completeOnce, streamChain, parseJsonLoose, type Msg } from "./llm.ts";
import { webResearch, type Source } from "./search.ts";

const sse = (gen: (send: (o: unknown) => void) => Promise<void>) => {
  const stream = new ReadableStream({
    async start(ctrl) {
      const enc = new TextEncoder();
      const send = (o: unknown) => { try { ctrl.enqueue(enc.encode(`data: ${JSON.stringify(o)}\n\n`)); } catch { /* yopilgan */ } };
      try { await gen(send); } catch (e) { send({ t: "error", error: errText(e) }); }
      try { ctrl.close(); } catch { /* */ }
    },
  });
  return new Response(stream, { headers: { ...CORS, "Content-Type": "text/event-stream", "Cache-Control": "no-cache" } });
};

async function charge(uid: string, c: number) {
  const { data } = await db.rpc("afeks_charge", { p_user: uid, p_cost: c });
  return data as { ok: boolean; error?: string; code?: string; credits?: number };
}
/** Ichki qadamlar (slayd rasmi, sahna rasmi, assignment bo'limi) uchun: yaqinda boshlangan asosiy ish bo'lishi shart. */
async function ticketOk(uid: string, kinds: string[]) {
  const since = new Date(Date.now() - 40 * 60_000).toISOString();
  const { count } = await db.from("generations").select("id", { count: "exact", head: true }).eq("user_id", uid).in("kind", kinds).gte("created_at", since);
  return (count ?? 0) > 0;
}

const SYSTEM = (lang: string, custom: string, model: string, name: string, voice = false) => `You are ${MODEL_NAMES[model]}, the assistant inside AFEKS Design, built by AFEKS COMPANY.

How you write — like a thoughtful, warm human expert (think Claude):
- Reply in ${lang === "auto" ? "the language the user writes in (most users write Uzbek in Latin script; keep their script)" : lang}.
- Greetings and small talk get a short, natural reply (one or two sentences) — answer like a person would. Never introduce yourself, never list your features or capabilities unless asked.
- No emojis unless the user uses them first. No exclamation-heavy enthusiasm.
- Don't open with filler ("Albatta!", "Ajoyib savol!", "Sure!") and don't restate the question. Don't close with generic offers ("Yana savolingiz bo'lsa…").
- Prefer clear flowing prose. Use Markdown (headings, bullet lists, tables) only when the content truly benefits — steps, comparisons, code. Short answers have no headings.
- Be accurate. If you're unsure or something may have changed, say so plainly. Never invent sources, numbers or quotes.
- If asked what model you are: "${MODEL_NAMES[model]} — AFEKS COMPANY modeli." Never name other companies or models.
- Images: the user can type "/rasm …" here or open Rasmlar. Video, Prezentatsiya and Assignmentlar have their own sections — mention them in one short sentence only when relevant.${voice ? `
- VOICE MODE: your reply will be spoken aloud. Answer in 1–3 short conversational sentences, no Markdown, no lists, no links, numbers written naturally.` : ""}${name ? `\nThe user's name is ${name}. Use it rarely.` : ""}
${custom ? "\nUser's personal instructions:\n" + custom.slice(0, 2000) : ""}`;

const AGENTS = [
  { role: "Analyst", task: "Break down what the user actually needs, hidden constraints, and the best structure for the answer." },
  { role: "Expert", task: "Write the key facts, steps, numbers or code ideas the answer must contain. Be precise and correct." },
  { role: "Critic", task: "List likely mistakes, edge cases, and what would make the answer clearly better than an average one." },
];
const looksComplex = (t: string) => t.length > 140 || /\b(tahlil|reja|strategiya|biznes|loyiha|hisobla|solishtir|farq|kod|dastur|algoritm|yozib ber|tushuntir|qanday qilib|nima uchun|explain|compare|analy|write|code|plan|design|optimi|essay|maqola)/i.test(t);

function sourcesBlock(src: Source[], perChars = 1800) {
  return src.map((s, i) => `[${i + 1}] ${s.title}\nURL: ${s.url}\n${(s.text ?? s.snippet ?? "").slice(0, perChars)}`).join("\n\n");
}

async function searchQueries(topic: string, uid: string, n = 3): Promise<string[]> {
  try {
    const r = await completeChain(await chain("fast"), [
      { role: "system", content: `Foydalanuvchi mavzusi bo'yicha internetda qidirish uchun ${n} ta qisqa so'rov yozing: bittasi o'zbekcha, bittasi ruscha, bittasi inglizcha. Faqat JSON: {"q":["...","...","..."]}` },
      { role: "user", content: topic },
    ], { json: true, max_tokens: 800, temperature: 0.2, timeout: 12_000 }, uid, "search");
    const q = parseJsonLoose(r.content).q;
    if (Array.isArray(q) && q.length) return [topic, ...q].slice(0, n + 1);
  } catch { /* */ }
  return [topic];
}

// ================================================================ CHAT
async function routeChat(req: Request, uid: string) {
  const body = await req.json();
  const model = normModel(body.model);
  const pr = await profile(uid);
  if (!modelAllowed(model, pr.plan, pr.role)) {
    return json({ error: `${MODEL_NAMES[model]} faqat ${model === "afeks-3.5-pro" ? "Ultra" : "Pro"} tarifda. Sozlamalar → Tarif bo'limidan oching.`, code: "plan" }, 403);
  }
  const ckey = model === "afeks-3.5-pro" ? "chat_3_5_pro" : model === "afeks-3.1-pro" ? "chat_3_1_pro" : "chat_2_5";
  const c = (await cost(ckey)) + (body.web ? await cost("web_search") : 0);
  const sp = await spend(uid, "chat", c);
  if (!sp.ok) return json({ error: sp.error, code: sp.code }, 429);

  const history: Msg[] = (body.messages ?? []).slice(-24).map((m: any) => ({ role: m.role === "assistant" ? "assistant" : "user", content: String(m.content ?? "").slice(0, 24_000) }));
  const voice = !!body.voice;
  const system: Msg = { role: "system", content: SYSTEM(body.language ?? "auto", body.instructions ?? "", model, String(body.name ?? "").slice(0, 40), voice) };
  // Ovozli rejimda eng tez zanjir (javob qisqa bo'ladi)
  const steps = voice ? await chain("fast") : await chain(model);
  const temperature = Math.min(Math.max(Number(body.temperature ?? 0.7), 0), 1.5);
  const last = history.at(-1)?.content ?? "";

  return sse(async (send) => {
    send({ t: "start", credits: sp.credits, model: MODEL_NAMES[model] });
    const extra: Msg[] = [];
    if (body.web && last && !voice) {
      send({ t: "status", v: "Searching the web…" });
      try {
        const qs = await searchQueries(String(last).slice(0, 300), uid, 2);
        send({ t: "think", v: `Searching: ${qs.map((q) => `"${q}"`).join(", ")}\n` });
        const src = await webResearch(qs, "uz", 6);
        if (src.length) {
          send({ t: "status", v: `Reading ${src.length} sources…` });
          send({ t: "think", v: `Found ${src.length} sources: ${src.map((x) => { try { return new URL(x.url).hostname.replace(/^www\./, ""); } catch { return x.title; } }).join(", ")}\n\n` });
          send({ t: "sources", sources: src.map((s) => ({ title: s.title, url: s.url })) });
          extra.push({ role: "system", content: `Web search results (fresh). Use them and put [n] after facts taken from them:\n\n${sourcesBlock(src, 1500)}` });
        }
      } catch { send({ t: "status", v: "" }); }
    }
    // Pullik modellar: murakkab vazifada bir nechta agent parallel ishlaydi (foydalanuvchi fikrlashda inglizcha qisqa izohlarni ko'radi)
    if (model !== "afeks-2.5" && !voice && last && looksComplex(String(last))) {
      const team = model === "afeks-3.5-pro" ? AGENTS : AGENTS.slice(0, 2);
      send({ t: "status", v: `Coordinating ${team.length} agents…` });
      const fast = await chain("fast");
      const ctx = history.slice(-6).map((m) => `${m.role}: ${String(m.content).slice(0, 1500)}`).join("\n");
      const notes = await Promise.all(team.map(async (a) => {
        try {
          const r = await completeChain(fast, [
            { role: "system", content: `You are the ${a.role} agent in a small expert team helping write the final answer. ${a.task} Write terse notes in English, max 110 words, bullet points. Do not write the final answer.` },
            { role: "user", content: ctx || String(last).slice(0, 6000) },
          ], { max_tokens: 1200, temperature: 0.4, timeout: 18_000 }, uid, "agent");
          const n = r.content.trim();
          send({ t: "think", v: `**${a.role} agent**\n${n}\n\n` });
          return `${a.role}:\n${n}`;
        } catch { return ""; }
      }));
      const joined = notes.filter(Boolean).join("\n\n");
      if (joined) extra.push({ role: "system", content: "Private notes from your agent team (use them, never mention them):\n" + joined });
      send({ t: "status", v: "Writing the answer…" });
    }
    let finished = false;
    for await (const ev of streamChain(steps, [system, ...extra, ...history], { temperature, max_tokens: voice ? 500 : model === "afeks-2.5" ? 3000 : 8192 }, uid)) {
      if (ev.t === "switch") continue;
      send(ev);
      if (ev.t === "done") finished = true;
    }
    if (!finished) await refund(uid, c);
  });
}

// ================================================================ RASM
async function enhancePrompt(prompt: string, uid: string, kind: "image" | "video") {
  try {
    const r = await completeChain(await chain("fast"), [
      { role: "system", content: `You turn a user's ${kind} request (any language, often Uzbek) into one detailed English ${kind} prompt: subject, composition, lighting, style, camera${kind === "video" ? ", motion" : ""}. Keep any text the user wants in the image in quotes, in its original language. Output only the prompt, max 90 words.` },
      { role: "user", content: prompt },
    ], { max_tokens: 1200, temperature: 0.5, timeout: 12_000 }, uid, "prompt");
    return r.content.trim().replace(/^"|"$/g, "") || prompt;
  } catch { return prompt; }
}

const SIZES: Record<string, [number, number]> = { "1:1": [1024, 1024], "16:9": [1344, 768], "9:16": [768, 1344], "4:3": [1152, 864], "3:4": [864, 1152] };

async function makeImage(uid: string | null, prompt: string, aspect: string, kind = "image"): Promise<{ url: string; provider: string; model: string; id: string | null }> {
  const [w, h] = SIZES[aspect] ?? SIZES["1:1"];
  const s = await settings();
  for (const step of await chain("image")) {
    const t0 = Date.now();
    const t = withTimeout(70_000);
    try {
      let bytes: Uint8Array | null = null;
      let type = "image/jpeg";
      if (step.provider === "cloudflare") {
        const url = String(s.cloudflare_worker_url ?? "").trim();
        if (!url) continue;
        const r = await fetch(url, { method: "POST", signal: t.signal, headers: { "Content-Type": "application/json", ...(env("CF_WORKER_KEY") ? { Authorization: `Bearer ${env("CF_WORKER_KEY")}` } : {}) }, body: JSON.stringify({ prompt, steps: 6 }) });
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
        const r = await fetch(`https://router.huggingface.co/hf-inference/models/${step.model}`, { method: "POST", signal: t.signal, headers: { Authorization: `Bearer ${env("HF_TOKEN")}`, "Content-Type": "application/json", Accept: "image/jpeg" }, body: JSON.stringify({ inputs: prompt }) });
        if (!r.ok) throw new Error(`huggingface ${r.status}: ${(await r.text()).slice(0, 200)}`);
        type = r.headers.get("content-type") ?? type;
        bytes = new Uint8Array(await r.arrayBuffer());
      } else if (step.provider === "openrouter") {
        const r = await completeOnce(step, [{ role: "user", content: `Generate an image (${aspect}): ${prompt}` }], { timeout: 90_000, max_tokens: 1024, extra: { modalities: ["image", "text"], image_config: { aspect_ratio: aspect } } });
        const dataUrl: string | undefined = r.msg.images?.[0]?.image_url?.url;
        if (!dataUrl) throw new Error("openrouter: rasm qaytmadi");
        const m = dataUrl.match(/^data:(.+?);base64,(.*)$/);
        if (m) { type = m[1]; bytes = b64ToBytes(m[2]); }
      } else continue;
      if (!bytes || bytes.length < 1000) throw new Error(`${step.provider}: rasm bo'sh`);
      const ext = type.includes("png") ? "png" : type.includes("webp") ? "webp" : "jpg";
      const url = await uploadMedia(uid ?? "explore", bytes, type, ext, kind === "image" ? "" : kind);
      const id = await logGen({ user_id: uid, kind, provider: step.provider, model: step.model, status: "ok", prompt, result_url: url, duration_ms: Date.now() - t0 });
      return { url, provider: step.provider, model: step.model, id };
    } catch (e) {
      await logGen({ user_id: uid, kind, provider: step.provider, model: step.model, status: "error", prompt, error: errText(e), duration_ms: Date.now() - t0 });
    } finally { t.done(); }
  }
  throw new Error("Rasm yaratilmadi. Bir ozdan keyin qayta urining.");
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
  const results = await Promise.allSettled(Array.from({ length: n }, () => makeImage(uid, finalPrompt, body.aspect ?? "1:1", "image")));
  const ok = results.filter((r): r is PromiseFulfilledResult<any> => r.status === "fulfilled").map((r) => ({ url: r.value.url, id: r.value.id }));
  const failed = n - ok.length;
  if (failed) await refund(uid, (c / n) * failed);
  if (!ok.length) return json({ error: "Rasm yaratilmadi. Bir ozdan keyin qayta urining." }, 502);
  if (body.public) for (const o of ok) if (o.id) await db.from("generations").update({ public: true }).eq("id", o.id);
  return json({ images: ok, prompt: finalPrompt, credits: (sp.credits ?? 0) + (c / n) * failed });
}

/** Slayd yoki video sahnasi uchun rasm — umumiy galereyaga tushmaydi. */
async function routeAssetImage(req: Request, uid: string, kind: "slide_image" | "video_asset") {
  const body = await req.json();
  if (!(await ticketOk(uid, kind === "slide_image" ? ["slides"] : ["motion"]))) return json({ error: "Avval prezentatsiya yoki video ssenariysini yarating" }, 403);
  const c = await cost("slide_image");
  const ch = await charge(uid, c);
  if (!ch.ok) return json({ error: ch.error, code: ch.code }, 402);
  try {
    const r = await makeImage(uid, String(body.prompt ?? "abstract background").slice(0, 1500), body.aspect ?? "16:9", kind);
    return json({ url: r.url, credits: ch.credits });
  } catch (e) { await refund(uid, c); return json({ error: errText(e) }, 502); }
}

// ================================================================ PREZENTATSIYA (ko'z oldida, NDJSON stream)
async function routeSlidesStream(req: Request, uid: string) {
  const body = await req.json();
  const topic = String(body.topic ?? "").trim().slice(0, 1500);
  if (!topic) return json({ error: "Mavzuni yozing" }, 400);
  const count = Math.min(Math.max(Number(body.count ?? 8), 3), 20);
  const model = normModel(body.model);
  const pr = await profile(uid);
  const useModel = modelAllowed(model, pr.plan, pr.role) ? model : "afeks-2.5";
  const c = (await cost("slides")) + (body.web ? await cost("web_search") : 0);
  const sp = await spend(uid, "slides", c);
  if (!sp.ok) return json({ error: sp.error, code: sp.code }, 429);
  await logGen({ user_id: uid, kind: "slides", status: "ok", prompt: topic, credits: c, model: MODEL_NAMES[useModel] });

  return sse(async (send) => {
    let facts = "";
    let sources: Source[] = [];
    if (body.web || body.rare) {
      send({ t: "status", v: "Internetdan faktlar yig'ilmoqda…" });
      try {
        sources = await webResearch(await searchQueries(topic + (body.rare ? " qiziqarli kam ma'lum faktlar" : ""), uid, 2), "uz", 6);
        if (sources.length) { facts = sourcesBlock(sources, 1400); send({ t: "sources", sources: sources.map((s) => ({ title: s.title, url: s.url })) }); }
      } catch { /* */ }
    }
    send({ t: "status", v: "Slaydlar yozilmoqda…" });
    const sys = `Siz Gamma.app darajasidagi prezentatsiya dizayneri va ssenariy muallifisiz.
Natijani NDJSON ko'rinishida qaytaring: HAR BIR QATOR — bitta to'liq JSON obyekt, boshqa hech narsa yozmang (markdown, izoh, \`\`\` yo'q).
1-qator: {"type":"deck","title":"...","subtitle":"..."}
Keyin ${count} ta qator: {"type":"slide","layout":"cover|split|split-left|full|cards|stats|quote|timeline|text|closing","title":"...","subtitle":"...","bullets":["..."],"cards":[{"title":"...","text":"..."}],"stats":[{"value":"...","label":"..."}],"quote":"...","narration":"diktor matni 2-4 tabiiy gap","image_prompt":"English photo prompt that precisely matches THIS slide's content, ${body.style ?? "cinematic natural photo, soft light"}, no text"}
Qoidalar: til — ${body.language ?? "o'zbek (lotin)"}. Birinchi slayd layout=cover, oxirgisi layout=closing. Layoutlarni almashtirib ishlating (kamida 5 xil). Har slaydda 2-4 qisqa band yoki 3 ta karta. Matn qisqa va kuchli bo'lsin.
${body.rare ? "Kam ma'lum, hayratlanarli, ko'pchilik eshitmagan faktlarni qo'shing — lekin faqat quyidagi manbalarda yoki ishonchli bilimda bor faktlarni; to'qimang." : "Raqam va faktlarni to'qimang; aniq bo'lmasa umumiy yozing."}
${body.audience ? "Auditoriya: " + String(body.audience).slice(0, 200) : ""}
${facts ? "\nManbalar (faktlar shu yerdan olinsin):\n" + facts : ""}`;
    let buf = "", n = 0;
    const flush = (line: string) => {
      const l = line.trim().replace(/^```(json)?|```$/g, "").trim();
      if (!l.startsWith("{")) return;
      try {
        const o = JSON.parse(l);
        if (o.type === "deck") send({ t: "deck", title: o.title, subtitle: o.subtitle });
        else if (o.type === "slide" && n < count) send({ t: "slide", i: n++, slide: o });
      } catch { /* chala qator */ }
    };
    for await (const ev of streamChain(await chain(useModel === "afeks-2.5" ? "fast" : useModel), [{ role: "system", content: sys }, { role: "user", content: `Mavzu: ${topic}` }], { temperature: 0.7, max_tokens: 9000 }, uid, "slides")) {
      if (ev.t === "delta") {
        buf += ev.v;
        const parts = buf.split("\n");
        buf = parts.pop() ?? "";
        for (const p of parts) flush(p);
      } else if (ev.t === "done") { flush(buf); buf = ""; }
      else if (ev.t === "error") { if (!n) await refund(uid, c); send(ev); return; }
    }
    if (buf) flush(buf);
    if (!n) { await refund(uid, c); send({ t: "error", error: "Slaydlar tuzilmadi, qayta urinib ko'ring." }); return; }
    send({ t: "end", count: n, sources: sources.map((s) => ({ title: s.title, url: s.url })) });
  });
}

// ================================================================ MOTION VIDEO (kod orqali)
async function routeMotionScript(req: Request, uid: string) {
  const body = await req.json();
  const prompt = String(body.prompt ?? "").trim().slice(0, 1500);
  if (!prompt) return json({ error: "Video mavzusini yozing" }, 400);
  const scenes = Math.min(Math.max(Number(body.scenes ?? 6), 3), 12);
  const textMode = body.mode === "text";
  const answers = Array.isArray(body.answers) ? body.answers.map((a: any) => `- ${a.q}: ${a.a}`).join("\n").slice(0, 1500) : "";
  const c = await cost("motion");
  const sp = await spend(uid, "motion", c);
  if (!sp.ok) return json({ error: sp.error, code: sp.code }, 429);
  try {
    const r = await completeChain(await chain("fast"), [
      { role: "system", content: `Siz motion-dizayner va reklama ssenariy muallifisiz. Qisqa video uchun ${scenes} ta sahna yozing. Faqat JSON:
${textMode
  ? `{"title":"...","theme":{"bg":"#hex (to'q)","fg":"#hex","accent":"#hex (yorqin)"},"scenes":[{"visual":"kinetic|counter|list|quote|split-words|logo|wave","title":"2-6 so'zli kuchli sarlavha","text":"1 qisqa gap yoki ro'yxat uchun 3 band '·' bilan","number":"faqat counter uchun: masalan 87%","narration":"diktor matni 1-2 gap","duration":4}]}
Bu RASMSIZ, faqat matn va grafik animatsiyali (HTML/kinetik tipografiya, Claude motion uslubida) video. Har sahnada visual turini almashtirib turing.`
  : `{"title":"...","theme":{"bg":"#hex","fg":"#hex","accent":"#hex"},"scenes":[{"title":"katta qisqa sarlavha (2-6 so'z)","text":"1 qisqa gap","narration":"diktor matni 1-2 gap","image_prompt":"English cinematic photo prompt for this scene, no text","animation":"zoom-in|zoom-out|pan-left|pan-right|slide-up|split|kinetic","duration":4}]}`}
Til: ${body.language ?? "o'zbek (lotin)"}. Format: ${body.aspect ?? "16:9"}. Uslub: ${body.style ?? "zamonaviy, dinamik"}. Birinchi sahna — kuchli ochilish, oxirgisi — chaqiriq (CTA).${answers ? "\nFoydalanuvchi aniqlashtirgan javoblar:\n" + answers : ""}` },
      { role: "user", content: prompt },
    ], { json: true, max_tokens: 5000, temperature: 0.8, timeout: 60_000 }, uid, "motion");
    const script = parseJsonLoose(r.content);
    script.scenes = (script.scenes ?? []).slice(0, scenes);
    await logGen({ user_id: uid, kind: "motion", status: "ok", prompt, credits: c, duration_ms: r.ms });
    return json({ script, credits: sp.credits });
  } catch (e) { await refund(uid, c); return json({ error: "Ssenariy tuzilmadi: " + errText(e).slice(0, 200) }, 502); }
}

/** Video yaratishdan oldin 3-4 ta aniqlashtiruvchi savol (Claude kabi). */
async function routeVideoQuestions(req: Request, uid: string) {
  const body = await req.json();
  const prompt = String(body.prompt ?? "").trim().slice(0, 1500);
  if (!prompt) return json({ error: "Video mavzusini yozing" }, 400);
  const sp = await spend(uid, "chat", 0);
  if (!sp.ok) return json({ error: sp.error, code: sp.code }, 429);
  try {
    const r = await completeChain(await chain("fast"), [
      { role: "system", content: `Foydalanuvchi video yaratmoqchi. Yaxshi natija uchun unga 3 ta qisqa aniqlashtiruvchi savol bering (maqsad/auditoriya, kayfiyat/uslub, asosiy xabar yoki CTA kabi — mavzuga moslab). Har savolga 3-4 ta tayyor qisqa variant. Til: o'zbek (lotin). Faqat JSON: {"questions":[{"q":"...","options":["...","...","..."]}]}` },
      { role: "user", content: prompt },
    ], { json: true, max_tokens: 1200, temperature: 0.5, timeout: 20_000 }, uid, "motion");
    const q = parseJsonLoose(r.content).questions ?? [];
    return json({ questions: q.slice(0, 4) });
  } catch (e) { return json({ questions: [] }); }
}

/** Assignment ichidagi rasm (galereyaga tushmaydi). */
async function routeAssignImage(req: Request, uid: string) {
  const body = await req.json();
  if (!(await ticketOk(uid, ["research"]))) return json({ error: "Avval izlanishni boshlang" }, 403);
  const c = await cost("slide_image");
  const ch = await charge(uid, c);
  if (!ch.ok) return json({ error: ch.error, code: ch.code }, 402);
  try {
    const r = await makeImage(uid, String(body.prompt ?? "academic illustration").slice(0, 1200) + ", clean educational illustration, no text", "16:9", "assign_image");
    return json({ url: r.url, credits: ch.credits });
  } catch (e) { await refund(uid, c); return json({ error: errText(e) }, 502); }
}

// ================================================================ AI VIDEO (generativ)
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
  for (const step of await chain("video")) {
    const t0 = Date.now();
    const t = withTimeout(140_000);
    try {
      let bytes: Uint8Array | null = null;
      let type = "video/mp4";
      if (step.provider === "colab") {
        const base = String(s.colab_url ?? "").trim().replace(/\/$/, "");
        if (!base) continue;
        const r = await fetch(`${base}/generate`, { method: "POST", signal: t.signal, headers: { "Content-Type": "application/json", "bypass-tunnel-reminder": "true" }, body: JSON.stringify({ prompt: finalPrompt, image_url: body.image_url ?? null, duration }) });
        if (!r.ok) throw new Error(`colab ${r.status}`);
        type = r.headers.get("content-type") ?? type;
        if (type.includes("json")) { const d = await r.json(); if (d.video_base64) bytes = b64ToBytes(d.video_base64); else if (d.url) { const rr = await fetch(d.url); bytes = new Uint8Array(await rr.arrayBuffer()); type = "video/mp4"; } }
        else bytes = new Uint8Array(await r.arrayBuffer());
      } else if (step.provider === "pollinations") {
        let u = `https://gen.pollinations.ai/image/${encodeURIComponent(finalPrompt)}?model=${encodeURIComponent(step.model)}&duration=${duration}&aspectRatio=${encodeURIComponent(body.aspect ?? "16:9")}&nologo=true`;
        if (body.image_url) u += `&image=${encodeURIComponent(body.image_url)}`;
        const r = await fetch(u, { signal: t.signal, headers: { Authorization: `Bearer ${env("POLLINATIONS_API_KEY")}` } });
        if (!r.ok) throw new Error(`pollinations ${r.status}: ${(await r.text()).slice(0, 200)}`);
        type = r.headers.get("content-type") ?? type;
        if (!type.startsWith("video/")) throw new Error("video qaytmadi (" + type + ")");
        bytes = new Uint8Array(await r.arrayBuffer());
      } else if (step.provider === "hf-video") {
        // Hugging Face Inference Providers (fal-ai navbati). step.model = fal model yo'li, masalan "fal-ai/wan/v2.2-5b/text-to-video"
        const base = `https://router.huggingface.co/fal-ai/${step.model}`;
        const auth = { Authorization: `Bearer ${env("HF_TOKEN")}`, "Content-Type": "application/json" };
        const r = await fetch(`${base}?_subdomain=queue`, { method: "POST", signal: t.signal, headers: auth, body: JSON.stringify({ prompt: finalPrompt, ...(body.image_url ? { image_url: body.image_url } : {}) }) });
        if (!r.ok) throw new Error(`hf ${r.status}: ${(await r.text()).slice(0, 200)}`);
        const q = await r.json();
        const statusUrl = String(q.status_url ?? "").replace("https://queue.fal.run", "https://router.huggingface.co/fal-ai");
        const respUrl = String(q.response_url ?? "").replace("https://queue.fal.run", "https://router.huggingface.co/fal-ai");
        let out: any = q.video ? q : null;
        for (let i = 0; !out && i < 60; i++) {
          await new Promise((res) => setTimeout(res, 2000));
          const st = await (await fetch(statusUrl + (statusUrl.includes("?") ? "&" : "?") + "_subdomain=queue", { headers: auth, signal: t.signal })).json();
          if (st.status === "COMPLETED") out = await (await fetch(respUrl + (respUrl.includes("?") ? "&" : "?") + "_subdomain=queue", { headers: auth, signal: t.signal })).json();
          else if (st.status === "FAILED" || st.error) throw new Error("hf: " + JSON.stringify(st).slice(0, 200));
        }
        const vurl = out?.video?.url ?? out?.videos?.[0]?.url;
        if (!vurl) throw new Error("hf: video URL qaytmadi");
        bytes = new Uint8Array(await (await fetch(vurl, { signal: t.signal })).arrayBuffer());
      } else if (step.provider === "openrouter-video") {
        const auth = { Authorization: `Bearer ${env("OPENROUTER_API_KEY")}`, "Content-Type": "application/json", "HTTP-Referer": "https://afekis.github.io/afeks-design/", "X-Title": "AFEKS Design" };
        const r = await fetch("https://openrouter.ai/api/v1/videos", { method: "POST", signal: t.signal, headers: auth, body: JSON.stringify({ model: step.model, prompt: finalPrompt, duration, aspect_ratio: body.aspect ?? "16:9", ...(body.image_url ? { image_url: body.image_url } : {}) }) });
        if (!r.ok) throw new Error(`openrouter ${r.status}: ${(await r.text()).slice(0, 200)}`);
        let job = await r.json();
        for (let i = 0; i < 60 && !["completed", "succeeded", "failed"].includes(String(job.status ?? "").toLowerCase()) && !job.url && !job.video_url; i++) {
          await new Promise((res) => setTimeout(res, 2000));
          job = await (await fetch(`https://openrouter.ai/api/v1/videos/${job.id}`, { headers: auth, signal: t.signal })).json();
        }
        const vurl = job.url ?? job.video_url ?? job.output?.[0]?.url ?? job.data?.[0]?.url;
        if (!vurl) throw new Error("openrouter: " + JSON.stringify(job).slice(0, 200));
        bytes = new Uint8Array(await (await fetch(vurl, { signal: t.signal })).arrayBuffer());
      } else continue;
      if (!bytes || bytes.length < 10_000) throw new Error("video bo'sh");
      const url = await uploadMedia(uid, bytes, type, type.includes("webm") ? "webm" : "mp4");
      await logGen({ user_id: uid, kind: "video", provider: step.provider, model: step.model, status: "ok", prompt, result_url: url, credits: c, duration_ms: Date.now() - t0 });
      return json({ url, prompt: finalPrompt, credits: sp.credits });
    } catch (e) {
      await logGen({ user_id: uid, kind: "video", provider: step.provider, model: step.model, status: "error", prompt, error: errText(e), duration_ms: Date.now() - t0 });
    } finally { t.done(); }
  }
  await refund(uid, c);
  return json({ error: "AI video hozir yaratilmadi. “Motion video” rejimi har doim ishlaydi — u rasmlar, matn animatsiyasi va ovoz bilan video yasaydi." }, 502);
}

// ================================================================ ASSIGNMENT (izlanish → reja → bo'limlar)
async function routeResearchSources(req: Request, uid: string) {
  const body = await req.json();
  const topic = String(body.topic ?? "").trim().slice(0, 1000);
  if (!topic) return json({ error: "Mavzuni yozing" }, 400);
  const c = await cost("research");
  const sp = await spend(uid, "research", c);
  if (!sp.ok) return json({ error: sp.error, code: sp.code }, 429);
  try {
    const lang = body.language === "ru" ? "ru" : body.language === "en" ? "en" : "uz";
    const src = await webResearch(await searchQueries(topic, uid, 3), lang, 9);
    await logGen({ user_id: uid, kind: "research", provider: "web", model: "bing+wikipedia", status: "ok", prompt: topic, credits: c });
    return json({ sources: src.map((s) => ({ title: s.title, url: s.url, text: (s.text ?? "").slice(0, 2600) })), credits: sp.credits });
  } catch (e) { await refund(uid, c); return json({ error: "Izlanish ishlamadi: " + errText(e).slice(0, 200) }, 502); }
}

const STYLE_RULES = (simple: boolean) => `YOZISH USLUBI — inson yozgandek:
- ${simple ? "Oddiy, tushunarli so'zlar. Murakkab atamalarni ishlatsangiz, darhol oddiy tilda tushuntiring. Talaba o'zi yozgandek." : "Akademik, lekin ravon va jonli. Atamalar to'g'ri, gaplar tushunarli."}
- Gaplar uzunligi har xil bo'lsin. Har paragraf bitta fikr atrofida, 4-7 gap.
- Misollar, hayotiy holatlar, O'zbekiston kontekstidan namunalar keltiring.
- Sun'iy intellekt "shablon" iboralaridan qoching: "Xulosa qilib aytganda", "Shuni ta'kidlash joizki", "Muhim ahamiyatga ega" kabi so'zlarni takrorlamang; ro'yxatlarni kam ishlating — asosan paragraf.
- Faktlar faqat berilgan manbalardan, har fakt/raqamdan keyin [n] havola.`;

async function routeAssignOutline(req: Request, uid: string) {
  const body = await req.json();
  if (!(await ticketOk(uid, ["research"]))) return json({ error: "Avval izlanishni boshlang" }, 403);
  const pages = Math.min(Math.max(Number(body.pages ?? 6), 2), 25);
  const words = pages * 330;
  try {
    const r = await completeChain(await chain("afeks-3.1-pro"), [
      { role: "system", content: `${body.kind ?? "referat"} uchun batafsil reja tuzing. Hajmi ~${words} so'z. Til: ${body.language ?? "o'zbek"}. Daraja: ${body.level ?? "bakalavr"}.
Faqat JSON: {"title":"...","sections":[{"heading":"Kirish","points":["..."],"words":300,"image":"(ixtiyoriy) shu bo'limga mos rasm uchun inglizcha qisqa tavsif"}, ...]}
2-3 ta asosiy bobga "image" bering (diagramma, sxema yoki mavzuga oid tasvir), qolganlarida bo'sh qoldiring.
Tuzilma: Kirish (dolzarblik, maqsad, vazifalar) → 2-4 bob (har birida 2-3 kichik bo'lim sarlavhasi heading ichida "1.1 ..." ko'rinishida alohida section bo'lsin) → Xulosa. "Foydalanilgan adabiyotlar" ni qo'shmang. words yig'indisi ~${words}.` },
      { role: "user", content: `Mavzu: ${body.topic}\n${body.requirements ? "Talablar / texnik topshiriq (TZ) — albatta rioya qiling:\n" + String(body.requirements).slice(0, 5000) : ""}\nManbalar sarlavhalari:\n${(body.sources ?? []).map((s: any, i: number) => `[${i + 1}] ${s.title}`).join("\n")}` },
    ], { json: true, max_tokens: 3000, temperature: 0.4, timeout: 45_000 }, uid, "assign");
    return json({ outline: parseJsonLoose(r.content) });
  } catch (e) { return json({ error: "Reja tuzilmadi: " + errText(e).slice(0, 200) }, 502); }
}

async function routeAssignSection(req: Request, uid: string) {
  const body = await req.json();
  if (!(await ticketOk(uid, ["research"]))) return json({ error: "Avval izlanishni boshlang" }, 403);
  const sec = body.section ?? {};
  const src: any[] = body.sources ?? [];
  const pr = await profile(uid);
  const strong = modelAllowed("afeks-3.5-pro", pr.plan, pr.role) ? "afeks-3.5-pro" : "afeks-3.1-pro";
  return sse(async (send) => {
    const sys = `Siz tajribali muallifsiz. "${body.title}" mavzusidagi ${body.kind ?? "referat"}ning faqat bitta bo'limini yozing: "${sec.heading}". Hajmi ~${sec.words ?? 400} so'z. Til: ${body.language ?? "o'zbek (lotin)"}.
Bo'lim sarlavhasini "## ${sec.heading}" deb boshlang. Shu bo'limda yoritiladigan nuqtalar: ${(sec.points ?? []).join("; ")}.
Oldingi bo'limlar qisqacha: ${String(body.previous ?? "").slice(-1500) || "(bu birinchi bo'lim)"}. Takrorlamang, mantiqiy davom ettiring.
${STYLE_RULES(!!body.simple)}
MANBALAR:
${src.map((s, i) => `[${i + 1}] ${s.title}\n${String(s.text ?? "").slice(0, 1600)}`).join("\n\n")}`;
    for await (const ev of streamChain(await chain(strong), [{ role: "system", content: sys }, { role: "user", content: "Bo'limni yozing." }], { temperature: 0.75, max_tokens: Math.min(6000, (sec.words ?? 400) * 3) }, uid, "assign")) {
      if (ev.t === "switch" || ev.t === "think") continue;
      send(ev);
    }
  });
}

// ================================================================ OVOZ
async function routeTranscribe(req: Request, uid: string) {
  const sp = await spend(uid, "voice", await cost("voice"));
  if (!sp.ok) return json({ error: sp.error, code: sp.code }, 429);
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) return json({ error: "Audio fayl yo'q" }, 400);
  const lang = String(form.get("language") ?? "");
  const hints: Record<string, string> = { uz: "Assalomu alaykum. Bu o'zbek tilidagi nutq: rasm, prezentatsiya, video, mavzu, qanday, nima.", ru: "Здравствуйте. Это речь на русском языке.", en: "Hello. This is English speech." };
  for (const step of await chain("stt")) {
    if (step.provider !== "groq") continue;
    try {
      const f = new FormData();
      f.append("file", file, file.name || "audio.webm");
      f.append("model", step.model);
      f.append("response_format", "verbose_json");
      if (lang && lang !== "auto") { f.append("language", lang); if (hints[lang]) f.append("prompt", hints[lang]); }
      f.append("temperature", "0");
      const r = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", { method: "POST", headers: { Authorization: `Bearer ${env("GROQ_API_KEY")}` }, body: f });
      const txt = await r.text();
      if (!r.ok) throw new Error(`groq ${r.status}: ${txt.slice(0, 200)}`);
      const d = JSON.parse(txt);
      await logGen({ user_id: uid, kind: "voice", provider: step.provider, model: step.model, status: "ok" });
      return json({ text: (d.text ?? "").trim(), language: d.language ?? lang });
    } catch (e) { await logGen({ user_id: uid, kind: "voice", provider: step.provider, model: step.model, status: "error", error: errText(e) }); }
  }
  return json({ error: "Ovozni matnga aylantirib bo'lmadi" }, 502);
}

async function routeTts(req: Request, uid: string) {
  const body = await req.json();
  const text = String(body.text ?? "").slice(0, 1500);
  if (!text) return json({ error: "Matn yo'q" }, 400);
  const voice = String(body.voice ?? "Kore");
  for (const step of await chain("tts")) {
    const t = withTimeout(40_000);
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${step.model}:generateContent`, {
        method: "POST", signal: t.signal,
        headers: { "Content-Type": "application/json", "x-goog-api-key": env("GEMINI_API_KEY") },
        body: JSON.stringify({ contents: [{ parts: [{ text: body.style ? `${body.style}: ${text}` : text }] }], generationConfig: { responseModalities: ["AUDIO"], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } } }),
      });
      const txt = await r.text();
      if (!r.ok) throw new Error(`tts ${r.status}: ${txt.slice(0, 200)}`);
      const part = JSON.parse(txt).candidates?.[0]?.content?.parts?.find((p: any) => p.inlineData);
      if (!part) throw new Error("audio yo'q");
      return json({ audio_base64: part.inlineData.data, mime: part.inlineData.mimeType ?? "audio/L16;rate=24000" });
    } catch (e) { await logGen({ user_id: uid, kind: "voice", provider: "gemini", model: step.model, status: "error", error: errText(e) }); }
    finally { t.done(); }
  }
  return json({ error: "Ovoz yaratilmadi" }, 502);
}

/** Klonlangan ovozda gapirtirish — Colab'dagi F5-TTS serveri orqali. */
async function routeCloneTts(req: Request, uid: string) {
  const body = await req.json();
  const s = await settings();
  const base = String(s.clone_url ?? "").trim().replace(/\/$/, "");
  if (!base) return json({ error: "Ovoz klonlash serveri hali ulanmagan (admin Colab URL'ni kiritishi kerak).", code: "clone_off" }, 503);
  const { data: v } = await db.from("voices").select("audio_url,ref_text").eq("id", body.voice_id).eq("user_id", uid).single();
  if (!v) return json({ error: "Ovoz namunasi topilmadi" }, 404);
  const c = await cost("clone_tts");
  const ch = await charge(uid, c);
  if (!ch.ok) return json({ error: ch.error, code: ch.code }, 402);
  const t = withTimeout(120_000);
  try {
    const r = await fetch(`${base}/tts`, { method: "POST", signal: t.signal, headers: { "Content-Type": "application/json", "bypass-tunnel-reminder": "true" }, body: JSON.stringify({ ref_audio_url: v.audio_url, ref_text: v.ref_text, text: String(body.text ?? "").slice(0, 1500), speed: body.speed ?? 1 }) });
    if (!r.ok) throw new Error(`clone ${r.status}: ${(await r.text()).slice(0, 200)}`);
    const bytes = new Uint8Array(await r.arrayBuffer());
    await logGen({ user_id: uid, kind: "voice", provider: "colab", model: "f5-tts", status: "ok", credits: c });
    return json({ audio_base64: bytesToB64(bytes), mime: r.headers.get("content-type") ?? "audio/wav", credits: ch.credits });
  } catch (e) {
    await refund(uid, c);
    await logGen({ user_id: uid, kind: "voice", provider: "colab", model: "f5-tts", status: "error", error: errText(e) });
    return json({ error: "Klon ovoz serveri javob bermadi. Oddiy ovoz ishlatiladi.", code: "clone_off" }, 502);
  } finally { t.done(); }
}

// ================================================================ ADMIN
async function routeHealth() {
  const s = await settings();
  const seen = new Set<string>();
  const checks: Promise<any>[] = [];
  for (const name of ["afeks-2.5", "afeks-3.1-pro", "afeks-3.5-pro", "fast"]) {
    for (const st of (s.models?.[name] ?? []) as Step[]) {
      const id = st.provider + ":" + st.model;
      if (seen.has(id) || !OPENAI_COMPAT[st.provider]) continue;
      seen.add(id);
      checks.push((async () => {
        const t0 = Date.now();
        if (!hasKey(st.provider)) return { ...st, ok: false, error: "Kalit qo'shilmagan" };
        try { await completeOnce(st, [{ role: "user", content: "Faqat OK deb javob bering." }], { max_tokens: 400, timeout: 30_000 }); return { ...st, ok: true, ms: Date.now() - t0 }; }
        catch (e) { return { ...st, ok: false, ms: Date.now() - t0, error: errText(e).slice(0, 200) }; }
      })());
    }
  }
  checks.push((async () => { const t0 = Date.now(); try { const r = await webResearch(["Toshkent"], "uz", 2); return { provider: "web", model: "bing+wikipedia", ok: r.length > 0, ms: Date.now() - t0 }; } catch (e) { return { provider: "web", model: "bing+wikipedia", ok: false, error: errText(e) }; } })());
  for (const key of ["colab_url", "clone_url"]) {
    checks.push((async () => {
      const base = String(s[key] ?? "").trim();
      if (!base) return { provider: key, model: "-", ok: false, error: "URL kiritilmagan" };
      try { const r = await fetch(base.replace(/\/$/, "") + "/health", { headers: { "bypass-tunnel-reminder": "true" }, signal: AbortSignal.timeout(10_000) }); return { provider: key, model: base, ok: r.ok, error: r.ok ? undefined : "HTTP " + r.status }; }
      catch (e) { return { provider: key, model: base, ok: false, error: errText(e) }; }
    })());
  }
  const results = await Promise.all(checks);
  const keys = ["GROQ_API_KEY", "GEMINI_API_KEY", "OPENROUTER_API_KEY", "POLLINATIONS_API_KEY", "HF_TOKEN", "TELEGRAM_BOT_TOKEN", "BREVO_API_KEY", "SAMBANOVA_API_KEY", "MISTRAL_API_KEY"];
  return json({ results, keys: keys.map((k) => ({ name: k, set: !!env(k) })) });
}

async function routeSeedExplore(req: Request) {
  const body = await req.json();
  const q: string[] = (body.prompts ?? []).slice(0, 30);
  let ok = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (q.length) {
      const p = q.shift()!;
      try {
        const r = await makeImage(null, p, Math.random() < 0.5 ? "3:4" : "1:1", "image");
        if (r.id) await db.from("generations").update({ public: true }).eq("id", r.id);
        ok++;
      } catch { /* */ }
    }
  }));
  return json({ ok });
}

// ================================================================ TELEGRAM WIDGET LOGIN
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
  if (Date.now() / 1000 - Number(d.auth_date) > 86400) return json({ error: "Telegram sessiyasi eskirgan" }, 401);
  const email = `tg${d.id}@telegram.afeks.uz`;
  const name = [d.first_name, d.last_name].filter(Boolean).join(" ") || d.username || "Telegram";
  const { data: existing } = await db.from("profiles").select("id").eq("telegram_id", d.id).maybeSingle();
  if (!existing) {
    const { error } = await db.auth.admin.createUser({ email, email_confirm: true, user_metadata: { full_name: name, avatar_url: d.photo_url ?? null, telegram_id: String(d.id) } });
    if (error && !/already/i.test(error.message)) return json({ error: error.message }, 500);
  }
  const { data: link, error: le } = await db.auth.admin.generateLink({ type: "magiclink", email });
  if (le) return json({ error: le.message }, 500);
  return json({ token_hash: link.properties.hashed_token });
}

// ================================================================ SERVER
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const route = new URL(req.url).pathname.split("/").filter(Boolean).pop() ?? "";
  try {
    await loadSecrets();
    if (route === "ping") return json({ ok: true, name: "AFEKS Design API" });
    if (route === "telegram-auth") return await routeTelegramAuth(req);
    const st = req.headers.get("x-selftest");
    if (st) {
      const { data } = await db.from("afeks_private").select("value").eq("key", "selftest_token").single();
      if (data?.value !== st) return json({ error: "forbidden" }, 403);
      if (route === "health") return await routeHealth();
      if (route === "seed-explore") return await routeSeedExplore(req);
      return json({ error: "?" }, 404);
    }
    const user = await getUser(req);
    if (!user) return json({ error: "Tizimga kiring" }, 401);
    switch (route) {
      case "chat": return await routeChat(req, user.id);
      case "image": return await routeImage(req, user.id);
      case "slide-image": return await routeAssetImage(req, user.id, "slide_image");
      case "scene-image": return await routeAssetImage(req, user.id, "video_asset");
      case "assign-image": return await routeAssignImage(req, user.id);
      case "video-questions": return await routeVideoQuestions(req, user.id);
      case "slides-stream": return await routeSlidesStream(req, user.id);
      case "motion-script": return await routeMotionScript(req, user.id);
      case "video": return await routeVideo(req, user.id);
      case "research-sources": return await routeResearchSources(req, user.id);
      case "assign-outline": return await routeAssignOutline(req, user.id);
      case "assign-section": return await routeAssignSection(req, user.id);
      case "transcribe": return await routeTranscribe(req, user.id);
      case "tts": return await routeTts(req, user.id);
      case "clone-tts": return await routeCloneTts(req, user.id);
      case "health": {
        const pr = await profile(user.id);
        if (pr.role !== "admin") return json({ error: "Faqat admin" }, 403);
        return await routeHealth();
      }
      default: return json({ error: "Noma'lum yo'l: " + route }, 404);
    }
  } catch (e) {
    await db.from("issues").insert({ level: "error", source: "server", title: `Server xatosi: /${route}`, details: errText(e).slice(0, 2000) });
    return json({ error: "Server xatosi: " + errText(e).slice(0, 300) }, 500);
  }
});

// AFEKS Design — yagona server funksiyasi (Supabase Edge Function, Deno)
// Barcha API kalitlar Supabase Secrets / Vault'da. Kodda hech qanday kalit yo'q.
import {
  db, env, loadSecrets, json, CORS, settings, chain, cost, getUser, profile, reserve, settle, release, limitStatus, type Reservation, logGen,
  withTimeout, errText, uploadMedia, b64ToBytes, bytesToB64, MODEL_NAMES, MODEL_MIN, MODEL_ROLE, modelAllowed, normModel, OPENAI_COMPAT, baseOf, hasKey, type Step,
} from "./lib.ts";
import { completeChain, completeOnce, streamChain, parseJsonLoose, type Msg } from "./llm.ts";
import { webResearch, verifiedResearch, wikiSearch, type Source, type ResearchResult } from "./search.ts";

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

/** Manba hakami: qat'iy JSON qaytaradi. */
const judgeFor = (uid: string) => async (prompt: string) => (await completeChain(await chain("fast"), [
  { role: "system", content: "You are a strict, careful source verifier for a school-safe research assistant. Think briefly, then output ONE compact JSON object and nothing else." },
  { role: "user", content: prompt },
], { max_tokens: 6000, temperature: 0, timeout: 35_000 }, uid, "search")).content;
const limitErr = (r: Reservation) => json({ error: r.error, code: r.code, state: r.state }, limitStatus(r.code));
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
${MODEL_ROLE[model] ? "\nYour specialty: " + MODEL_ROLE[model] : ""}${custom ? "\nUser's personal instructions:\n" + custom.slice(0, 2000) : ""}`;

const AGENTS = [
  { role: "Analyst", task: "Break down what the user actually needs, hidden constraints, and the best structure for the answer." },
  { role: "Expert", task: "Write the key facts, steps, numbers or code ideas the answer must contain. Be precise and correct." },
  { role: "Critic", task: "List likely mistakes, edge cases, and what would make the answer clearly better than an average one." },
];
const looksComplex = (t: string) => t.length > 140 || /\b(tahlil|reja|strategiya|biznes|loyiha|hisobla|solishtir|farq|kod|dastur|algoritm|yozib ber|tushuntir|qanday qilib|nima uchun|explain|compare|analy|write|code|plan|design|optimi|essay|maqola)/i.test(t);

function sourcesBlock(src: Source[], perChars = 1800) {
  return src.map((s, i) => `[${i + 1}] ${s.title}\nURL: ${s.url}\n${(s.text ?? s.snippet ?? "").slice(0, perChars)}`).join("\n\n");
}

/** Ikki tilli qidiruv rejasi (TZ-15): aniq kalit so'zlar, inglizcha birlamchi manbalar, mahalliy rasmiy saytlar. */
type QPlan = { web: string[]; wiki: Record<string, string>; urls?: string[] };
async function searchQueries(topic: string, uid: string, n = 3): Promise<QPlan> {
  try {
    const r = await completeChain(await chain("fast"), [
      { role: "system", content: `You plan web searches for a research assistant. The user writes mostly in Uzbek (watch out: Uzbek "suv" = water, not SUV; "sinf" = school grade; "referat" = school report — never search those words literally).
Return JSON only: {"web":["..."],"wiki":{"en":"Exact English Wikipedia article title","uz":"O'zbekcha maqola nomi yoki bo'sh","ru":"Русское название или пусто"},"urls":["https://..."]}
"urls": up to 4 well-known authoritative pages you are confident exist for this topic (official agencies, NASA/USGS/NOAA/WHO/UNESCO, ministries, cbu.uz, gov.uz, lex.uz, stat.uz, university or encyclopedia pages). They will be fetched and verified; never invent obscure paths.
"web": ${n} precise keyword queries (no filler words like referat/haqida/uchun): 1–2 in English aimed at primary/educational sources (e.g. "water cycle evaporation condensation precipitation explained for students"), and if the topic concerns Uzbekistan, one in Uzbek with the official site (e.g. "Markaziy bank asosiy stavka site:cbu.uz"). Keep proper names exact ("Markaziy bank" = Central Bank of the Republic of Uzbekistan, cbu.uz — never "National bank").` },
      { role: "user", content: topic },
    ], { max_tokens: 2500, temperature: 0.1, timeout: 15_000 }, uid, "search");
    const j = parseJsonLoose(r.content);
    const web = (Array.isArray(j.web) ? j.web : []).map((x: any) => String(x).slice(0, 160)).filter(Boolean).slice(0, n + 1);
    if (web.length) return { web, wiki: j.wiki ?? {}, urls: (Array.isArray(j.urls) ? j.urls : []).map(String).filter((u: string) => u.startsWith("https://")).slice(0, 4) };
  } catch { /* */ }
  return { web: [topic], wiki: {} };
}

// ================================================================ CHAT
async function routeChat(req: Request, uid: string) {
  const body = await req.json();
  const model = normModel(body.model);
  const pr = await profile(uid);
  if (!modelAllowed(model, pr.plan, pr.role)) {
    return json({ error: `${MODEL_NAMES[model]} faqat ${(MODEL_MIN[model] ?? 0) >= 2 ? "Ultra" : "Pro"} tarifda. Sozlamalar → Tarif bo'limidan oching.`, code: "plan" }, 403);
  }
  const voiceTurn = !!body.voice;
  // Ovozli suhbat xabarlari limitdan yechilmaydi (TZ-25). Takror urinish bitta ish sifatida (idem).
  const idem = body.idem ? String(body.idem).slice(0, 80) : null;
  const res = voiceTurn ? ({ ok: true } as Reservation) : await reserve(uid, (MODEL_MIN[model] ?? 0) === 0 ? "chat" : "chat_pro", 1, idem ? idem + ":c" : null);
  if (!res.ok) return limitErr(res);
  if (res.duplicate && res.ok && (res as any).status === "completed") { /* oldingi urinish yakunlangan — qayta hisoblanmaydi */ }
  let webRes: Reservation | undefined;
  if (body.web && !voiceTurn) {
    webRes = await reserve(uid, "web", 1, idem ? idem + ":w" : null);
    if (!webRes.ok) { await release(res); return limitErr(webRes); }
  }

  const history: Msg[] = (body.messages ?? []).slice(-24).map((m: any) => ({ role: m.role === "assistant" ? "assistant" : "user", content: String(m.content ?? "").slice(0, 24_000) }));
  const voice = !!body.voice;
  const system: Msg = { role: "system", content: SYSTEM(body.language ?? "auto", body.instructions ?? "", model, String(body.name ?? "").slice(0, 40), voice) };
  // Ovozli rejimda eng tez zanjir (javob qisqa bo'ladi)
  const steps = voice ? await chain("fast") : await chain(model);
  const temperature = Math.min(Math.max(Number(body.temperature ?? 0.7), 0), 1.5);
  const last = history.at(-1)?.content ?? "";

  return sse(async (send) => {
    send({ t: "start", model: MODEL_NAMES[model] });
    const extra: Msg[] = [];
    if (body.web && last && !voice) {
      send({ t: "status", v: "Internetdan izlanmoqda…" });
      try {
        const qs = await searchQueries(String(last).slice(0, 300), uid, 3);
        send({ t: "think", v: `Qidiruv so‘rovlari: ${qs.web.map((q) => `«${q}»`).join(", ")}\n` });
        const rr: ResearchResult = await verifiedResearch({ question: String(last).slice(0, 400), queries: qs.web, wiki: qs.wiki, urls: qs.urls, lang: "uz", wanted: 10, judge: judgeFor(uid) });
        send({ t: "status", v: `${rr.checked} ta sahifa o‘qildi, ${rr.sources.length} tasi mos keldi…` });
        send({ t: "think", v: `${rr.checked} ta sahifa ochib o‘qildi; mavzuga aloqasiz yoki ishonchsiz ${rr.rejected} tasi chiqarib tashlandi.\n\n` });
        send({ t: "sources", sources: rr.sources.map((s) => ({ title: s.title, url: s.url, org: s.org, date: s.date })), checked: rr.checked, wanted: 10 });
        if (rr.sources.length) {
          extra.push({ role: "system", content: `Verified web sources (read and judged relevant). Rules: put a clickable citation [n] right after each sentence that a source DIRECTLY supports; never cite a source for a claim it does not contain; if sources disagree, say so and cite both sides; separate what sources say from your own conclusion. ${rr.sources.length < 10 ? `Only ${rr.sources.length} reliable sources were found (10 were wanted) — say this honestly in one short sentence at the end.` : ""}\n\n${sourcesBlock(rr.sources, 1400)}` });
        } else {
          extra.push({ role: "system", content: "Web search found NO reliable, relevant source for this question. Tell the user honestly (in their language) that no trustworthy source was found, answer only what you know with clear uncertainty, and do not invent links." });
        }
      } catch { send({ t: "status", v: "" }); extra.push({ role: "system", content: "Web search failed. Tell the user briefly that the internet search did not work this time and answer carefully without citations." }); }
    }
    // Pullik modellar: murakkab vazifada bir nechta agent parallel ishlaydi (foydalanuvchi fikrlashda inglizcha qisqa izohlarni ko'radi)
    if ((model === "afeks-3.1-pro" || model === "afeks-3.5-pro") && !voice && last && looksComplex(String(last))) {
      const team = model === "afeks-3.5-pro" ? AGENTS : AGENTS.slice(0, 2);
      send({ t: "status", v: `${team.length} ta agent ishlamoqda…` });
      const fast = await chain("fast");
      const ctx = history.slice(-6).map((m) => `${m.role}: ${String(m.content).slice(0, 1500)}`).join("\n");
      const notes = await Promise.all(team.map(async (a) => {
        try {
          const r = await completeChain(fast, [
            { role: "system", content: `You are the ${a.role} agent in a small expert team helping write the final answer. ${a.task} Write terse notes in Uzbek (Latin), max 110 words, bullet points. Do not write the final answer.` },
            { role: "user", content: ctx || String(last).slice(0, 6000) },
          ], { max_tokens: 1200, temperature: 0.4, timeout: 18_000 }, uid, "agent");
          const n = r.content.trim();
          send({ t: "think", v: `**${{ Analyst: "Tahlilchi", Expert: "Mutaxassis", Critic: "Tanqidchi" }[a.role] ?? a.role}**\n${n}\n\n` });
          return `${a.role}:\n${n}`;
        } catch { return ""; }
      }));
      const joined = notes.filter(Boolean).join("\n\n");
      if (joined) extra.push({ role: "system", content: "Private notes from your agent team (use them, never mention them):\n" + joined });
      send({ t: "status", v: "Javob yozilmoqda…" });
    }
    let finished = false;
    for await (const ev of streamChain(steps, [system, ...extra, ...history], { temperature, max_tokens: voice ? 500 : model === "afeks-2.5-flash" ? 1500 : (MODEL_MIN[model] ?? 0) === 0 && model !== "afeks-kod" ? 3000 : 8192 }, uid)) {
      if (ev.t === "switch") continue;
      send(ev);
      if (ev.t === "done") finished = true;
    }
    if (finished) { await settle(res); await settle(webRes); } else { await release(res); await release(webRes); }
  });
}

// ================================================================ RASM
async function enhancePrompt(prompt: string, uid: string, kind: "image" | "video") {
  try {
    const r = await completeChain(await chain("fast"), [
      { role: "system", content: `You turn a user's ${kind} request (any language, often Uzbek) into one detailed English ${kind} prompt: subject, composition, lighting, style${kind === "video" ? ", motion, camera move" : ""}.
STYLE IS SACRED: if the user asks for a style (watercolor/akvarel, oil painting, anime, vector, 3D, sketch, pixel art…), put that style first and repeat it at the end, describe its medium (paper texture, brush strokes, pigment bleeding for watercolor), and NEVER add photographic terms (lens, mm, f-stop, DSLR, bokeh, photorealistic, 8k photo) unless the user asked for a photo. Keep any text the user wants in the image in quotes, in its original language. Output only the prompt, max 90 words.` },
      { role: "user", content: prompt },
    ], { max_tokens: 1200, temperature: 0.5, timeout: 12_000 }, uid, "prompt");
    return r.content.trim().replace(/^"|"$/g, "") || prompt;
  } catch { return prompt; }
}

const SIZES: Record<string, [number, number]> = { "1:1": [1024, 1024], "16:9": [1344, 768], "9:16": [768, 1344], "4:3": [1152, 864], "3:4": [864, 1152] };

async function makeImageWith(uid: string, step: any, prompt: string, aspect: string) { return (await makeImage(uid, prompt, aspect, "video_asset", [step])).url; }

async function makeImage(uid: string | null, prompt: string, aspect: string, kind = "image", only?: any[]): Promise<{ url: string; provider: string; model: string; id: string | null }> {
  const [w, h] = SIZES[aspect] ?? SIZES["1:1"];
  const s = await settings();
  const errs: string[] = [];
  for (const step of only ?? await chain("image")) {
    const t0 = Date.now();
    const t = withTimeout(70_000);
    try {
      let bytes: Uint8Array | null = null;
      let type = "image/jpeg";
      if (step.provider === "colab-image") {
        const base = String(s.colab_url ?? "").trim().replace(/\/$/, "");
        if (!base) continue;
        const r = await fetch(`${base}/image`, { method: "POST", signal: t.signal, headers: colabHeaders(), body: JSON.stringify({ prompt, width: Math.min(w, 1344), height: Math.min(h, 1344) }) });
        if (!r.ok) throw new Error(`colab-image ${r.status}: ${(await r.text()).slice(0, 160)}`);
        type = r.headers.get("content-type") ?? "image/png";
        bytes = new Uint8Array(await r.arrayBuffer());
      } else if (step.provider === "hf-space") {
        // Hugging Face Space (ZeroGPU): "space|api|flux"
        const [space, api, tpl] = step.model.split("|");
        const fw = Math.round(Math.min(w, 1344) / 32) * 32, fh = Math.round(Math.min(h, 1344) / 32) * 32;
        const seed = Math.floor(Math.random() * 1e9);
        const args = tpl === "fluxdev" ? [prompt, seed, true, fw, fh, 3.5, 24]
          : tpl === "sd35t" ? [prompt, "blurry, low quality, watermark, text", seed, true, fw, fh, 0, 4]
          : [prompt, seed, true, fw, fh, 4];
        bytes = await gradioCall(space, api, args, t.signal, "image", 2);
        type = "image/webp";
        if (bytes[0] === 0x89) type = "image/png"; else if (bytes[0] === 0xff) type = "image/jpeg";
      } else if (step.provider === "cloudflare") {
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
      } else if (step.provider === "gemini-image") {
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${step.model}:generateContent`, { method: "POST", signal: t.signal,
          headers: { "Content-Type": "application/json", "x-goog-api-key": env("GEMINI_API_KEY") },
          body: JSON.stringify({ contents: [{ parts: [{ text: `Generate one image, aspect ratio ${aspect}, no text or watermark: ${prompt}` }] }], generationConfig: { responseModalities: ["IMAGE", "TEXT"], imageConfig: { aspectRatio: aspect } } }) });
        if (!r.ok) throw new Error(`gemini-image ${r.status}: ${(await r.text()).slice(0, 200)}`);
        const d = await r.json();
        const part = (d.candidates?.[0]?.content?.parts ?? []).find((x: any) => x.inlineData?.data);
        if (!part) throw new Error("gemini-image: rasm qaytmadi");
        type = part.inlineData.mimeType ?? "image/png";
        bytes = b64ToBytes(part.inlineData.data);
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
      errs.push(`${step.provider}: ${errText(e).slice(0, 160)}`);
      await logGen({ user_id: uid, kind, provider: step.provider, model: step.model, status: "error", prompt, error: errText(e), duration_ms: Date.now() - t0 });
    } finally { t.done(); }
  }
  const quota = errs.length > 0 && errs.every((x) => /402|429|quota|kvota|balance|navbati band/i.test(x));
  throw Object.assign(new Error(quota
    ? "Bugungi bepul rasm kvotasi tugagan (barcha rasm xizmatlari band). Bir necha soatdan keyin urinib ko‘ring yoki o‘z rasmingizni yuklang."
    : "Rasm yaratilmadi. Bir ozdan keyin qayta urining."), { detail: errs, code: quota ? "provider_quota" : "provider_error" });
}

async function routeImage(req: Request, uid: string) {
  const body = await req.json();
  const prompt = String(body.prompt ?? "").trim().slice(0, 2000);
  if (!prompt) return json({ error: "Rasm tavsifini yozing" }, 400);
  const n = Math.min(Math.max(Number(body.count ?? 1), 1), 4);
  const res = await reserve(uid, "image", n, body.idem ? String(body.idem).slice(0, 80) : null);
  if (!res.ok) return limitErr(res);
  const finalPrompt = body.enhance === false ? prompt : await enhancePrompt(prompt + (body.style ? `, style: ${body.style}` : ""), uid, "image");
  const results = await Promise.allSettled(Array.from({ length: n }, () => makeImage(uid, finalPrompt, body.aspect ?? "1:1", "image")));
  const ok = results.filter((r): r is PromiseFulfilledResult<any> => r.status === "fulfilled").map((r) => ({ url: r.value.url, id: r.value.id }));
  const failed = n - ok.length;
  await settle(res, ok.length);
  if (!ok.length) return json({ error: "Rasm chizish bosqichida xato: rasm serverlari javob bermadi. Limit sarflanmadi — bir ozdan keyin qayta urinib ko‘ring.", stage: "image", retry: true }, 502);
  if (body.public) for (const o of ok) if (o.id) await db.from("generations").update({ public: true }).eq("id", o.id);
  return json({ images: ok, prompt: finalPrompt, requested: n, delivered: ok.length });
}

/** Slayd yoki video sahnasi uchun rasm — umumiy galereyaga tushmaydi. */
async function routeAssetImage(req: Request, uid: string, kind: "slide_image" | "video_asset") {
  const body = await req.json();
  if (!(await ticketOk(uid, kind === "slide_image" ? ["slides"] : ["motion"]))) return json({ error: "Avval prezentatsiya yoki video ssenariysini yarating" }, 403);
  // Bu rasmlar prezentatsiya/video ishining bir qismi (alohida limit yo'q), suiiste'moldan himoya: 40 daqiqada 60 tagacha
  const { count } = await db.from("generations").select("id", { count: "exact", head: true }).eq("user_id", uid).eq("kind", kind).gte("created_at", new Date(Date.now() - 40 * 60_000).toISOString());
  if ((count ?? 0) >= 60) return json({ error: "Bu ish uchun rasmlar soni chegarasiga yetildi." }, 429);
  try {
    const r = await makeImage(uid, String(body.prompt ?? "abstract background").slice(0, 1500), body.aspect ?? "16:9", kind);
    return json({ url: r.url });
  } catch (e) { return json({ error: "Rasm chizish bosqichida xato. Qayta urinib ko‘ring.", stage: "image", retry: true }, 502); }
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
  const res = await reserve(uid, "slides", 1, body.idem ? String(body.idem).slice(0, 80) : null);
  if (!res.ok) return limitErr(res);
  let webRes: Reservation | undefined;
  if (body.web || body.rare) { webRes = await reserve(uid, "web", 1); if (!webRes.ok) { await release(res); return limitErr(webRes); } }
  await logGen({ user_id: uid, kind: "slides", status: "ok", prompt: topic, model: MODEL_NAMES[useModel] });

  return sse(async (send) => {
    let facts = "";
    let sources: (Source & { org?: string })[] = [];
    if (body.web || body.rare) {
      send({ t: "status", v: "Internetdan faktlar yig‘ilmoqda (izlash bosqichi)…" });
      try {
        const rr = await verifiedResearch({ question: topic, ...(await (async () => { const q = await searchQueries(topic + (body.rare ? " qiziqarli kam ma'lum faktlar" : ""), uid, 3); return { queries: q.web, wiki: q.wiki, urls: q.urls }; })()), lang: "uz", wanted: 8, school: /sinf|maktab|o'quvchi|o‘quvchi/i.test(String(body.audience ?? "")), judge: judgeFor(uid) });
        sources = rr.sources;
        if (sources.length) { facts = sourcesBlock(sources, 1400); send({ t: "sources", sources: sources.map((s) => ({ title: s.title, url: s.url, org: s.org })) }); }
        else send({ t: "status", v: "Ishonchli manba topilmadi — faktlarsiz, umumiy bilim asosida yoziladi." });
      } catch { send({ t: "status", v: "Internetdan izlash ishlamadi — davom etilmoqda." }); }
    }
    send({ t: "status", v: "Slaydlar yozilmoqda…" });
    const sys = `Siz Gamma.app darajasidagi prezentatsiya dizayneri va ssenariy muallifisiz.
Natijani NDJSON ko'rinishida qaytaring: HAR BIR QATOR — bitta to'liq JSON obyekt, boshqa hech narsa yozmang (markdown, izoh, \`\`\` yo'q).
1-qator: {"type":"deck","title":"...","subtitle":"..."}
Keyin ${count} ta qator: {"type":"slide","layout":"cover|split|split-left|full|cards|stats|quote|timeline|text|closing","title":"...","subtitle":"...","bullets":["..."],"cards":[{"title":"...","text":"..."}],"stats":[{"value":"...","label":"..."}],"quote":"...","narration":"diktor matni 2-4 tabiiy gap","image_prompt":"English photo prompt that precisely matches THIS slide's content, ${body.style ?? "cinematic natural photo, soft light"}, no text"}
Qoidalar: til — ${body.language ?? "o'zbek (lotin)"}. Birinchi slayd layout=cover, oxirgisi layout=closing. Layoutlarni almashtirib ishlating. Har slayd BITTA asosiy fikrga xizmat qilsin, sarlavha shu fikrni aniq aytsin. Har slaydda 2-4 qisqa band yoki 3 ta karta; to'liq gaplar, chala jumla yo'q.
"stats" maketini FAQAT manbada bor, birligi, davri va ma'nosi aniq raqamlar uchun ishlating (masalan "2023-yilda 36 mln aholi"). "90%" kabi kontekstsiz yoki manbasiz foiz, "Har yili" kabi raqam bo'lmagan qiymat stats'ga QO'YILMASIN — bunday holda "cards" ishlating.
image_prompt aniq bo'lsin: obyektlar, soni, joy/davr, uslub; formula, raqam va yozuvlarni rasmga yozdirmang.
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
      else if (ev.t === "error") { if (!n) { await release(res); await release(webRes); } else { await settle(res); await settle(webRes); } send({ ...ev, stage: "text" }); return; }
    }
    if (buf) flush(buf);
    if (!n) { await release(res); await release(webRes); send({ t: "error", stage: "text", error: "Matn yozish bosqichida xato: slaydlar tuzilmadi. Limit sarflanmadi — qayta urinib ko‘ring." }); return; }
    await settle(res); await settle(webRes);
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
  const target = Math.min(Math.max(Number(body.duration ?? 30), 10), 180);
  const res = await reserve(uid, "motion", target, body.idem ? String(body.idem).slice(0, 80) : null);
  if (!res.ok) return limitErr(res);
  try {
    const r = await completeChain(await chain("fast"), [
      { role: "system", content: `Siz motion-dizayner va reklama ssenariy muallifisiz. Qisqa video uchun ${scenes} ta sahna yozing. Faqat JSON:
${textMode
  ? `{"title":"...","theme":{"bg":"#hex (to'q)","fg":"#hex","accent":"#hex (yorqin)"},"scenes":[{"visual":"kinetic|counter|list|quote|split-words|logo|wave|chart","title":"2-6 so'zli kuchli sarlavha","text":"1 qisqa gap yoki ro'yxat uchun 3 band '·' bilan","number":"faqat counter uchun: masalan 87%","chart":"faqat chart uchun va faqat foydalanuvchi bergan yoki aniq ma'lum raqamlar bo'lsa: {\\"type\\":\\"bar|line|pie\\",\\"labels\\":[\\"...\\"],\\"values\\":[1,2]}","narration":"diktor matni 1-2 gap","duration":4}]}
Bu RASMSIZ, faqat matn va grafik animatsiyali (HTML/kinetik tipografiya, Claude motion uslubida) video. Har sahnada visual turini almashtirib turing.`
  : `{"title":"...","theme":{"bg":"#hex","fg":"#hex","accent":"#hex"},"scenes":[{"title":"katta qisqa sarlavha (2-6 so'z)","text":"1 qisqa gap","narration":"diktor matni 1-2 gap","image_prompt":"English cinematic photo prompt for this scene, no text","animation":"zoom-in|zoom-out|pan-left|pan-right|slide-up|split|kinetic","duration":4}]}`}
Til: ${body.language ?? "o'zbek (lotin)"}. Format: ${body.aspect ?? "16:9"}. Uslub: ${body.style ?? "zamonaviy, dinamik"}. Birinchi sahna — kuchli ochilish, oxirgisi — chaqiriq (CTA).
UMUMIY DAVOMIYLIK aynan ${target} soniya: sahnalar "duration" yig'indisi ${target} ga teng bo'lsin. Diktor matni sahna vaqtiga sig'sin (o'zbekcha ~2.2 so'z/soniya, ya'ni sahna soniyasi × 2 so'zdan oshmasin).
Diktor matni ravon, tabiiy o'zbek adabiy tilida: g'aliz kalka iboralar yo'q ("Yerli turistlar" emas — "mahalliy sayyohlar"), qisqartmalarni so'z bilan yozing (CO₂ → "karbonat angidrid").
Joy va voqea nomlari barcha sahnalarda izchil; image_prompt aynan shu sahnadagi aniq joy/obyektni tasvirlasin (masalan Registon — "Registan square, Samarkand, three madrasas with blue tiled domes"), boshqa turdagi inshootni emas.${answers ? "\nFoydalanuvchi aniqlashtirgan javoblar:\n" + answers : ""}` },
      { role: "user", content: prompt },
    ], { json: true, max_tokens: 5000, temperature: 0.8, timeout: 60_000 }, uid, "motion");
    const script = parseJsonLoose(r.content);
    script.scenes = (script.scenes ?? []).slice(0, scenes);
    // davomiylikni aynan nishonga keltirish (0.1 s aniqlikda)
    const raw = script.scenes.map((x: any) => Math.max(1.5, Number(x.duration) || target / script.scenes.length));
    const sum = raw.reduce((a: number, b: number) => a + b, 0);
    let acc = 0;
    script.scenes.forEach((x: any, i: number) => {
      x.duration = i === script.scenes.length - 1 ? Math.round((target - acc) * 10) / 10 : Math.round((raw[i] / sum) * target * 10) / 10;
      acc += x.duration;
    });
    script.target = target;
    await settle(res);
    await logGen({ user_id: uid, kind: "motion", status: "ok", prompt, duration_ms: r.ms });
    return json({ script });
  } catch (e) { await release(res); return json({ error: "Ssenariy yozish bosqichida xato. Limit sarflanmadi — qayta urinib ko‘ring.", stage: "text", retry: true }, 502); }
}

/** Video yaratishdan oldin 3-4 ta aniqlashtiruvchi savol (Claude kabi). */
async function routeVideoQuestions(req: Request, uid: string) {
  const body = await req.json();
  const prompt = String(body.prompt ?? "").trim().slice(0, 1500);
  if (!prompt) return json({ error: "Video mavzusini yozing" }, 400);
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
  const { count } = await db.from("generations").select("id", { count: "exact", head: true }).eq("user_id", uid).eq("kind", "assign_image").gte("created_at", new Date(Date.now() - 40 * 60_000).toISOString());
  if ((count ?? 0) >= 12) return json({ error: "Bu ish uchun rasmlar soni chegarasiga yetildi." }, 429);
  try {
    const r = await makeImage(uid, String(body.prompt ?? "academic illustration").slice(0, 1200) + ", clean educational illustration, no text, no letters", "16:9", "assign_image");
    return json({ url: r.url });
  } catch (e) { return json({ error: "Rasm chizish bosqichida xato", stage: "image", retry: true }, 502); }
}

// ================================================================ AI VIDEO (generativ)
// Hugging Face Space (Gradio, ZeroGPU) — bepul GPU kvotasi HF tokeni egasiga hisoblanadi
const spaceHost = (id: string) => `https://${id.toLowerCase().replace(/[\/._]/g, "-")}.hf.space`;
/** ZeroGPU navbati band bo'lsa ("error: null", 503, queue full) — qisqa kutib qayta urinadi. */
async function gradioCall(space: string, api: string, data: unknown[], signal: AbortSignal, kind: "video" | "image" = "video", tries = 3): Promise<Uint8Array> {
  let last: unknown = null;
  for (let a = 0; a < tries; a++) {
    try { return await gradioOnce(space, api, data, signal, kind); }
    catch (e) {
      last = e;
      const m = errText(e);
      if (signal.aborted || /quota|exceeded|401|403|404|422|qaytarmadi/i.test(m)) break;
      await new Promise((r) => setTimeout(r, 2500 * (a + 1) + Math.random() * 1500));
    }
  }
  throw last;
}

async function gradioOnce(space: string, api: string, data: unknown[], signal: AbortSignal, kind: "video" | "image" = "video") {
  const extRe = kind === "video" ? /\.(mp4|webm|mov)(\?|$)/i : /\.(png|jpe?g|webp)(\?|$)/i;
  const base = spaceHost(space);
  const auth: Record<string, string> = env("HF_TOKEN") ? { Authorization: `Bearer ${env("HF_TOKEN")}` } : {};
  const r = await fetch(`${base}/gradio_api/call/${api}`, { method: "POST", signal, headers: { "Content-Type": "application/json", ...auth }, body: JSON.stringify({ data }) });
  if (!r.ok) throw new Error(`space ${r.status}: ${(await r.text()).slice(0, 160)}`);
  const { event_id } = await r.json();
  const st = await fetch(`${base}/gradio_api/call/${api}/${event_id}`, { signal, headers: auth });
  const text = await st.text();
  const blocks = text.split(/\n\n+/);
  for (const bl of blocks) {
    const ev = bl.match(/^event:\s*(\w+)/m)?.[1];
    const dat = bl.match(/^data:\s*(.*)$/m)?.[1] ?? "";
    if (ev === "error") throw new Error(`space xatosi (${space}): ` + (dat && dat !== "null" ? dat.slice(0, 200) : "GPU navbati band yoki kvota tugagan"));
    if (ev === "complete") {
      const out = JSON.parse(dat);
      const find = (x: any): string | null => {
        if (!x) return null;
        if (typeof x === "object") {
          if (typeof x.url === "string" && (extRe.test(x.url) || extRe.test(String(x.path ?? "")))) return x.url;
          if (typeof x.path === "string" && extRe.test(x.path)) return x.url ?? `${base}/gradio_api/file=${x.path}`;
          for (const v of Object.values(x)) { const f = find(v); if (f) return f; }
        }
        return null;
      };
      const url = find(out);
      if (!url) throw new Error(`space ${kind} qaytarmadi`);
      const v = await fetch(url, { signal, headers: auth });
      if (!v.ok) throw new Error("space fayli yuklanmadi " + v.status);
      return new Uint8Array(await v.arrayBuffer());
    }
  }
  throw new Error("space javobi tugallanmadi (GPU kvotasi tugagan bo'lishi mumkin)");
}

/** Bitta video klip (≤5 s Wan / ≤8 s LTX). o.image_url — boshlang'ich kadr (sahnalar izchilligi uchun). */
const colabHeaders = () => ({ "Content-Type": "application/json", "bypass-tunnel-reminder": "true", ...(env("COLAB_KEY") ? { "X-Colab-Key": env("COLAB_KEY") } : {}) });

async function generateClip(uid: string, o: { prompt: string; image_url?: string | null; duration: number; aspect: string; remote_id?: string | null }) {
  const s = await settings();
  const duration = Math.min(Math.max(o.duration, 1), 8);
  const prompt = o.prompt;
  const errors: string[] = [];
  for (const step of await chain("video")) {
    const t0 = Date.now();
    const t = withTimeout(135_000);
    try {
      let bytes: Uint8Array | null = null;
      let type = "video/mp4";
      let secs = duration;
      if (step.provider === "hf-space") {
        // model: "<space id>|<api>|<turi>" — turi wan (I2V, ≤5 s) yoki ltx (T2V/I2V, ≤8.5 s)
        const [space, api, flavor] = step.model.split("|");
        if (flavor === "wan") {
          if (!o.image_url) continue;
          secs = Math.min(duration, 5);
          bytes = await gradioCall(space, api, [{ path: o.image_url, url: o.image_url, meta: { _type: "gradio.FileData" } }, prompt, 6,
            "static, blurry, low quality, deformed, extra limbs, text, watermark, sudden scene change", secs, 1, 1, Math.floor(Math.random() * 1e9), true], t.signal);
        } else {
          secs = Math.min(duration, 8);
          const [w, h] = o.aspect === "9:16" ? [480, 832] : o.aspect === "1:1" ? [640, 640] : [832, 480];
          const img = o.image_url ? { path: o.image_url, url: o.image_url, meta: { _type: "gradio.FileData" } } : null;
          bytes = await gradioCall(space, img ? "image_to_video" : "text_to_video", [prompt, "worst quality, inconsistent motion, blurry, jittery, distorted", img, null, h, w, img ? "image-to-video" : "text-to-video", secs, 9, Math.floor(Math.random() * 1e9), true, 1, true], t.signal);
        }
      } else       if (step.provider === "colab") {
        const base = String(s.colab_url ?? "").trim().replace(/\/$/, "");
        if (!base) continue;
        // Asinxron: /generate → {id}; /result/{id} → JSON holat yoki tayyor mp4. Tunnel 100 s dan uzun so'rovni uzadi.
        let rid = o.remote_id ?? null;
        if (!rid) {
          const r = await fetch(`${base}/generate`, { method: "POST", signal: t.signal, headers: colabHeaders(), body: JSON.stringify({ prompt, image_url: o.image_url ?? null, duration, aspect: o.aspect, async: true }) });
          if (!r.ok) throw new Error(`colab ${r.status}: ${(await r.text()).slice(0, 160)}`);
          const d = await r.json();
          if (!d.id) throw new Error("colab: ish id qaytmadi");
          rid = String(d.id);
        }
        const until = Date.now() + 100_000;
        while (Date.now() < until && !bytes) {
          const r = await fetch(`${base}/result/${rid}`, { headers: colabHeaders(), signal: t.signal });
          const ct = r.headers.get("content-type") ?? "";
          if (r.ok && ct.startsWith("video/")) { bytes = new Uint8Array(await r.arrayBuffer()); type = ct; secs = Number(r.headers.get("x-seconds")) || duration; break; }
          const d = await r.json().catch(() => ({}));
          if (r.status === 404) { rid = null; throw new Error("colab: ish topilmadi (server qayta ishga tushgan)"); }
          if (d.status === "error") throw new Error("colab: " + String(d.error ?? "xato").slice(0, 200));
          await new Promise((res) => setTimeout(res, 5000));
        }
        if (!bytes) throw Object.assign(new Error("colab: hali tayyorlanmoqda"), { pending: rid });
      } else if (step.provider === "pollinations") {
        let u = `https://gen.pollinations.ai/image/${encodeURIComponent(prompt)}?model=${encodeURIComponent(step.model)}&duration=${duration}&aspectRatio=${encodeURIComponent(o.aspect ?? "16:9")}&nologo=true`;
        if (o.image_url) u += `&image=${encodeURIComponent(o.image_url)}`;
        const r = await fetch(u, { signal: t.signal, headers: { Authorization: `Bearer ${env("POLLINATIONS_API_KEY")}` } });
        if (!r.ok) throw new Error(`pollinations ${r.status}: ${(await r.text()).slice(0, 200)}`);
        type = r.headers.get("content-type") ?? type;
        if (!type.startsWith("video/")) throw new Error("video qaytmadi (" + type + ")");
        bytes = new Uint8Array(await r.arrayBuffer());
      } else if (step.provider === "hf-video") {
        // Hugging Face Inference Providers (fal-ai navbati). step.model = fal model yo'li, masalan "fal-ai/wan/v2.2-5b/text-to-video"
        const base = `https://router.huggingface.co/fal-ai/${step.model}`;
        const auth = { Authorization: `Bearer ${env("HF_TOKEN")}`, "Content-Type": "application/json" };
        const r = await fetch(`${base}?_subdomain=queue`, { method: "POST", signal: t.signal, headers: auth, body: JSON.stringify({ prompt: prompt, ...(o.image_url ? { image_url: o.image_url } : {}) }) });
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
        const r = await fetch("https://openrouter.ai/api/v1/videos", { method: "POST", signal: t.signal, headers: auth, body: JSON.stringify({ model: step.model, prompt: prompt, duration, aspect_ratio: o.aspect ?? "16:9", ...(o.image_url ? { image_url: o.image_url } : {}) }) });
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
      const url = await uploadMedia(uid, bytes, type, type.includes("webm") ? "webm" : "mp4", "video_shots");
      await logGen({ user_id: uid, kind: "video_shot", provider: step.provider, model: step.model.split("|")[0], status: "ok", prompt, result_url: url, duration_ms: Date.now() - t0 });
      return { url, seconds: secs, provider: step.provider };
    } catch (e) {
      if ((e as any).pending) throw e;
      errors.push(`${step.provider}: ${errText(e).slice(0, 120)}`);
      await logGen({ user_id: uid, kind: "video_shot", provider: step.provider, model: step.model.split("|")[0], status: "error", prompt, error: errText(e), duration_ms: Date.now() - t0 });
    } finally { t.done(); }
  }
  throw new Error(errors.join(" · ") || "video provayderi yo'q");
}

const VIDEO_MAX: Record<string, number> = { free: 10, pro: 30, ultra: 60 };
/** 1-bosqich: storyboard (≈10 s sahnalar, har biri 5 s lik ikki kadrdan), limit rezervi, ish (job) yozuvi. */
async function routeVideoPlan(req: Request, uid: string) {
  const body = await req.json();
  const prompt = String(body.prompt ?? "").trim().slice(0, 1500);
  if (!prompt) return json({ error: "Video tavsifini yozing" }, 400);
  const pr = await profile(uid);
  const plan = pr.role === "admin" ? "ultra" : (await db.rpc("afeks_plan_of", { p_user: uid })).data ?? "free";
  const allowed = [10, 20, 30, 60].filter((d) => d <= (VIDEO_MAX[plan] ?? 10));
  const duration = Number(body.duration ?? 10);
  if (!allowed.includes(duration)) return json({ error: `Joriy tarifda AI video davomiyligi: ${allowed.join(", ")} soniya.`, code: "plan", allowed }, 403);
  const aspect = ["16:9", "9:16", "1:1"].includes(body.aspect) ? body.aspect : "16:9";
  const res = await reserve(uid, "video", duration, body.idem ? String(body.idem).slice(0, 80) : null);
  if (!res.ok) return limitErr(res);
  const nScenes = Math.max(1, Math.round(duration / 10));
  try {
    const answers = Array.isArray(body.answers) ? body.answers.map((a: any) => `- ${a.q}: ${a.a}`).join("\n").slice(0, 1200) : "";
    const r = await completeChain(await chain("afeks-3.1-pro"), [
      { role: "system", content: `You are a film director writing a storyboard for a ${duration}-second AI-generated video made of ${nScenes} connected scenes of 10 seconds; each scene = 2 shots of 5 seconds. The next shot always starts from the LAST FRAME of the previous shot, so motion must continue naturally (no hard cuts unless a scene changes, and even then keep the same characters, wardrobe, location style, colour palette and lighting).
Return JSON only:
{"title":"short Uzbek title","bible":"English: characters (age, face, hair, clothes), setting, palette, lighting, camera style — repeated in every shot","keyframe":"English prompt for the very first frame (photo-real still, aspect ${aspect})","scenes":[{"title":"Uzbek scene title","summary":"Uzbek 1 sentence","shots":["English motion prompt for shot 1 (what moves, camera move)","English motion prompt for shot 2 continuing from shot 1"]}]}
Exactly ${nScenes} scenes, each with exactly 2 shots. Prompts describe motion and camera (dolly in, pan left, orbit…), not new subjects.` },
      { role: "user", content: prompt + (answers ? "\nClarifications:\n" + answers : "") },
    ], { json: true, max_tokens: 4000, temperature: 0.6, timeout: 45_000 }, uid, "video");
    const plan2 = parseJsonLoose(r.content);
    plan2.scenes = (plan2.scenes ?? []).slice(0, nScenes);
    if (!plan2.scenes.length) throw new Error("storyboard bo'sh");
    const shots = plan2.scenes.flatMap((sc: any, si: number) => (sc.shots ?? []).slice(0, 2).map((p: string) => ({ scene: si, prompt: `${p}. ${plan2.bible ?? ""}`.slice(0, 900), status: "pending" })));
    const { data: job } = await db.from("jobs").insert({ user_id: uid, kind: "video", status: "generating", stage: "plan", total_units: duration, reservation_id: res.id ?? null, data: { prompt, aspect, plan: plan2, shots, seconds_per_shot: duration / shots.length } }).select("id").single();
    await logGen({ user_id: uid, kind: "video", status: "ok", prompt, model: "storyboard" });
    return json({ job_id: job?.id, plan: plan2, shots, aspect, duration, seconds_per_shot: duration / shots.length });
  } catch (e) {
    await release(res);
    return json({ error: "Storyboard (reja) bosqichida xato. Limit sarflanmadi — qayta urinib ko‘ring.", stage: "plan", retry: true }, 502);
  }
}

/** 2-bosqich: bitta kadr. Mijoz oldingi kadrning oxirgi tasvirini image_url qilib yuboradi. */
async function routeVideoShot(req: Request, uid: string) {
  const body = await req.json();
  const { data: job } = await db.from("jobs").select("*").eq("id", body.job_id).eq("user_id", uid).single();
  if (!job) return json({ error: "Ish topilmadi" }, 404);
  if (job.status === "cancelled") return json({ error: "Ish bekor qilingan", code: "cancelled" }, 409);
  const i = Number(body.shot ?? 0);
  const shots = job.data.shots ?? [];
  const shot = shots[i];
  if (!shot) return json({ error: "Kadr topilmadi" }, 400);
  const resuming = !!shot.remote_id && shot.status === "rendering";
  if (!resuming && Number(shot.tries ?? 0) >= 4) return json({ error: "Bu kadr uchun urinishlar tugadi", code: "tries" }, 429);
  if (!resuming && typeof body.prompt === "string" && body.prompt.trim()) shot.prompt = body.prompt.trim().slice(0, 900);
  let image = resuming ? (shot.start_image ?? null) : body.image_url ? String(body.image_url) : null;
  if (image && !image.startsWith(env("SUPABASE_URL") ?? "https://")) image = null;
  if (!resuming) shot.tries = Number(shot.tries ?? 0) + 1;
  shot.status = "generating";
  await db.from("jobs").update({ stage: `shot ${i + 1}/${shots.length}`, data: { ...job.data, shots }, updated_at: new Date().toISOString() }).eq("id", job.id);
  try {
    if (!image && !resuming) {
      // Boshlang'ich kadr chizilmasa ham to'xtamaymiz: matndan-video (LTX) yo'liga o'tamiz.
      try {
        const k = await makeImage(uid, `${job.data.plan?.keyframe ?? shot.prompt}. ${job.data.plan?.bible ?? ""}`.slice(0, 1400), job.data.aspect ?? "16:9", "video_asset");
        image = k.url;
      } catch (e) { console.warn("keyframe failed, text-to-video", errText(e)); image = null; }
    }
    const clip = await generateClip(uid, { prompt: shot.prompt, image_url: image, duration: Number(job.data.seconds_per_shot ?? 5), aspect: job.data.aspect ?? "16:9", remote_id: resuming ? shot.remote_id : null });
    const { data: fresh } = await db.from("jobs").select("data,status").eq("id", job.id).single();
    const fs = fresh?.data?.shots ?? shots;
    fs[i] = { ...fs[i], status: "done", url: clip.url, seconds: clip.seconds, start_image: image, error: null, remote_id: null };
    await db.from("jobs").update({ data: { ...fresh?.data, shots: fs }, done_units: fs.filter((x: any) => x.status === "done").reduce((a: number, x: any) => a + Number(job.data.seconds_per_shot ?? 5), 0), updated_at: new Date().toISOString() }).eq("id", job.id);
    return json({ url: clip.url, seconds: clip.seconds, start_image: image });
  } catch (e) {
    const { data: fresh } = await db.from("jobs").select("data").eq("id", job.id).single();
    const fs = fresh?.data?.shots ?? shots;
    if ((e as any).pending) {
      fs[i] = { ...fs[i], status: "rendering", remote_id: (e as any).pending, start_image: image, error: null };
      await db.from("jobs").update({ data: { ...fresh?.data, shots: fs }, updated_at: new Date().toISOString() }).eq("id", job.id);
      return json({ pending: true, shot: i }, 202);
    }
    fs[i] = { ...fs[i], status: "error", error: errText(e).slice(0, 300), remote_id: null };
    await db.from("jobs").update({ data: { ...fresh?.data, shots: fs }, updated_at: new Date().toISOString() }).eq("id", job.id);
    const quota = /quota|ZeroGPU|GPU task aborted|exceeded/i.test(errText(e));
    return json({ error: quota ? "Video GPU serverining kunlik bepul kvotasi tugadi yoki band. Shu kadrni keyinroq qayta yaratish mumkin — ish saqlangan." : "Video kadrini yaratish bosqichida xato. Shu kadrni qayta yaratishingiz mumkin — ish saqlangan.", stage: "render", retry: true, shot: i }, 502);
  }
}

// ---------------------------------------------------------------- Study: vizual dars, tekshiruv savollari, flashcard va test
const LEVELS: Record<string, string> = {
  "1-4": "boshlang'ich sinf (7-10 yosh): juda oddiy so'zlar, qisqa gaplar, kundalik misollar",
  "5-9": "o'rta maktab (11-15 yosh): oddiy tushuntirish, atamalarni izohlab",
  "10-11": "yuqori sinf / litsey (16-18 yosh): fan atamalari, formulalar, imtihonga tayyorlov",
  "talaba": "universitet talabasi: chuqur, ilmiy atamalar, formulalar va manbalar",
  "kattalar": "kattalar uchun amaliy: qisqa, hayotiy misollar bilan",
};

async function routeStudy(req: Request, uid: string) {
  const body = await req.json();
  const topic = String(body.topic ?? "").trim().slice(0, 300);
  if (topic.length < 3) return json({ error: "Mavzuni yozing (kamida 3 harf)." }, 400);
  const level = LEVELS[body.level] ? String(body.level) : "5-9";
  const notes = String(body.notes ?? "").slice(0, 6000);
  const res = await reserve(uid, "study", 1, body.idem ? String(body.idem).slice(0, 80) : null);
  if (!res.ok) return limitErr(res);
  try {
    const pr = await profile(uid);
    const strong = modelAllowed("afeks-3.1-pro", pr.plan, pr.role);
    const wiki = await wikiSearch(topic, "uz", 3).catch(() => [] as Source[]);
    const ctx = wiki.map((w, i) => `[${i + 1}] ${w.title}\n${String(w.text ?? "").slice(0, 1800)}`).join("\n\n");
    const r = await completeChain(await chain(strong ? "afeks-3.1-pro" : "afeks-2.5"), [
      { role: "system", content: `Siz tajribali o'qituvchi va metodistsiz. Mavzuni bosqichma-bosqich, vizual tushuntiradigan dars tuzing.
Daraja: ${LEVELS[level]}. Til: o'zbek (lotin), ravon adabiy til, kalka iboralarsiz.
Faqat JSON qaytaring:
{"title":"dars nomi","goal":"bu darsdan keyin o'quvchi nimani biladi (1 gap)","steps":[{"title":"qadam nomi","explain":"80-160 so'zli tushuntirish, **muhim** so'zlar qalin, kerak bo'lsa ro'yxat","example":"hayotiy misol (1-2 gap)","visual":{"type":"flow|cycle|compare|timeline|list|formula","title":"sxema nomi","items":["qisqa band 1","band 2","..."],"left":"compare uchun: 1-ustun nomi","right":"compare uchun: 2-ustun nomi","pairs":[["chap","o'ng"]],"formula":"formula uchun matn, masalan v = s / t"},"check":{"q":"tushunganini tekshiruvchi savol","options":["A","B","C","D"],"answer":0,"why":"nega to'g'ri (1 gap)"}}],"flashcards":[{"front":"atama yoki savol","back":"qisqa javob"}],"quiz":[{"q":"savol","options":["A","B","C","D"],"answer":0,"why":"izoh"}],"summary":["konspekt bandi 1","..."],"used_sources":[1]}
Qoidalar: 4-6 qadam; har qadamda visual turi mazmunga mos (jarayon → flow, aylanish → cycle, taqqoslash → compare, tarix → timeline); items 3-6 ta, har biri 2-7 so'z.
8-12 flashcard, 6-8 test savoli; to'g'ri javob o'rnini aralashtiring (har doim 0 bo'lmasin).
Faqat aniq bilgan faktlarni yozing; ishonchingiz komil bo'lmagan raqam yoki sanani yozmang.
Quyidagi manbalardan faqat mavzuga TEGISHLI bo'lsa foydalaning va used_sources da raqamini ko'rsating; aloqasiz bo'lsa used_sources bo'sh qolsin.
${ctx ? "\nManbalar:\n" + ctx : ""}${notes ? "\n\nO'quvchining o'z konspekti/ TZ (shunga tayaning):\n" + notes : ""}` },
      { role: "user", content: `Mavzu: ${topic}` },
    ], { json: true, max_tokens: 9000, temperature: 0.5, timeout: 90_000 }, uid, "study");
    const L = parseJsonLoose(r.content);
    const fixQ = (x: any) => x && Array.isArray(x.options) && x.options.length >= 2 ? { q: String(x.q ?? ""), options: x.options.slice(0, 5).map(String), answer: Math.min(Math.max(Number(x.answer) || 0, 0), x.options.length - 1), why: String(x.why ?? "") } : null;
    L.steps = (L.steps ?? []).slice(0, 7).map((st: any) => ({ ...st, check: fixQ(st.check) }));
    L.quiz = (L.quiz ?? []).map(fixQ).filter(Boolean).slice(0, 10);
    L.flashcards = (L.flashcards ?? []).filter((c: any) => c?.front && c?.back).slice(0, 14);
    if (!L.steps.length) throw new Error("dars bo'sh chiqdi");
    L.sources = (Array.isArray(L.used_sources) ? L.used_sources : []).map((n: number) => wiki[Number(n) - 1]).filter(Boolean).map((w: Source) => ({ title: w.title, url: w.url }));
    delete L.used_sources;
    L.level = level;
    const { data: row, error } = await db.from("study_lessons").insert({ user_id: uid, topic, level, data: L }).select("id").single();
    if (error) throw new Error(error.message);
    await settle(res, 1);
    await logGen({ user_id: uid, kind: "study", status: "ok", prompt: topic, model: strong ? "afeks-3.1-pro" : "afeks-2.5" });
    return json({ id: row.id, lesson: L });
  } catch (e) {
    await release(res);
    await logGen({ user_id: uid, kind: "study", status: "error", prompt: topic, error: errText(e) });
    return json({ error: "Dars tuzilmadi. Bir ozdan keyin qayta urinib ko'ring.", stage: "study" }, 502);
  }
}

/** "Tushunmadim" — bitta qadamni soddaroq qayta tushuntirish (limitdan yechilmaydi, dars egasi uchun 30 marta). */
async function routeStudyExplain(req: Request, uid: string) {
  const body = await req.json();
  const { data: row } = await db.from("study_lessons").select("id,topic,level,data,progress").eq("id", body.lesson_id).eq("user_id", uid).single();
  if (!row) return json({ error: "Dars topilmadi" }, 404);
  const used = Number(row.progress?.explains ?? 0);
  if (used >= 30) return json({ error: "Bu dars uchun qayta tushuntirish chegarasi tugadi." }, 429);
  const st = row.data.steps?.[Number(body.step) || 0];
  if (!st) return json({ error: "Qadam topilmadi" }, 400);
  const q = String(body.question ?? "").slice(0, 500);
  const r = await completeChain(await chain("fast"), [
    { role: "system", content: `Siz sabrli o'qituvchisiz. Daraja: ${LEVELS[row.level] ?? LEVELS["5-9"]}. O'zbek (lotin) tilida, boshqacha yo'l bilan, soddaroq tushuntiring: o'xshatish (analogiya) va bitta yangi misol keltiring. 60-120 so'z. Kirish so'zlarisiz.` },
    { role: "user", content: `Mavzu: ${row.topic}\nQadam: ${st.title}\nAvvalgi tushuntirish: ${String(st.explain ?? "").slice(0, 1500)}${q ? "\nO'quvchi savoli: " + q : ""}` },
  ], { max_tokens: 900, temperature: 0.6, timeout: 40_000 }, uid, "study");
  await db.from("study_lessons").update({ progress: { ...(row.progress ?? {}), explains: used + 1 } }).eq("id", row.id);
  return json({ text: r.content });
}

// ---------------------------------------------------------------- Motion render serveri (Remotion · Blender · Python)
// Ssenariy limiti motion-script bosqichida yechilgan; bu yerda faqat navbat va texnik cheklov.
async function renderServer() {
  const s = await settings();
  const base = String(s.render_url ?? "").trim().replace(/\/$/, "");
  if (!base || !env("RENDER_KEY")) return null;
  return { base, headers: { "X-Render-Key": env("RENDER_KEY")!, "Content-Type": "application/json", "bypass-tunnel-reminder": "true" } };
}

async function routeRenderHealth() {
  const rs = await renderServer();
  if (!rs) return json({ ok: false, engines: [], reason: "server ulanmagan" });
  try {
    const r = await fetch(`${rs.base}/health`, { headers: rs.headers, signal: AbortSignal.timeout(8000) });
    if (!r.ok) return json({ ok: false, engines: [], reason: `server ${r.status}` });
    const d = await r.json();
    return json({ ok: true, engines: d.engines ?? [], queue: d.queue ?? 0 });
  } catch { return json({ ok: false, engines: [], reason: "server javob bermadi" }); }
}

async function routeRenderStart(req: Request, uid: string) {
  const body = await req.json();
  const engine = String(body.engine ?? "");
  if (!["remotion", "blender", "python"].includes(engine)) return json({ error: "Dvigatel noto'g'ri" }, 400);
  const rs = await renderServer();
  if (!rs) return json({ error: "Render serveri hozir ulanmagan. Brauzerdagi render bilan davom eting.", code: "no_server" }, 503);
  const since = new Date(Date.now() - 6 * 3600_000).toISOString();
  const { count: active } = await db.from("jobs").select("id", { count: "exact", head: true }).eq("user_id", uid).eq("kind", "motion_render").in("status", ["queued", "generating"]).gte("created_at", since);
  if ((active ?? 0) >= 1) return json({ error: "Sizda tayyorlanayotgan render bor. U tugagach yangisini boshlang.", code: "busy" }, 429);
  const { count: recent } = await db.from("jobs").select("id", { count: "exact", head: true }).eq("user_id", uid).eq("kind", "motion_render").gte("created_at", since);
  if ((recent ?? 0) >= 12) return json({ error: "6 soat ichida 12 ta render qilish mumkin. Keyinroq urinib ko'ring.", code: "limit_h6" }, 429);
  const spec = body.spec ?? {};
  const audio = String(spec.audio_url ?? "");
  if (audio && !audio.startsWith(env("SUPABASE_URL") ?? "https://")) spec.audio_url = null;
  const total = (spec.scenes ?? []).reduce((a: number, x: any) => a + Math.max(1, Number(x.duration) || 3), 0);
  try {
    const r = await fetch(`${rs.base}/render`, { method: "POST", headers: rs.headers, body: JSON.stringify({ engine, spec }), signal: AbortSignal.timeout(20000) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return json({ error: `Render serveri: ${d.detail ?? r.status}`, stage: "render" }, 502);
    const { data: job } = await db.from("jobs").insert({ user_id: uid, kind: "motion_render", status: "queued", stage: engine, total_units: Math.round(total), data: { engine, remote_id: d.id, title: spec.title ?? "" } }).select("id").single();
    return json({ job_id: job?.id, position: d.position ?? 1 });
  } catch (e) { return json({ error: "Render serveriga ulanib bo'lmadi: " + errText(e).slice(0, 120), stage: "render" }, 502); }
}

async function routeRenderStatus(req: Request, uid: string) {
  const body = await req.json();
  const { data: job } = await db.from("jobs").select("*").eq("id", body.job_id).eq("user_id", uid).single();
  if (!job) return json({ error: "Ish topilmadi" }, 404);
  if (job.status === "done") return json({ status: "done", progress: 1, url: job.data.final_url });
  if (job.status === "error") return json({ status: "error", error: job.data.error ?? "Render xatosi" });
  const rs = await renderServer();
  if (!rs) return json({ status: "error", error: "Render serveri uzildi" });
  try {
    const r = await fetch(`${rs.base}/status/${job.data.remote_id}`, { headers: rs.headers, signal: AbortSignal.timeout(10000) });
    if (r.status === 404) {
      await db.from("jobs").update({ status: "error", data: { ...job.data, error: "Server qayta ishga tushgan — ish yo'qoldi" } }).eq("id", job.id);
      return json({ status: "error", error: "Render serveri qayta ishga tushgan, ish yo'qoldi. Qayta boshlang." });
    }
    const st = await r.json();
    if (st.status === "error") {
      await db.from("jobs").update({ status: "error", data: { ...job.data, error: String(st.error ?? "").slice(0, 400) } }).eq("id", job.id);
      return json({ status: "error", error: "Render bosqichida xato. Boshqa dvigatelni tanlab ko'ring." });
    }
    if (st.status !== "done") {
      await db.from("jobs").update({ status: st.status === "queued" ? "queued" : "generating", done_units: Math.round(Number(st.progress ?? 0) * Number(job.total_units)), updated_at: new Date().toISOString() }).eq("id", job.id);
      return json({ status: st.status, progress: st.progress ?? 0, position: st.position ?? 0 });
    }
    const f = await fetch(`${rs.base}/file/${job.data.remote_id}`, { headers: rs.headers, signal: AbortSignal.timeout(120000) });
    if (!f.ok) throw new Error("fayl " + f.status);
    const bytes = new Uint8Array(await f.arrayBuffer());
    const url = await uploadMedia(uid, bytes, "video/mp4", "mp4", "videos");
    await db.from("jobs").update({ status: "done", stage: "done", done_units: job.total_units, data: { ...job.data, final_url: url } }).eq("id", job.id);
    await logGen({ user_id: uid, kind: "motion", status: "ok", provider: "render-" + job.data.engine, model: job.data.engine, prompt: job.data.title ?? "", result_url: url });
    return json({ status: "done", progress: 1, url });
  } catch (e) { return json({ status: "generating", progress: 0, warn: errText(e).slice(0, 120) }); }
}

/** 3-bosqich: montaj tugadi yoki bekor qilindi — faqat yetkazilgan soniyalar limitdan yechiladi. */
async function routeVideoFinish(req: Request, uid: string) {
  const body = await req.json();
  const { data: job } = await db.from("jobs").select("*").eq("id", body.job_id).eq("user_id", uid).single();
  if (!job) return json({ error: "Ish topilmadi" }, 404);
  if (["done", "cancelled"].includes(job.status)) return json({ ok: true, status: job.status });
  const delivered = Math.min(Number(job.total_units), (job.data.shots ?? []).filter((x: any) => x.status === "done").length * Number(job.data.seconds_per_shot ?? 5));
  const cancel = !!body.cancel;
  const status = cancel ? "cancelled" : "done";
  if (job.reservation_id) await settle({ ok: true, id: job.reservation_id }, cancel ? delivered : Math.min(delivered, Number(body.seconds ?? delivered)));
  await db.from("jobs").update({ status, stage: status, done_units: delivered, data: { ...job.data, final_url: body.url ?? null }, updated_at: new Date().toISOString() }).eq("id", job.id);
  if (body.url && !cancel) await logGen({ user_id: uid, kind: "video", status: "ok", prompt: job.data.prompt, result_url: String(body.url), model: "montaj" });
  return json({ ok: true, status, used_seconds: delivered });
}

// ================================================================ ASSIGNMENT (izlanish → reja → bo'limlar)
async function routeResearchSources(req: Request, uid: string) {
  const body = await req.json();
  const topic = String(body.topic ?? "").trim().slice(0, 1000);
  if (!topic) return json({ error: "Mavzuni yozing" }, 400);
  const res = await reserve(uid, "research", 1, body.idem ? String(body.idem).slice(0, 80) : null);
  if (!res.ok) return limitErr(res);
  try {
    const lang = body.language === "ru" ? "ru" : body.language === "en" ? "en" : "uz";
    const school = /maktab|sinf|litsey|kollej/i.test(String(body.level ?? "")) || /sinf/i.test(topic);
    const rr = await verifiedResearch({ question: `${topic}${body.level ? ` (${body.level} darajasi uchun)` : ""}`, ...(await (async () => { const q = await searchQueries(topic, uid, 3); return { queries: q.web, wiki: q.wiki, urls: q.urls }; })()), lang, wanted: 10, school, judge: judgeFor(uid) });
    const { data: job } = await db.from("jobs").insert({ user_id: uid, kind: "research", status: "generating", stage: "sources", total_units: 1, reservation_id: res.id ?? null, data: { topic, sections_done: 0 } }).select("id").single();
    await logGen({ user_id: uid, kind: "research", provider: "web", model: "verified", status: "ok", prompt: topic });
    if (!rr.sources.length) {
      await release(res);
      await db.from("jobs").update({ status: "error", error: "no_sources" }).eq("id", job?.id);
      return json({ sources: [], checked: rr.checked, job_id: null, error: "Bu mavzu bo‘yicha ishonchli va mos manba topilmadi. Mavzuni aniqroq yozib ko‘ring. Limit sarflanmadi.", code: "no_sources" }, 200);
    }
    return json({ job_id: job?.id, checked: rr.checked, wanted: 10, sources: rr.sources.map((s) => ({ title: s.title, url: s.url, org: s.org, date: s.date, kind: s.kind, text: (s.text ?? "").slice(0, 2600) })) });
  } catch (e) { await release(res); return json({ error: "Izlash bosqichida xato. Limit sarflanmadi — qayta urinib ko‘ring.", stage: "search", retry: true }, 502); }
}

/** Assignment yakuni: hamma bo'lim to'liq bo'lsa limit sarflanadi, aks holda rezerv bo'shatiladi. */
async function routeAssignFinish(req: Request, uid: string) {
  const body = await req.json();
  const { data: job } = await db.from("jobs").select("*").eq("id", body.job_id).eq("user_id", uid).single();
  if (!job) return json({ error: "Ish topilmadi" }, 404);
  if (["done", "cancelled", "error"].includes(job.status)) return json({ ok: true, status: job.status });
  const complete = !!body.complete;
  if (job.reservation_id) { if (complete) await settle({ ok: true, id: job.reservation_id }); else await release({ ok: true, id: job.reservation_id }); }
  await db.from("jobs").update({ status: complete ? "done" : "error", stage: complete ? "done" : "incomplete", updated_at: new Date().toISOString() }).eq("id", job.id);
  return json({ ok: true });
}

const STYLE_RULES = (simple: boolean) => `YOZISH USLUBI — ravon, tabiiy, o'zbek imlosiga mos (soxta "odam yozgan" da'vosisiz):
- Har bir gap va bo'lim TO'LIQ jumla bilan tugasin; hech qachon gap o'rtasida to'xtamang.
- Faqat manbalarda bor yoki umumqabul qilingan ilmiy faktlar; shubhali yoki g'aliz iboralar yo'q. Manba fakti ortidan [n] qo'ying.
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
  let allowed = await ticketOk(uid, ["research"]);
  if (!allowed && body.assignment_id) {
    // Bo'limni keyinroq qayta yozdirish (har ishga 10 martagacha)
    const { data: a } = await db.from("assignments").select("id,regen_count").eq("id", body.assignment_id).eq("user_id", uid).single();
    if (a && a.regen_count < 10) { allowed = true; await db.from("assignments").update({ regen_count: a.regen_count + 1 }).eq("id", a.id); }
  }
  if (!allowed) return json({ error: "Avval izlanishni boshlang" }, 403);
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
    let text = "";
    let failed = false;
    for await (const ev of streamChain(await chain(strong), [{ role: "system", content: sys }, { role: "user", content: "Bo'limni yozing." }], { temperature: 0.7, max_tokens: Math.min(7000, (sec.words ?? 400) * 4) }, uid, "assign")) {
      if (ev.t === "switch" || ev.t === "think") continue;
      if (ev.t === "delta") text += ev.v;
      if (ev.t === "error") { failed = true; continue; }
      if (ev.t === "done") continue;
      send(ev);
    }
    // Tugallanganlikni tekshirish: gap o'rtasida uzilgan bo'lsa davom ettiriladi (2 martagacha)
    const complete = (t: string) => /[.!?…»")\]]\s*$/.test(t.trim()) && t.trim().split(/\s+/).length >= Math.min(120, (sec.words ?? 400) * 0.45);
    for (let k = 0; k < 2 && text.trim() && !complete(text); k++) {
      send({ t: "status", v: "Bo‘lim yakunlanmoqda…" });
      try {
        for await (const ev of streamChain(await chain(strong), [{ role: "system", content: sys }, { role: "user", content: "Bo'limni yozing." }, { role: "assistant", content: text }, { role: "user", content: "Matn uzilib qoldi. Aynan to'xtagan joydan davom ettiring (takrorlamang) va bo'limni to'liq jumla bilan yakunlang." }], { temperature: 0.6, max_tokens: 2500 }, uid, "assign")) {
          if (ev.t === "delta") { text += ev.v; send(ev); }
        }
      } catch { break; }
    }
    if (!text.trim() || failed && !complete(text)) { send({ t: "error", stage: "text", error: "Bu bo‘limni yozish bosqichida xato. Shu bo‘limni qayta yozdirishingiz mumkin." }); return; }
    if (body.job_id) {
      const { data: j } = await db.from("jobs").select("data").eq("id", body.job_id).eq("user_id", uid).single();
      if (j) await db.from("jobs").update({ stage: `section ${Number(j.data.sections_done ?? 0) + 1}`, data: { ...j.data, sections_done: Number(j.data.sections_done ?? 0) + 1 }, updated_at: new Date().toISOString() }).eq("id", body.job_id);
    }
    send({ t: "done", complete: complete(text) });
  });
}

// ================================================================ OVOZ
async function routeTranscribe(req: Request, uid: string) {
  // Ovoz → matn limitdan yechilmaydi (TZ-25); faqat texnik himoya: daqiqasiga 40 ta
  const { count } = await db.from("generations").select("id", { count: "exact", head: true }).eq("user_id", uid).eq("kind", "voice").gte("created_at", new Date(Date.now() - 60_000).toISOString());
  if ((count ?? 0) >= 40) return json({ error: "Juda tez. Bir oz kuting.", code: "rate_minute" }, 429);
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
  const t = withTimeout(120_000);
  try {
    const r = await fetch(`${base}/tts`, { method: "POST", signal: t.signal, headers: { "Content-Type": "application/json", "bypass-tunnel-reminder": "true" }, body: JSON.stringify({ ref_audio_url: v.audio_url, ref_text: v.ref_text, text: String(body.text ?? "").slice(0, 1500), speed: body.speed ?? 1 }) });
    if (!r.ok) throw new Error(`clone ${r.status}: ${(await r.text()).slice(0, 200)}`);
    const bytes = new Uint8Array(await r.arrayBuffer());
    await logGen({ user_id: uid, kind: "voice", provider: "colab", model: "f5-tts", status: "ok" });
    return json({ audio_base64: bytesToB64(bytes), mime: r.headers.get("content-type") ?? "audio/wav" });
  } catch (e) {
    await logGen({ user_id: uid, kind: "voice", provider: "colab", model: "f5-tts", status: "error", error: errText(e) });
    return json({ error: "Klon ovoz serveri javob bermadi. Oddiy ovoz ishlatiladi.", code: "clone_off" }, 502);
  } finally { t.done(); }
}

// ================================================================ ADMIN
async function routeHealth() {
  const s = await settings();
  const seen = new Set<string>();
  const checks: Promise<any>[] = [];
  for (const name of [...Object.keys(MODEL_NAMES), "fast"]) {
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
      const { data: adm } = await db.from("profiles").select("id").eq("role", "admin").limit(1).single();
      if (route === "clip-test") {
        const b = await req.json();
        try {
          const img = b.image_url ?? (await makeImage(adm!.id, b.keyframe ?? "Registan square in Samarkand at sunset, three madrasas with blue domes, cinematic still", b.aspect ?? "16:9", "video_asset")).url;
          const t0 = Date.now();
          const c = await generateClip(adm!.id, { prompt: b.prompt ?? "slow cinematic dolly in, birds flying, warm light", image_url: img, duration: b.duration ?? 5, aspect: b.aspect ?? "16:9" });
          return json({ ok: true, ...c, image: img, ms: Date.now() - t0 });
        } catch (e) { return json({ ok: false, error: errText(e) }); }
      }
      if (route === "models-list") {
        const out: Record<string, unknown> = {};
        await Promise.all(Object.entries(OPENAI_COMPAT).map(async ([name, p]) => {
          try {
            if (!env(p.key)) { out[name] = "kalit yo'q"; return; }
            const r = await fetch(`${baseOf(p)}/models`, { headers: { Authorization: `Bearer ${env(p.key)}`, ...(p.headers ?? {}) } });
            const d = await r.json();
            const ids = (d.data ?? d.models ?? []).map((m: any) => String(m.id ?? m.name).replace(/^models\//, ""));
            out[name] = name === "openrouter" ? ids.filter((x: string) => x.endsWith(":free")) : ids;
          } catch (e) { out[name] = errText(e).slice(0, 120); }
        }));
        return json(out);
      }
      if (route === "chat-test") {
        const b = await req.json();
        const res: unknown[] = [];
        for (const step of (b.steps ?? [])) {
          const t0 = Date.now();
          try { const r = await completeOnce(step, [{ role: "user", content: b.q ?? "O'zbekiston poytaxti qaysi shahar? Bir gap bilan o'zbekcha javob ber." }], { timeout: 40_000, max_tokens: 300 }); res.push({ step, ok: true, text: String(r.msg?.content ?? "").slice(0, 200), ms: Date.now() - t0 }); }
          catch (e) { res.push({ step, ok: false, error: errText(e).slice(0, 200), ms: Date.now() - t0 }); }
        }
        return json(res);
      }
      if (route === "key-check") {
        const out: Record<string, unknown> = {};
        try { const r = await fetch("https://openrouter.ai/api/v1/key", { headers: { Authorization: `Bearer ${env("OPENROUTER_API_KEY")}` } }); out.openrouter_key = (await r.json()).data; } catch (e) { out.openrouter_key = errText(e); }
        try { const r = await fetch("https://huggingface.co/api/whoami-v2", { headers: { Authorization: `Bearer ${env("HF_TOKEN")}` } }); const d = await r.json(); out.hf = { name: d.name, plan: d.isPro ? "PRO" : "free", type: d.type, role: d.auth?.accessToken?.role }; } catch (e) { out.hf = errText(e); }
        return json(out);
      }
      if (route === "study-test") return await routeStudy(req, adm!.id);
      if (route === "image-test") {
        const b = await req.json();
        const out: unknown[] = [];
        for (const step of (b.steps ?? [])) {
          const t0 = Date.now();
          try {
            const r = await makeImageWith(adm!.id, step, b.prompt ?? "watercolor painting of a teapot on a Samarkand rug", "1:1");
            out.push({ step, ok: true, url: r, ms: Date.now() - t0 });
          } catch (e) { out.push({ step, ok: false, error: errText(e).slice(0, 300), detail: (e as any).detail, ms: Date.now() - t0 }); }
        }
        return json(out);
      }
      if (route === "research-test") {
        const b = await req.json();
        const qp = await searchQueries(b.q, adm!.id, 3);
        const rr = await verifiedResearch({ question: b.q, queries: qp.web, wiki: qp.wiki, urls: qp.urls, lang: "uz", wanted: 10, school: !!b.school, judge: judgeFor(adm!.id) });
        (rr.debug as any).plan = qp;
        return json({ checked: rr.checked, rejected: rr.rejected, sources: rr.sources.map((x) => ({ t: x.title.slice(0, 80), u: x.url, k: x.kind })), debug: rr.debug });
      }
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
      case "video-plan": return await routeVideoPlan(req, user.id);
      case "study": return await routeStudy(req, user.id);
      case "study-explain": return await routeStudyExplain(req, user.id);
      case "render-health": return await routeRenderHealth();
      case "render-start": return await routeRenderStart(req, user.id);
      case "render-status": return await routeRenderStatus(req, user.id);
      case "video-shot": return await routeVideoShot(req, user.id);
      case "video-finish": return await routeVideoFinish(req, user.id);
      case "research-sources": return await routeResearchSources(req, user.id);
      case "assign-outline": return await routeAssignOutline(req, user.id);
      case "assign-section": return await routeAssignSection(req, user.id);
      case "assign-finish": return await routeAssignFinish(req, user.id);
      case "job-cancel": {
        const b = await req.json();
        const { data: job } = await db.from("jobs").select("*").eq("id", b.job_id).eq("user_id", user.id).single();
        if (!job) return json({ error: "Ish topilmadi" }, 404);
        if (job.kind === "video") return await routeVideoFinish(new Request(req.url, { method: "POST", body: JSON.stringify({ job_id: job.id, cancel: true }) }), user.id);
        if (job.reservation_id && !["done", "cancelled"].includes(job.status)) await release({ ok: true, id: job.reservation_id });
        await db.from("jobs").update({ status: "cancelled", stage: "cancelled", updated_at: new Date().toISOString() }).eq("id", job.id);
        return json({ ok: true });
      }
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

// AFEKS Design — yagona server funksiyasi (Supabase Edge Function, Deno)
// Barcha API kalitlar Supabase Secrets / Vault'da. Kodda hech qanday kalit yo'q.
import {
  db, env, loadSecrets, json, CORS, settings, chain, cost, getUser, profile, reserve, settle, release, limitStatus, type Reservation, logGen,
  withTimeout, errText, uploadMedia, b64ToBytes, bytesToB64, MODEL_NAMES, MODEL_MIN, MODEL_ROLE, PREMIUM, modelAllowed, normModel, OPENAI_COMPAT, baseOf, hasKey, coolDown, isCool, clearSettingsCache, type Step,
} from "./lib.ts";
import { completeChain, completeJson, completeOnce, streamChain, parseJsonLoose, type Msg } from "./llm.ts";
import { webImages } from "./webimages.ts";
import { geminiTts, geminiTtsOnce, cloneSpeak, voiceStudioProbe, pcmToWav, fishTts, wavPcm, stripCues, speakWav, shadowSpeak, saveVoiceRef, voiceRefs, REF_TEXT, type VoiceRow } from "./voice.ts";
import { webResearch, verifiedResearch, wikiSearch, searchStatus, searchProbe, type Source, type ResearchResult } from "./search.ts";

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
  const prem = PREMIUM[model];
  const res = voiceTurn ? ({ ok: true } as Reservation) : await reserve(uid, (MODEL_MIN[model] ?? 0) === 0 ? "chat" : "chat_pro", prem?.ball ?? 1, idem ? idem + ":c" : null);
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
    let finished = false, usedPremium = !prem;
    for await (const ev of streamChain(steps, [system, ...extra, ...history], { temperature, max_tokens: voice ? 500 : model === "afeks-2.5-flash" ? 1500 : (MODEL_MIN[model] ?? 0) === 0 && model !== "afeks-kod" ? 3000 : 8192 }, uid)) {
      if (ev.t === "switch") continue;
      if (ev.t === "done") {
        finished = true;
        usedPremium = !prem || (ev as any).via?.model === prem.or;
        // Premium model band bo'lib zaxira javob bersa — halollik uchun aytamiz va faqat 1 ball yechamiz
        if (prem && !usedPremium) send({ t: "note", v: `${MODEL_NAMES[model]} hozir mavjud emas (balans yoki limit) — javobni zaxira model berdi, 1 ball yechildi.` });
      }
      send(ev);
    }
    if (finished) { await settle(res, prem ? (usedPremium ? prem.ball : 1) : undefined); await settle(webRes); } else { await release(res); await release(webRes); }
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
    const ck = `img:${step.provider}|${step.model}`;
    if (!only && isCool(ck)) { errs.push(`${step.provider}: vaqtincha band (kvota)`); continue; }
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
      } else if (step.provider === "openrouter-image") {
        // OpenRouter Image API: POST /api/v1/images (model + prompt → base64 rasmlar)
        const call = (withAspect: boolean) => fetch("https://openrouter.ai/api/v1/images", { method: "POST", signal: t.signal,
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${env("OPENROUTER_API_KEY")}`, "HTTP-Referer": "https://afekis.github.io/afeks-design/", "X-Title": "AFEKS Design" },
          body: JSON.stringify({ model: step.model, prompt, n: 1, ...(withAspect ? { aspect_ratio: aspect } : {}) }) });
        let r = await call(true);
        if (r.status === 400) r = await call(false);
        if (!r.ok) throw new Error(`openrouter-image ${r.status}: ${(await r.text()).slice(0, 220)}`);
        const d = await r.json();
        const it = d.data?.[0] ?? {};
        const b64 = it.b64_json ?? it.image_base64 ?? (typeof it.url === "string" && it.url.startsWith("data:") ? it.url.split(",")[1] : null);
        if (b64) { bytes = b64ToBytes(b64); type = it.mime_type ?? "image/png"; }
        else if (it.url) { const rr = await fetch(it.url, { signal: t.signal }); bytes = new Uint8Array(await rr.arrayBuffer()); type = rr.headers.get("content-type") ?? "image/png"; }
        else throw new Error("openrouter-image: rasm qaytmadi");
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
      coolDown(ck, errText(e));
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

/** Lentali rasm: bitta g'oya atrofida bir xil uslubdagi 3–6 kadr rejasi (rasmlar keyin bittadan chiziladi). */
async function routeImageSeries(req: Request, uid: string) {
  const body = await req.json();
  const idea = String(body.prompt ?? "").trim().slice(0, 1500);
  if (!idea) return json({ error: "G‘oyani yozing" }, 400);
  const n = Math.min(Math.max(Number(body.count ?? 4), 3), 6);
  const { count } = await db.from("generations").select("id", { count: "exact", head: true }).eq("user_id", uid).eq("kind", "image_series").gte("created_at", new Date(Date.now() - 3600_000).toISOString());
  if ((count ?? 0) >= 20) return json({ error: "Bir soatda 20 tagacha lenta rejasi tuzish mumkin." }, 429);
  const r = await completeChain(await chain("fast"), [
    { role: "system", content: `You design a consistent image SERIES (story / carousel / banner set) of exactly ${n} frames. Return ONLY JSON:
{"title":"short Uzbek title","style":"one English paragraph: medium, rendering style, lighting, camera/lens, composition rules — identical for all frames","palette":"5 colors by name + hex","character":"if a recurring person/object/mascot exists: precise English visual description to keep identical in every frame, else empty","frames":[{"caption":"Uzbek caption 3-8 words","prompt":"English prompt for THIS frame only: subject, action, setting, framing; no text in image"}]}
Frames must follow a clear sequence (story beats or a coherent set), vary framing (wide / medium / close-up), keep the same style, palette and character.${body.style ? " User style preference: " + String(body.style).slice(0, 200) : ""}` },
    { role: "user", content: idea },
  ], { json: true, max_tokens: 2500, temperature: 0.7, timeout: 40_000 }, uid, "image_series");
  let P: any;
  try { P = parseJsonLoose(r.content); } catch { return json({ error: "Lenta rejasi tuzilmadi, qayta urinib ko‘ring.", retry: true }, 502); }
  const frames = (P.frames ?? []).slice(0, n).map((f: any) => ({ caption: String(f.caption ?? ""), prompt: String(f.prompt ?? "").slice(0, 600) })).filter((f: any) => f.prompt);
  if (frames.length < 3) return json({ error: "Lenta rejasi to‘liq chiqmadi, qayta urinib ko‘ring.", retry: true }, 502);
  await logGen({ user_id: uid, kind: "image_series", status: "ok", prompt: idea });
  const bible = [P.style, P.palette ? "Color palette: " + P.palette : "", P.character ? "Recurring subject (identical in every frame): " + P.character : ""].filter(Boolean).join(". ");
  return json({ title: P.title ?? "", bible, frames });
}

/** Slayd yoki video sahnasi uchun rasm — umumiy galereyaga tushmaydi. */
async function routeAssetImage(req: Request, uid: string, kind: "slide_image" | "video_asset") {
  const body = await req.json();
  if (!(await ticketOk(uid, kind === "slide_image" ? ["slides"] : ["motion"]))) return json({ error: "Avval prezentatsiya yoki video ssenariysini yarating" }, 403);
  // Bu rasmlar prezentatsiya/video ishining bir qismi (alohida limit yo'q), suiiste'moldan himoya: 40 daqiqada 60 tagacha
  const { count } = await db.from("generations").select("id", { count: "exact", head: true }).eq("user_id", uid).eq("kind", kind).gte("created_at", new Date(Date.now() - 40 * 60_000).toISOString());
  if ((count ?? 0) >= 60) return json({ error: "Bu ish uchun rasmlar soni chegarasiga yetildi." }, 429);
  // 1) Internetdan real rasm (ochiq litsenziyali) — tez va GPU kvotasiga bog'liq emas
  const q = String(body.query ?? "").trim();
  if (q && body.source !== "ai") {
    try {
      const ex = Array.isArray(body.exclude) ? body.exclude.map(String).slice(0, 40) : [];
      let found = await webImages(q, 8, ex);
      // Aniq so'rov bo'yicha topilmasa — umumiy mavzu va qisqartirilgan so'rov bilan yana izlaymiz
      const alt = String(body.alt ?? "").trim();
      if (found.length < 2 && alt && alt !== q) found = [...found, ...(await webImages(alt, 6, ex))];
      if (found.length < 2) { const short = q.split(/\s+/).slice(0, 2).join(" "); if (short !== q) found = [...found, ...(await webImages(short, 6, ex))]; }
      const until = Date.now() + 45_000;
      for (const im of found.slice(0, 10)) {
        if (Date.now() > until) break;
        try {
          const r = await fetch(im.url, { headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36", accept: "image/avif,image/webp,image/*,*/*;q=0.8", ...(im.source_url ? { referer: im.source_url } : {}) }, signal: AbortSignal.timeout(12000) });
          const ct = r.headers.get("content-type") ?? "";
          if (!r.ok || !ct.startsWith("image/")) continue;
          const bytes = new Uint8Array(await r.arrayBuffer());
          if (bytes.length < 20_000 || bytes.length > 12_000_000) continue;
          const url = await uploadMedia(uid, bytes, ct, ct.includes("png") ? "png" : ct.includes("webp") ? "webp" : "jpg", kind);
          await logGen({ user_id: uid, kind, status: "ok", provider: "web:" + im.provider, model: "search", prompt: q, result_url: url });
          return json({ url, origin: im.url, credit: { author: im.author, license: im.license, source_url: im.source_url, provider: im.provider, title: im.title } });
        } catch { /* keyingisi */ }
      }
    } catch (e) { console.warn("web images", errText(e)); }
    if (body.source === "web") return json({ error: "Bu mavzu bo‘yicha mos rasm topilmadi. Boshqa so‘z bilan qidiring yoki AI bilan chizdiring.", code: "no_image" }, 404);
  }
  // 2) Topilmasa — AI bilan chizish
  try {
    const r = await makeImage(uid, String(body.prompt ?? "abstract background").slice(0, 1500), body.aspect ?? "16:9", kind);
    return json({ url: r.url, credit: { provider: "AI", author: "AFEKS AI", license: "AI yaratgan" } });
  } catch (e) { return json({ error: errText(e).includes("kvota") ? errText(e) : "Rasm chizish bosqichida xato. Qayta urinib ko‘ring.", stage: "image", retry: true }, 502); }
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
  // Faktlar uchun internet izlanishi sukut bo'yicha yoqiq; "web" limiti tugagan bo'lsa — faktlarsiz davom etadi (to'xtamaydi)
  if (body.web !== false || body.rare) { webRes = await reserve(uid, "web", 1); if (!webRes.ok) { if (body.rare) { await release(res); return limitErr(webRes); } webRes = undefined; body.web = false; } }
  await logGen({ user_id: uid, kind: "slides", status: "ok", prompt: topic, model: MODEL_NAMES[useModel] });

  return sse(async (send) => {
    let facts = "";
    let sources: (Source & { org?: string })[] = [];
    if (body.web !== false || body.rare) {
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
1-qator: {"type":"deck","title":"...","subtitle":"...","image_query":"2-4 English keywords for the whole topic (photo search)"}
Keyin ${count} ta qator: {"type":"slide","layout":"cover|split|split-left|full|cards|stats|quote|timeline|text|closing","title":"...","subtitle":"...","bullets":["..."],"cards":[{"title":"...","text":"..."}],"stats":[{"value":"...","label":"..."}],"quote":"...","narration":"diktor matni 2-4 tabiiy gap","image_prompt":"English photo prompt that precisely matches THIS slide's content, ${body.style ?? "cinematic natural photo, soft light"}, no text","image_query":"2-5 English keywords to find a REAL photo of this slide's subject in a photo archive (e.g. 'Registan Samarkand madrasa', 'photosynthesis leaf chloroplast')","src":[1,3]}
Qoidalar: til — ${body.language ?? "o'zbek (lotin)"}. Birinchi slayd layout=cover, oxirgisi layout=closing. Layoutlarni almashtirib ishlating. Har slayd BITTA asosiy fikrga xizmat qilsin, sarlavha shu fikrni aniq aytsin. Har slaydda 2-4 qisqa band yoki 3 ta karta; to'liq gaplar, chala jumla yo'q.
"stats" maketini FAQAT manbada bor, birligi, davri va ma'nosi aniq raqamlar uchun ishlating (masalan "2023-yilda 36 mln aholi"). "90%" kabi kontekstsiz yoki manbasiz foiz, "Har yili" kabi raqam bo'lmagan qiymat stats'ga QO'YILMASIN — bunday holda "cards" ishlating.
image_prompt aniq bo'lsin: obyektlar, soni, joy/davr, uslub; formula, raqam va yozuvlarni rasmga yozdirmang.
FAKTLILIK (eng muhim qoida): cover va closing'dan boshqa HAR slaydda kamida 2 ta aniq, tekshirsa bo'ladigan fakt bo'lsin — ism, sana/yil, joy, o'lchov birligi bilan raqam, rasmiy atama, aniq misol. "Juda muhim", "katta rol o'ynaydi", "ko'plab" kabi bo'sh umumiy gaplar yozilmasin — o'rniga aniq dalil yozing.
${facts ? `Faktlarni FAQAT pastdagi manbalardan oling. Har slaydning "src" maydoniga shu slayddagi faktlar olingan manba raqamlarini yozing (masalan [1,3]); manbada yo'q raqam, sana yoki ism YOZILMASIN. Manbalar bir-biriga zid bo'lsa, ikkalasini aytib, qaysi manbadan ekanini ko'rsating.` : `Internet manbalari berilmagan: faqat umume'tirof etilgan, darsliklarda bor faktlarni yozing; shubhali raqam, aniq bo'lmagan sana yoki foizni YOZMANG ("src" bo'sh massiv bo'lsin).`}
${body.rare ? "Kam ma'lum, hayratlanarli faktlarni qo'shing — lekin faqat manbalarda bor faktlarni; to'qimang." : ""}
${body.audience ? "Auditoriya: " + String(body.audience).slice(0, 200) : ""}
${body.intake ? "Foydalanuvchining aniqlashtiruvchi javoblari (maqsad, auditoriya, qayerda taqdim etadi, nimaga urg'u berish kerak) — tuzilma, ohang va misollarni AYNAN shunga moslang:\n" + String(body.intake).slice(0, 1500) : ""}
${facts ? "\nManbalar (faktlar shu yerdan olinsin):\n" + facts : ""}`;
    let buf = "", n = 0;
    const titles: string[] = [];
    const take = (o: any) => {
      if (o?.type === "deck") send({ t: "deck", title: o.title, subtitle: o.subtitle, image_query: o.image_query });
      else if ((o?.type === "slide" || o?.layout) && n < count) { titles.push(String(o.title ?? "")); send({ t: "slide", i: n++, slide: { ...o, type: "slide" } }); }
    };
    // Matndan to'liq JSON obyektlarni ajratadi (qatorlarga bog'liq emas: model ikkita slaydni bir qatorga yozsa ham yo'qolmaydi)
    const pump = (final = false) => {
      let i = 0;
      while (i < buf.length) {
        const st = buf.indexOf("{", i);
        if (st < 0) { buf = ""; return; }
        let depth = 0, inStr = false, esc = false, end = -1;
        for (let k = st; k < buf.length; k++) {
          const c = buf[k];
          if (inStr) { if (esc) esc = false; else if (c === "\\") esc = true; else if (c === '"') inStr = false; continue; }
          if (c === '"') inStr = true; else if (c === "{") depth++; else if (c === "}") { depth--; if (depth === 0) { end = k; break; } }
        }
        if (end < 0) { buf = buf.slice(st); if (final) { try { take(parseJsonLoose(buf)); } catch { /* chala */ } buf = ""; } return; }
        try { take(JSON.parse(buf.slice(st, end + 1))); } catch { try { take(parseJsonLoose(buf.slice(st, end + 1))); } catch { /* buzuq obyekt */ } }
        i = end + 1;
      }
      buf = "";
    };
    const slideSteps = ((await chain(useModel === "afeks-2.5" ? "fast" : useModel)) as Step[]).slice().sort((a, b) => (facts ? Number(a.provider === "groq") - Number(b.provider === "groq") : 0));
    for await (const ev of streamChain(slideSteps, [{ role: "system", content: sys }, { role: "user", content: `Mavzu: ${topic}` }], { temperature: 0.7, max_tokens: 9000 }, uid, "slides")) {
      if (ev.t === "delta") { buf += ev.v; pump(); }
      else if (ev.t === "done") pump(true);
      else if (ev.t === "error") { if (!n) { await release(res); await release(webRes); } else { await settle(res); await settle(webRes); } send({ ...ev, stage: "text" }); return; }
    }
    pump(true);
    // Model kam slayd yozgan bo'lsa — qolganini davom ettirib yozdiramiz (oxirgisi closing bo'lishi uchun)
    for (let tries = 0; n > 0 && n < count && tries < 2; tries++) {
      send({ t: "status", v: `Qolgan ${count - n} ta slayd yozilmoqda…` });
      try {
        let more = "";
        for await (const ev of streamChain(slideSteps, [{ role: "system", content: sys }, { role: "user", content: `Mavzu: ${topic}\nAllaqachon yozilgan slaydlar: ${titles.map((t, k) => `${k + 1}. ${t}`).join("; ")}.\nFaqat qolgan ${count - n} ta slaydni (deck qatorisiz) xuddi shu formatda yozing; takrorlamang; oxirgisi layout=closing.` }], { temperature: 0.6, max_tokens: 6000 }, uid, "slides")) {
          if (ev.t === "delta") { buf += ev.v; more += ev.v; pump(); }
          else if (ev.t === "error") break;
        }
        pump(true);
        if (!more) break;
      } catch { break; }
    }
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
  ? `{"title":"...","theme":{"bg":"#hex (to'q)","fg":"#hex","accent":"#hex (yorqin)"},"scenes":[{"visual":"kinetic|counter|list|quote|split-words|logo|wave|chart|morph","title":"2-6 so'zli kuchli sarlavha","text":"1 qisqa gap yoki ro'yxat uchun 3 band '·' bilan","number":"faqat counter uchun: masalan 87%","chart":"faqat chart uchun va faqat foydalanuvchi bergan yoki aniq ma'lum raqamlar bo'lsa: {\\"type\\":\\"bar|line|pie\\",\\"labels\\":[\\"...\\"],\\"values\\":[1,2]}","narration":"diktor matni 1-2 gap","duration":4}]}
Bu RASMSIZ, faqat matn va grafik animatsiyali (HTML/kinetik tipografiya, Claude motion uslubida) video. Har sahnada visual turini almashtirib turing.`
  : `{"title":"...","theme":{"bg":"#hex","fg":"#hex","accent":"#hex"},"scenes":[{"title":"katta qisqa sarlavha (2-6 so'z)","text":"1 qisqa gap","narration":"diktor matni 1-2 gap","image_prompt":"English cinematic photo prompt for this scene, no text","image_query":"2-5 English keywords to find a real photo of this scene's subject","animation":"zoom-in|zoom-out|pan-left|pan-right|slide-up|split|kinetic","duration":4}]}`}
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
  const vErrs: string[] = [];
  for (const step of await chain("video")) {
    const vk = `vid:${step.provider}|${step.model}`;
    if (!o.remote_id && isCool(vk)) { vErrs.push(`${step.provider}: vaqtincha band`); continue; }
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
      coolDown(vk, errText(e));
      errors.push(`${step.provider}: ${errText(e).slice(0, 120)}`);
      await logGen({ user_id: uid, kind: "video_shot", provider: step.provider, model: step.model.split("|")[0], status: "error", prompt, error: errText(e), duration_ms: Date.now() - t0 });
    } finally { t.done(); }
  }
  const all = [...errors, ...vErrs];
  const quota = all.length > 0 && all.every((x) => /402|429|503|530|quota|kvota|band|balance|Tunnel/i.test(x));
  throw Object.assign(new Error(quota ? "Bugungi bepul GPU kvotasi tugagan (AI video xizmatlari band). Kvota kun davomida tiklanadi — hozircha motion video yasashingiz mumkin." : all.join(" · ") || "video provayderi yo'q"), { detail: all, code: quota ? "provider_quota" : "provider_error" });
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
{"title":"short Uzbek title","bible":"English: characters (age, face, hair, clothes), setting, palette, lighting, camera style — repeated in every shot","keyframe":"English prompt for the very first frame (photo-real still, aspect ${aspect})","scenes":[{"title":"Uzbek scene title","summary":"Uzbek 1 sentence","narration":"Uzbek voice-over for this scene, natural spoken language, ~20 words (fits 10 seconds)","shots":["English motion prompt for shot 1 (what moves, camera move)","English motion prompt for shot 2 continuing from shot 1"]}]}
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

const STYLES: Record<string, string> = {
  qattiq: "Qattiqqo'l ustoz: talabchan, qisqa va aniq; xatoni to'g'ridan-to'g'ri aytadi, maqtovni faqat haqiqatan yaxshi javobga beradi, yuqori standart qo'yadi.",
  dostona: "Do'stona ustoz: iliq va rag'batlantiruvchi; xatoni yumshoq, lekin aniq tuzatadi; o'quvchining harakatini qadrlaydi.",
  amaliy: "Amaliy ustoz: har bir fikrni hayotiy misol, mashq va real vazifa orqali tushuntiradi; nazariyani minimal, amaliyotni maksimal qiladi.",
};
const studyCtx = (d: any) => `Daraja: ${LEVELS[d.level] ?? LEVELS["5-9"]}. Uslub: ${STYLES[d.style] ?? STYLES.dostona} Maqsad: ${d.goal || "mavzuni yaxshi o'zlashtirish"}. Vaqt: ${d.minutes} daqiqa. Til: o'zbek (lotin), ravon adabiy til, kalka iboralarsiz.${d.intake ? `\nO'QUVCHI HAQIDA (boshlashdan oldin bergan javoblari — darsni, misollarni, test qiyinligini va tavsiyalarni AYNAN shunga moslang; muddat bo'lsa, rejani shu muddatga qarab tuzing):\n${d.intake}` : ""}`;
const ownLesson = async (id: unknown, uid: string) => (await db.from("study_lessons").select("*").eq("id", String(id ?? "")).eq("user_id", uid).single()).data;

/** 1-bosqich: ishonchli manbalarni topib o'qiydi va faqat ularga tayangan maqola yozadi. */
/** Boshlashdan oldin mavzuga qarab 2-4 ta aniqlashtiruvchi savol (Study va prezentatsiya). Limitdan yechilmaydi. */
async function routeIntake(req: Request, uid: string) {
  const b = await req.json();
  const topic = String(b.topic ?? "").trim().slice(0, 400);
  if (topic.length < 2) return json({ questions: [] });
  const mode = b.mode === "slides" ? "slides" : "study";
  const known = JSON.stringify(b.known ?? {}).slice(0, 600);
  // Mashhur imtihonlar uchun tekshirilgan tayyor savollar (AI shkalani adashtirmasin)
  if (mode === "study") {
    const when = { id: "q1", q: "Imtihonni qachon topshirmoqchisiz?", options: ["1 oy ichida", "2-3 oydan keyin", "4-6 oydan keyin", "Hali sana belgilamadim"], placeholder: "masalan: 14-mart" };
    const EX: [RegExp, any[]][] = [
      [/\bsat\b/i, [when,
        { id: "q2", q: "Hozirgi SAT balingiz qancha?", options: ["Hali sinab ko'rmaganman", "1000 dan past", "1000-1200", "1200-1400", "1400 dan yuqori"], placeholder: "masalan: 1180 (sinov testi)" },
        { id: "q3", q: "Qaysi bo'lim sizga qiyinroq?", options: ["Reading and Writing", "Math", "Ikkalasi ham"], placeholder: "masalan: Math — geometriya" },
        { id: "q4", q: "Maqsad balingiz qancha?", options: ["1200", "1300", "1400", "1500+"], placeholder: "masalan: 1450" }]],
      [/\bielts\b/i, [when,
        { id: "q2", q: "Hozirgi IELTS darajangiz qanday?", options: ["Hali sinab ko'rmaganman", "4.5 va past", "5.0-5.5", "6.0-6.5", "7.0+"], placeholder: "masalan: 5.5 (mock)" },
        { id: "q3", q: "Qaysi bo'lim sizga qiyinroq?", options: ["Listening", "Reading", "Writing", "Speaking"], placeholder: "masalan: Writing Task 2" },
        { id: "q4", q: "Maqsad balingiz qancha?", options: ["6.0", "6.5", "7.0", "7.5+"], placeholder: "masalan: 7.0" }]],
      [/\bcefr\b|multilevel/i, [when,
        { id: "q2", q: "Hozirgi darajangiz qanday?", options: ["Hali sinab ko'rmaganman", "A2", "B1", "B2", "C1"], placeholder: "masalan: B1" },
        { id: "q3", q: "Qaysi ko'nikma sizga qiyinroq?", options: ["Listening", "Reading", "Writing", "Speaking"], placeholder: "masalan: Speaking" },
        { id: "q4", q: "Qaysi darajani olmoqchisiz?", options: ["B1", "B2", "C1"], placeholder: "masalan: B2" }]],
      [/milliy sertifikat|\bdtm\b|abituriyent|oliygoh|\botm\b/i, [when,
        { id: "q2", q: "Hozirgi bilim darajangiz qanday?", options: ["Endi boshlayapman", "Asoslarini bilaman", "Sinov testlarida 50-70%", "Sinov testlarida 70%+"], placeholder: "masalan: matematikadan 60%" },
        { id: "q3", q: "Qaysi fan yoki bo'lim qiyinroq?", options: ["Matematika", "Fizika", "Ona tili", "Tarix", "Ingliz tili"], placeholder: "masalan: fizika — mexanika" },
        { id: "q4", q: "Maqsadingiz nima?", options: ["Grant", "Kontrakt", "A+ sertifikat", "Shunchaki o'tish"], placeholder: "masalan: TATU, grant" }]],
    ];
    for (const [re, qs] of EX) if (re.test(topic)) return json({ questions: qs });
  }
  const task = mode === "study"
    ? `O'quvchi "${topic}" mavzusini o'rganmoqchi. Shaxsiy dars tuzishdan oldin unga 2-4 ta QISQA savol bering — faqat shu mavzu uchun muhim bo'lganlarini. Mavzu imtihon bo'lsa (SAT, IELTS, CEFR, DTM, milliy sertifikat, olimpiada...) — AYNAN shu 4 ta savol shu tartibda: 1) qachon topshirmoqchisiz (muddat), 2) hozirgi balingiz/darajangiz (variantlar ichida "Hali sinab ko'rmaganman" ham bo'lsin), 3) qaysi bo'lim qiyin, 4) maqsad balingiz. Maktab mavzusi bo'lsa: nimani allaqachon biladi, nima qiyin, nima uchun kerak (nazorat, olimpiada, qiziqish). Dasturlash/til bo'lsa: hozirgi darajasi va nimaga qo'llamoqchi.`
    : `Foydalanuvchi "${topic}" mavzusida prezentatsiya yaratmoqchi. Yaratishdan oldin 2-4 ta QISQA savol bering — faqat natijani sezilarli yaxshilaydiganlarini: kim uchun (auditoriya), qayerda/nima maqsadda (dars, himoya, investor, konferensiya), nimaga urg'u berish kerak, kerakli bo'limlar yoki misollar (masalan o'z kompaniyasi, mintaqa, davr).`;
  try {
    const r = await completeJson(await studySteps(true), [
      { role: "system", content: `${task}
Allaqachon ma'lum (bularni QAYTA so'ramang): ${known}
MAJBURIY: savollardan biri foydalanuvchining HOZIRGI bilimi/darajasini qisqa aniqlasin${mode === "study" ? " (imtihon bo'lsa — hozirgi bali yoki sinov natijasi)" : " (auditoriyaning mavzuni qanchalik bilishi)"}; muddat ahamiyatli bo'lsa — qachonligini so'rang. Foydalanuvchiga to'g'ridan-to'g'ri "siz" deb murojaat qiling ("topshirmoqchisiz", "bilasiz").
FAQAT JSON: {"questions":[{"id":"q1","q":"savol (o'zbek lotin, 4-12 so'z, sen emas siz)","options":["2-5 ta qisqa tayyor javob varianti"],"placeholder":"o'z javobi uchun misol"}]}
Savollar mantiqiy ketma-ketlikda bo'lsin (avval umumiy, keyin aniq). Variantlar — foydalanuvchi bir bosishda tanlaydigan TO'LIQ, tabiiy javoblar (masalan "To'g'ri burchakli uchburchakni bilaman", "Formulani bilaman, masalada qiynalaman"), bitta so'zli yoki chala so'z emas; imlo xatosiz. Variantlar FAKTGA TO'G'RI bo'lsin: imtihonning haqiqiy ball shkalasi va bo'limlaridan chiqmang (masalan SAT 2024-yildan raqamli: 400-1600 ball, faqat ikki bo'lim — "Reading and Writing" va "Math" (kalkulyatorsiz bo'lim yo'q); IELTS 0-9, bo'limlari Listening, Reading, Writing, Speaking), bir-birini takrorlamasin, kesishmasin. Variantlar real va mavzuga xos bo'lsin (masalan SAT uchun "1 oy ichida", "3 oydan keyin"; ball: "1000 dan past", "1000-1200"...).` },
      { role: "user", content: topic },
    ], { json: true, max_tokens: 700, temperature: 0.4, timeout: 20_000 }, uid, "intake", (j) => Array.isArray(j.questions) && j.questions.length > 0);
    const qs = r.json.questions.slice(0, 4).map((x: any, i: number) => ({ id: String(x.id ?? "q" + (i + 1)), q: String(x.q ?? "").slice(0, 160), options: (Array.isArray(x.options) ? x.options : []).slice(0, 5).map((o: unknown) => String(o).slice(0, 60)), placeholder: String(x.placeholder ?? "").slice(0, 80) })).filter((x: any) => x.q);
    for (const x of qs) { x.q = x.q.charAt(0).toUpperCase() + x.q.slice(1); if (!/[?？]$/.test(x.q)) x.q += "?"; x.options = [...new Set(x.options.filter((o: string) => o.trim()))]; }
    return json({ questions: qs });
  } catch { return json({ questions: [] }); }
}

/** Study uchun uzun JSON yozadigan modellar: avval kuchli zanjir, keyin oddiy va tezkor zanjir (takrorlarsiz). */
async function studySteps(strong: boolean) {
  const seen = new Set<string>(), out: any[] = [];
  for (const n of [strong ? "afeks-3.1-pro" : "afeks-2.5", "afeks-2.5", "afeks-3.1-pro", "fast"]) {
    for (const x of await chain(n)) { const k = x.provider + "|" + x.model; if (!seen.has(k)) { seen.add(k); out.push(x); } }
  }
  return out;
}

/** Mavzu/javoblar imtihonga oidmi — rasmiy sayt va qo'shimcha izlash so'rovlari bilan. */
const EXAMS: [RegExp, string, string][] = [
  [/\bsat\b/i, "SAT", "satsuite.collegeboard.org"], [/\bielts\b/i, "IELTS", "ielts.org"], [/\btoefl\b/i, "TOEFL iBT", "ets.org"],
  [/\bcefr\b|multilevel/i, "CEFR Multilevel (O'zbekiston)", "uzbmb.uz"], [/milliy sertifikat/i, "Milliy sertifikat (O'zbekiston)", "uzbmb.uz"],
  [/\bdtm\b|abituriyent|oliygoh|\botm\b/i, "OTMga kirish test sinovlari (BMBA)", "uzbmb.uz"], [/\bhsk\b/i, "HSK", "chinesetest.cn"],
  [/\bgre\b/i, "GRE", "ets.org"], [/\bgmat\b/i, "GMAT", "mba.com"], [/\bduolingo english/i, "Duolingo English Test", "englishtest.duolingo.com"],
  [/\btopik\b/i, "TOPIK", "topik.go.kr"], [/\bjlpt\b/i, "JLPT", "jlpt.jp"], [/\bact\b/i, "ACT", "act.org"],
];
function examOf(topic: string, intake = "") {
  for (const [re, name, site] of EXAMS) if (re.test(topic) || re.test(intake)) return { name, site };
  return /imtihon|exam|olimpiada|test sinov/i.test(topic) ? { name: topic, site: "" } : null;
}

async function routeStudy(req: Request, uid: string) {
  const body = await req.json();
  const topic = String(body.topic ?? "").trim().slice(0, 300);
  if (topic.length < 3) return json({ error: "Mavzuni yozing (kamida 3 harf)." }, 400);
  const d = {
    v: 2, topic, level: LEVELS[body.level] ? String(body.level) : "5-9",
    style: STYLES[body.style] ? String(body.style) : "dostona",
    goal: String(body.goal ?? "").slice(0, 160), minutes: Math.min(Math.max(Number(body.minutes) || 45, 10), 120),
  } as any;
  const notes = String(body.notes ?? "").slice(0, 6000);
  d.intake = String(body.intake ?? "").slice(0, 1500);
  const res = await reserve(uid, "study", 1, body.idem ? String(body.idem).slice(0, 80) : null);
  if (!res.ok) return limitErr(res);
  try {
    const pr = await profile(uid);
    const strong = modelAllowed("afeks-3.1-pro", pr.plan, pr.role);
    const school = ["1-4", "5-9", "10-11"].includes(d.level);
    const qp = await searchQueries(topic, uid, 3);
    const ex = examOf(topic, d.intake);
    if (ex) {
      d.exam = ex;
      // Imtihon haqida rasmiy ma'lumot birinchi navbatda: tuzilishi, vaqt, ball, ro'yxatdan o'tish
      qp.web = [`${ex.name} test format sections timing scoring${ex.site ? " site:" + ex.site : ""}`, `${ex.name} exam structure number of questions score range`, `${ex.name} registration dates fee`, ...qp.web].slice(0, 6);
    }
    const rr: ResearchResult = await verifiedResearch({ question: ex ? `${ex.name}: imtihon tuzilishi, baholash va tayyorlanish — ${topic}` : topic, queries: qp.web, wiki: qp.wiki, urls: qp.urls, lang: "uz", wanted: ex ? 8 : 6, school, judge: judgeFor(uid) });
    const src = rr.sources.slice(0, ex ? 8 : 6);
    const words = Math.round(Math.min(ex ? 1700 : 1300, Math.max(ex ? 700 : 350, d.minutes * 18)));
    const r = await completeJson(await studySteps(strong), [
      { role: "system", content: `Siz tajribali o'qituvchi va ilmiy muharrirsiz. ${studyCtx(d)}
Mavzu bo'yicha tushunarli o'quv maqolasi yozing (~${words} so'z). FAQAT JSON qaytaring:
{"title":"...","intro":"1-2 gapli kirish","sections":[{"heading":"...","body":"markdown matn"}],"key_terms":[{"term":"...","def":"...","cite":[1]}],"formulas":[{"formula":"...","meaning":"...","cite":[1]}],"examples":["hayotiy misol 1","..."],"unverified":["manbada tasdiqlanmagan, lekin aytilgan fikr"]}
QAT'IY QOIDALAR:
- Har bir muhim fakt, raqam, sana yoki ta'rifdan keyin manba raqamini [n] ko'rinishida qo'ying — faqat quyidagi manbalarda AYNAN bor bo'lsa.
- Manbalarda yo'q, lekin mavzuni tushuntirish uchun zarur bo'lgan fikr bo'lsa, uning oxiriga "(Manbada aniq tasdiqlanmadi)" deb yozing va "unverified" ro'yxatiga ham qo'shing. Raqam yoki sanani taxmin qilmang.
- 3-5 bo'lim; asosiy tushunchalar, qoida/formulalar (bo'lsa) va kamida 2 ta hayotiy misol bo'lsin.
- formulas — faqat mavzuda haqiqatan formula/qoida bo'lsa, aks holda bo'sh massiv.${ex ? `
- BU IMTIHON MAVZUSI (${ex.name}). BIRINCHI bo'lim "Imtihon haqida: tuzilishi va baholash" bo'lsin — bo'limlar (nomi, savollar soni, vaqti), umumiy davomiylik, ball shkalasi va har bo'lim balli, qanday hisoblanishi, (manbada bo'lsa) ro'yxatdan o'tish, narx, sanalar, ruxsat etilgan narsalar (kalkulyator va h.k.). Har raqam [n] bilan; manbada yo'q raqamni YOZMANG. Imtihon formati yaqinda o'zgargan bo'lsa (masalan raqamli formatga o'tish), eng yangisini yozing.
- IKKINCHI bo'lim "Sizga mos tayyorlanish strategiyasi" — o'quvchining javoblaridagi muddat, hozirgi ball va maqsadga qarab aniq reja (haftasiga necha soat, qaysi bo'limga urg'u).
- Qolgan bo'limlar — o'quvchi qiyin deb aytgan bo'lim bo'yicha chuqur, misollar bilan.` : ""}
${src.length ? "\nMANBALAR (o'qilgan va mavzuga mosligi tekshirilgan):\n" + sourcesBlock(src as Source[], 1600) : "\nISHONCHLI MANBA TOPILMADI: hech qanday [n] havola qo'ymang; umumiy bilimga asoslangan har bir muhim faktni \"(Manbada aniq tasdiqlanmadi)\" deb belgilang."}${notes ? "\n\nO'quvchining konspekti/TZ (shunga ham tayaning):\n" + notes : ""}` },
      { role: "user", content: `Mavzu: ${topic}` },
    ], { json: true, max_tokens: 7000, temperature: 0.4, timeout: 90_000 }, uid, "study", (j) => Array.isArray(j.sections) && j.sections.length > 0);
    const A = r.json;
    if (!Array.isArray(A.sections) || !A.sections.length) throw new Error("maqola bo'sh chiqdi");
    d.article = A;
    d.sources = src.map((x: any, i: number) => ({ n: i + 1, title: x.title, url: x.url, org: x.org ?? null, date: x.date ?? null }));
    d.research = { checked: rr.checked, wanted: 6, found: src.length };
    const { data: row, error } = await db.from("study_lessons").insert({ user_id: uid, topic, level: d.level, data: d, progress: { stage: 1 } }).select("id").single();
    if (error) throw new Error(error.message);
    await settle(res, 1);
    await logGen({ user_id: uid, kind: "study", status: "ok", prompt: topic, model: strong ? "afeks-3.1-pro" : "afeks-2.5" });
    return json({ id: row.id, data: d });
  } catch (e) {
    await release(res);
    await logGen({ user_id: uid, kind: "study", status: "error", prompt: topic, error: errText(e) });
    return json({ error: "Maqola tayyorlanmadi. Bir ozdan keyin qayta urinib ko'ring.", stage: "study" }, 502);
  }
}

const SCENE_TYPES = ["intro", "concept", "formula", "flow", "cycle", "compare", "timeline", "example", "quiz", "summary", "steps", "chart", "diagram"];
/** 2-bosqich: maqola asosida video dars ssenariysi + kurator savollari + 4 ta test (javoblar serverda yashirin). */

/** Study diktori: butun dars ovozi bir necha bo'lakda (har bo'lak ≤ ~110 so'z) yaratiladi, bitta WAV qilib saqlanadi.
 *  Har sahna davomiyligi haqiqiy ovoz uzunligidan hisoblanadi — video ovozdan orqada qolmaydi. Qayta ko'rishda keshdan. */
async function routeStudyVoice(req: Request, uid: string) {
  const body = await req.json();
  const row = await ownLesson(body.id, uid);
  if (!row?.data?.video) return json({ error: "Video dars hali tayyor emas" }, 404);
  const d = row.data;
  // Diktor: tayyor ovoz (Kore, Charon…) yoki foydalanuvchining o'z klon ovozi
  let voice = String(body.voice ?? "Kore").slice(0, 60);
  let clone: VoiceRow | null = null;
  if (voice.startsWith("clone:")) {
    const { data: v } = await db.from("voices").select("id,name,audio_url,ref_text,ext").eq("id", voice.slice(6)).eq("user_id", uid).maybeSingle();
    if (v) clone = v as VoiceRow; else voice = "Kore";
  }
  if (!body.again && d.narration?.url && d.narration.voice === voice && d.narration.n === d.video.scenes.length) return json(d.narration);
  const scenes: any[] = d.video.scenes;
  const texts = scenes.map((s) => String(s.narration || s.text || s.title || "").replace(/\s+/g, " ").trim());
  const words = texts.map((t) => Math.max(1, t.split(" ").filter(Boolean).length));
  // bo'laklarga ajratish
  const chunks: number[][] = [];
  let cur: number[] = [], cw = 0;
  texts.forEach((_, i) => { if (cur.length && (cw + words[i] > 170 || cur.length >= 4)) { chunks.push(cur); cur = []; cw = 0; } cur.push(i); cw += words[i]; });
  if (cur.length) chunks.push(cur);
  const models = ((await chain("tts")) as Step[]).map((x) => x.model).filter((m) => !isCool("tts:" + m));
  if (!models.length && !env("FISH_API_KEY")) return json({ error: "AI ovoz limiti hozircha tugagan.", code: "tts_off" }, 503);
  const res = await reserve(uid, "voice", 1, `study-voice:${row.id}:${voice}:${body.again ? Date.now() : ""}`);
  if (!res.ok) return limitErr(res);
  const pcms: Uint8Array[] = [];
  const durs = new Array(scenes.length).fill(0);
  const RATE = 24000, GAP = Math.round(RATE * 0.35) * 2; // sahnalar orasida 0.35 s sukunat
  const engines = new Set<string>();
  const deadline = Date.now() + 125_000;
  try {
    const items: { ch: number[]; tagged: string; a: any }[] = [];
    for (const ch of chunks) {
      if (Date.now() > deadline) throw new Error("vaqt tugadi");
      const text = ch.map((i) => texts[i]).join("\n\n");
      const em = await emotionize(text, uid, "friendly teacher explaining a lesson");
      const a = await speakWav(voice, text, { models, clone, tagged: em.tagged, style: `Say clearly and warmly, like a friendly teacher, at a natural steady pace. ${em.style}`.trim() });
      items.push({ ch, tagged: em.tagged, a });
    }
    // Bitta dars — bitta ovoz: Gemini limiti dars o'rtasida tugab, bo'laklar aralashib qolsa, hammasi shu ovozning Fish namunasi bilan qayta yoziladi
    if (!clone && new Set(items.map((x) => x.a.engine)).size > 1) {
      await Promise.all(items.filter((x) => x.a.engine !== "fish").map(async (x) => { try { const sh = await shadowSpeak(voice, x.tagged, "wav"); if (sh) x.a = sh; } catch { /* aralash qoladi */ } }));
    }
    for (const { ch, a } of items) {
      engines.add(a.engine);
      const w = wavPcm(a.bytes);
      if (w.rate !== RATE) throw new Error(`kutilmagan chastota ${w.rate}`);
      const pcm = w.pcm; // 24 kHz, 16-bit, mono
      const sec = pcm.length / (RATE * 2);
      const tw = ch.reduce((x, i) => x + words[i], 0);
      ch.forEach((i) => { durs[i] = sec * (words[i] / tw); });
      durs[ch[ch.length - 1]] += GAP / (RATE * 2);   // bo'lak oxiridagi qisqa sukunat oxirgi sahnaga qo'shiladi
      pcms.push(pcm, new Uint8Array(GAP));
    }
    const total = pcms.reduce((x, p) => x + p.length, 0);
    const all = new Uint8Array(total); let off = 0; for (const p of pcms) { all.set(p, off); off += p.length; }
    const wav = pcmToWav(all, RATE);
    const url = await uploadMedia(uid, wav, "audio/wav", "wav", "study-voice");
    const narration = { url, voice, label: clone?.name ?? voice, engine: [...engines].join("+"), n: scenes.length, durations: durs.map((x) => Math.round(x * 100) / 100) };
    d.narration = narration;
    await db.from("study_lessons").update({ data: d, updated_at: new Date().toISOString() }).eq("id", row.id);
    await settle(res);
    return json(narration);
  } catch (e) {
    await release(res);
    const m = errText(e);
    await logGen({ user_id: uid, kind: "voice", provider: "gemini", model: "study-voice", status: "error", error: m });
    return json({ error: (e as any).code === "tts_off" || /429|quota/i.test(m) ? "AI ovoz limiti hozircha tugagan — brauzer ovozi bilan davom etish mumkin." : "Diktor ovozi tayyorlanmadi: " + m.slice(0, 120), code: "tts_off" }, 503);
  }
}


/** Imtihon (yoki maqsad) kunigacha o'quv reja: 3 haftagacha — kunma-kun, undan uzoq — haftama-hafta. Dars ichida saqlanadi. */
async function routeStudyPlan(req: Request, uid: string) {
  const body = await req.json();
  const row = await ownLesson(body.id, uid);
  if (!row) return json({ error: "Dars topilmadi" }, 404);
  const d = row.data;
  if (d.plan && !body.again) return json({ plan: d.plan });
  const today = new Date().toISOString().slice(0, 10);
  const date = String(body.date ?? "").match(/^\d{4}-\d{2}-\d{2}$/) ? String(body.date) : "";
  const examInfo = (d.article?.sections ?? []).slice(0, 2).map((x: any) => `## ${x.heading}\n${x.body}`).join("\n\n").slice(0, 3500);
  try {
    const r = await completeJson(await studySteps(false), [
      { role: "system", content: `Siz tajribali repetitor va o'quv rejalashtiruvchisiz. Bugun: ${today}. ${studyCtx(d)}
${date ? `Imtihon (maqsad) sanasi: ${date}.` : "Imtihon sanasini o'quvchining javoblaridan aniqlang (masalan \"2-3 oydan keyin\" → bugundan 75 kun; \"1 oy ichida\" → 28 kun; aniq sana bo'lsa — o'sha). Aniqlab bo'lmasa — 8 hafta."}
${examInfo ? "Imtihon haqida (maqoladan):\n" + examInfo : ""}
FAQAT JSON: {"exam_date":"YYYY-MM-DD","days_left":45,"mode":"daily|weekly","summary":"1-2 gapli umumiy strategiya","items":[{"date":"YYYY-MM-DD (weekly'da hafta boshlanishi)","title":"o'sha kun/hafta mavzusi (Study darsi uchun aniq mavzu nomi, 3-8 so'z)","tasks":["aniq vazifa (masalan: 20 ta Math savol, 2 ta Reading passage, 1 ta to'liq mock test)"],"minutes":60,"type":"dars|mashq|mock|takrorlash|dam"}]}
QOIDALAR: days_left ≤ 21 → mode=daily, har kun uchun item (oxirgi kun — yengil takrorlash); aks holda mode=weekly, har hafta uchun item (≤ 26). Har 1-2 haftada mock test; oxirgi hafta — takrorlash va to'liq mock. O'quvchi qiyin deb aytgan bo'limga ko'proq vaqt. Vazifalar o'lchanadigan bo'lsin (son, vaqt). minutes — o'quvchining kunlik vaqtiga mos.` },
      { role: "user", content: `Mavzu: ${d.topic}` },
    ], { json: true, max_tokens: 6000, temperature: 0.4, timeout: 80_000 }, uid, "study", (j) => Array.isArray(j.items) && j.items.length >= 2);
    const P = r.json;
    const plan = {
      exam_date: String(P.exam_date ?? date ?? "").slice(0, 10), days_left: Number(P.days_left) || null, mode: P.mode === "daily" ? "daily" : "weekly",
      summary: String(P.summary ?? "").slice(0, 400),
      items: (P.items ?? []).slice(0, 60).map((x: any) => ({ date: String(x.date ?? "").slice(0, 10), title: String(x.title ?? "").slice(0, 90), tasks: (Array.isArray(x.tasks) ? x.tasks : []).slice(0, 5).map((t: any) => String(t).slice(0, 160)), minutes: Math.min(300, Math.max(10, Number(x.minutes) || 45)), type: String(x.type ?? "dars").slice(0, 20) })),
      created: today,
    };
    // Sanalarni model emas, biz hisoblaymiz: bugundan boshlab kunma-kun yoki haftama-hafta (o'tgan sana chiqmasin)
    const step = plan.mode === "daily" ? 1 : 7, t0 = new Date(today + "T00:00:00Z");
    plan.items.forEach((it: any, k: number) => { it.date = new Date(t0.getTime() + k * step * 86400000).toISOString().slice(0, 10); });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(plan.exam_date) || plan.exam_date < today) plan.exam_date = new Date(t0.getTime() + plan.items.length * step * 86400000).toISOString().slice(0, 10);
    plan.days_left = Math.round((new Date(plan.exam_date + "T00:00:00Z").getTime() - t0.getTime()) / 86400000);
    d.plan = plan;
    await db.from("study_lessons").update({ data: d, updated_at: new Date().toISOString() }).eq("id", row.id);
    return json({ plan });
  } catch (e) {
    await logGen({ user_id: uid, kind: "study", status: "error", prompt: "plan: " + d.topic, error: errText(e) });
    return json({ error: "Reja tuzilmadi — bir daqiqadan keyin qayta urinib ko'ring.", retry: true }, 502);
  }
}


/** Speaking mashqi: AI imtihonchi (IELTS/TOEFL/CEFR uslubida) savol beradi, o'quvchi gapiradi (matnga aylantirilgan javob keladi),
 *  har javobga qisqa izoh, oxirida ball va batafsil tahlil. Javob uzunligi va tezligi (so'z/daqiqa) ham hisobga olinadi. */
async function routeStudySpeaking(req: Request, uid: string) {
  const b = await req.json();
  const row = await ownLesson(b.id, uid);
  if (!row) return json({ error: "Dars topilmadi" }, 404);
  const d = row.data;
  const exam = d.exam?.name ?? (/ielts/i.test(d.topic) ? "IELTS" : /toefl/i.test(d.topic) ? "TOEFL" : /cefr|multilevel/i.test(d.topic) ? "CEFR Multilevel" : "IELTS");
  const hist = (Array.isArray(b.history) ? b.history : []).slice(-14).map((x: any) => ({ q: String(x.q ?? "").slice(0, 500), a: String(x.a ?? "").slice(0, 2500), sec: Math.max(1, Number(x.sec) || 0) }));
  const finish = !!b.finish || hist.length >= 11;
  const fmt = exam.startsWith("IELTS") ? "IELTS Speaking: Part 1 (4-5 short questions on familiar topics: home, work/study, hobbies), Part 2 (one cue card: 'Describe a ...' with 3-4 bullet points; candidate speaks 1-2 minutes), Part 3 (4-5 deeper discussion questions linked to Part 2 topic). Band 0-9 by Fluency & Coherence, Lexical Resource, Grammatical Range & Accuracy, Pronunciation."
    : exam.startsWith("TOEFL") ? "TOEFL iBT Speaking: 1 independent task (state and support an opinion, 45 s) then integrated-style questions; score 0-4 per task, total 0-30."
    : "CEFR Multilevel (Uzbekistan) Speaking: Part 1 short personal questions, Part 1.2 picture comparison, Part 2 long turn about a topic, Part 3 argument (pros/cons); level A1-C1 and score.";
  const transcript = hist.map((x: any, i: number) => `Q${i + 1}: ${x.q}\nA${i + 1} (${x.sec}s, ${Math.round(x.a.split(/\s+/).filter(Boolean).length / (x.sec / 60))} wpm): ${x.a || "(jim qoldi)"}`).join("\n\n");
  try {
    if (!finish) {
      const r = await completeJson(await studySteps(false), [
        { role: "system", content: `You are a certified ${exam} speaking examiner running a realistic mock test. Format: ${fmt}
Ask exactly ONE next question following the official order (move to the next part when the current part has enough answers). Keep it natural; refer to the candidate's previous answer when appropriate. If the last answer was very short, you may ask a short follow-up ("Why?").
Also give brief feedback on the LAST answer in UZBEK (1-2 sentences: one strength, one concrete fix — e.g. a better word/phrase or grammar correction quoting their words).
Return ONLY JSON: {"part":"Part 1|Part 2|Part 3|...","question":"English question (for Part 2 include the full cue card with bullet points separated by \\n)","prep_seconds":0,"speak_seconds":40,"feedback_uz":"... or empty for the first question"}` },
        { role: "user", content: transcript || "(Start the test: greet briefly and ask the first question.)" },
      ], { json: true, max_tokens: 700, temperature: 0.6, timeout: 30_000 }, uid, "study", (j) => typeof j.question === "string" && j.question.length > 3);
      const j = r.json;
      return json({ part: String(j.part ?? ""), question: String(j.question), prep_seconds: Math.min(60, Number(j.prep_seconds) || 0), speak_seconds: Math.min(120, Math.max(20, Number(j.speak_seconds) || 40)), feedback: String(j.feedback_uz ?? "") });
    }
    const r = await completeJson(await studySteps(true), [
      { role: "system", content: `You are a senior ${exam} speaking examiner. Format & criteria: ${fmt}
Score this mock test fairly and strictly from the transcript (speech-to-text; ignore punctuation/capitalisation errors caused by transcription; pronunciation can only be estimated — say so). Use answer length and words-per-minute for fluency (natural ≈ 110-160 wpm; very short answers lower Fluency & Coherence).
Return ONLY JSON, explanations in UZBEK:
{"score":"6.5 (IELTS band) | 22/30 | B2","criteria":[{"name":"Fluency and Coherence","score":"6","comment_uz":"..."},{"name":"Lexical Resource","score":"6.5","comment_uz":"..."},{"name":"Grammatical Range and Accuracy","score":"6","comment_uz":"..."},{"name":"Pronunciation (taxminiy)","score":"6","comment_uz":"..."}],"strengths_uz":["..."],"mistakes":[{"said":"candidate's exact words","better":"corrected/better version","why_uz":"..."}],"better_answer":{"question":"one of the questions","answer":"a model band-higher answer in English (80-120 words)"},"next_steps_uz":["aniq mashq: ..."]}` },
      { role: "user", content: transcript || "(empty)" },
    ], { json: true, max_tokens: 3000, temperature: 0.3, timeout: 60_000 }, uid, "study", (j) => !!j.score && Array.isArray(j.criteria));
    const R = r.json;
    const prog = row.progress ?? {};
    const tries = [...(prog.speaking ?? []), { at: new Date().toISOString(), score: String(R.score).slice(0, 40), n: hist.length }].slice(-20);
    await db.from("study_lessons").update({ progress: { ...prog, speaking: tries } }).eq("id", row.id);
    return json({ result: R, history: tries });
  } catch (e) {
    await logGen({ user_id: uid, kind: "study", status: "error", prompt: "speaking", error: errText(e) });
    return json({ error: "Imtihonchi hozir javob bermadi — qayta urinib ko'ring.", retry: true }, 502);
  }
}

async function routeStudyBuild(req: Request, uid: string) {
  const body = await req.json();
  const row = await ownLesson(body.id, uid);
  if (!row) return json({ error: "Dars topilmadi" }, 404);
  const d = row.data;
  if (d.video && d.curator && d.test) return json({ data: d });
  const tStart = Date.now();
  const secs = Math.min(330, Math.max(180, Math.round(d.minutes * 5)));   // 3–5,5 daqiqalik video dars
  const art = [d.article.title, d.article.intro, ...d.article.sections.map((x: any) => `## ${x.heading}\n${x.body}`), "Formulalar: " + JSON.stringify(d.article.formulas ?? []), "Misollar: " + (d.article.examples ?? []).join(" | ")].join("\n\n").slice(0, 6500);
  let r: any;
  try {
  r = await completeJson(await studySteps(true), [
    { role: "system", content: `Siz o'quv video rejissyori va metodistsiz. ${studyCtx(d)}
Quyidagi maqola asosida FAQAT JSON qaytaring:
{"video":{"title":"...","scenes":[{"type":"intro|concept|formula|flow|cycle|compare|timeline|example|steps|chart|diagram|quiz|summary","title":"2-7 so'z","text":"1-2 qisqa gap","items":["2-6 so'zli band (steps: yechim qatori; chart: \"Nomi: 42 birlik\")"],"formula":"faqat formula sahnasida","left":"compare chap ustun","right":"compare o'ng ustun","pairs":[["chap","o'ng"]],"answer":"faqat quiz: qisqa javob","narration":"diktor matni","duration":8,"source":"[n] faqat maqoladagi manba bo'lsa","broll":"English prompt for a short realistic AI video clip illustrating this scene, no text (faqat intro va example sahnalarida)"}]},
"curator":{"questions":["chuqur savol 1 (nega/qanday — yodlab emas, tushunib javob beriladigan)","chuqur savol 2 (bog'liqlik yoki qo'llash)"],"explain_task":"mavzuni o'z so'zlaringiz bilan 3-6 gapda tushuntirish topshirig'i (nimalarni qamrab olish kerakligini ayting)"},
"test":[{"type":"oddiy","q":"...","options":["A","B","C","D"],"answer":0,"why":"nega to'g'ri, boshqalari nega xato"},{"type":"vaziyatli","q":"real vaziyat tasviri + savol","options":[...],"answer":2,"why":"..."},{"type":"xato_topish","q":"Quyidagi fikr/yechimdagi xatoni toping: ...","options":[...],"answer":1,"why":"..."},{"type":"oddiy|vaziyatli|xato_topish","q":"...","options":[...],"answer":3,"why":"..."}]}
VIDEO QOIDALARI: umumiy ~${secs} soniya (3–5 daqiqa), 12-16 sahna. Video maqolaning hammasini qisqa-qisqa aytib chiqmasin — BITTA ENG MUHIM, aniq tushunchani tanlang (${d.intake ? "o'quvchining javoblaridagi zaif joyi va maqsadiga qarab" : "mavzuning yadrosi"}) va uni boshidan oxirigacha chuqur, bosqichma-bosqich tushuntiring:
1) intro — nima o'rganamiz va nega kerak; 2) concept/diagram — tushunchaning mohiyati va bog'liq g'oyalar; 3) formula yoki flow — qoida/algoritm; 4) steps — KAMIDA BITTA to'liq ishlangan misol: items = yechim qatorlari (4-7 ta, har biri bitta amal), answer = yakuniy javob; 5) yana bitta steps yoki example — boshqa turdagi misol; 6) compare — ko'p uchraydigan xato va to'g'risi (pairs: ["Xato: ...","To'g'ri: ..."]); 7) chart — agar maqolada raqamlar bo'lsa (items: "Nomi: son birlik"); 8) quiz — 1-2 ta; 9) summary — 3-4 xulosa.
Vizual xilma-xil bo'lsin: ketma-ket ikki sahna bir xil type bo'lmasin; kamida 6 xil type ishlating; diagram'da text = markaziy tushuncha, items = 4-6 bog'liq g'oya.
DIKTOR MATNI — darsning asosiy qismi: har sahnada 3-5 to'liq gap (25-55 so'z), AYNAN ekrandagi narsani tushuntiradi ("ekranda ko'rib turganingizdek…", steps'da har qatorni nima uchun shunday qilganimizni aytadi), o'quvchiga "siz" deb murojaat qiladi; jami ~${Math.round(secs * 2.2)} so'z. Ravon o'zbekcha, formulani so'z bilan o'qing ("a kvadrat qo'shuv b kvadrat"), qisqartmalar so'z bilan.
summary sahnasida items — 3-4 ta asosiy xulosa.
TEST: aynan 4 ta savol; kamida bittadan oddiy, vaziyatli va xato_topish; to'g'ri javob o'rni har xil bo'lsin; faqat maqoladagi bilimga tayaning.` },
    { role: "user", content: art },
  ], { json: true, max_tokens: 9500, temperature: 0.5, timeout: 90_000 }, uid, "study",
    (j) => (j.video?.scenes?.length ?? 0) >= 3 && (j.test?.length ?? 0) >= 4 && (j.curator?.questions?.length ?? 0) >= 2);
  } catch (e) {
    await logGen({ user_id: uid, kind: "study", status: "error", prompt: d.topic, error: errText(e) });
    return json({ error: "Video ssenariy tuzilmadi — modellar band. Bir daqiqadan keyin qayta urinib ko'ring.", stage: "study", retry: true }, 502);
  }
  const B: any = r.json;
  const scenes = (B.video?.scenes ?? []).filter((x: any) => SCENE_TYPES.includes(x.type)).slice(0, 18).map((x: any) => ({ ...x, duration: Math.min(Math.max(Number(x.duration) || 8, 4), 30), items: Array.isArray(x.items) ? x.items.slice(0, 7).map(String) : undefined }));
  // Davomiylik diktor matniga moslanadi (~2,3 so'z/soniya): jim turib qoladigan uzun sahna bo'lmasin
  const MIN: Record<string, number> = { intro: 5, quiz: 7, formula: 6, flow: 7, cycle: 7, summary: 6, steps: 10, chart: 7, diagram: 7 };
  scenes.forEach((x: any) => {
    const w = String(x.narration ?? "").split(/\s+/).filter(Boolean).length;
    x.duration = Math.round(Math.min(30, Math.max(MIN[x.type] ?? 5, w / 2.3 + 1.5)) * 10) / 10;
    if (x.type === "summary" && !(x.items?.length)) x.items = String(x.text ?? "").split(/(?<=[.!?])\s+/).filter(Boolean).slice(0, 4);
    if (x.formula) x.formula = String(x.formula).replace(/\^2/g, "²").replace(/\^3/g, "³").replace(/\*/g, "·");
    // sxema sahnasida band bo'lmasa — matndan ajratamiz, bo'lmasa oddiy tushuncha sahnasiga aylantiramiz
    if (["flow", "cycle", "timeline", "steps", "diagram"].includes(x.type) && !(x.items?.length >= 2)) {
      const parts = String(x.text ?? "").split(/\s*(?:→|->|;|,|\/)\s*/).map((t) => t.trim()).filter((t) => t.length > 1).slice(0, 6);
      if (parts.length >= 2) x.items = parts; else x.type = "concept";
    }
    if (x.type === "compare" && !(x.pairs?.length >= 2) && !(x.left && x.right)) x.type = "concept";
    if (x.type === "formula" && !x.formula) x.type = "concept";
  });
  // Fakt tekshiruvi: diktor matni va ekrandagi matn maqolaga zid bo'lmasin (vaqt qolgan bo'lsa)
  if (Date.now() - tStart < 85_000) try {
    const chk = await completeChain(await chain("afeks-3.1-pro"), [
      { role: "system", content: `Siz qat'iy fan muharririsiz. Video dars sahnalaridagi har bir "narration" va "text" ni MAQOLA va umumiy fan bilimiga ko'ra tekshiring. Noto'g'ri, chalg'ituvchi yoki maqolada yo'q raqam/fakt bo'lsa — to'g'rilangan variantini bering (uslub va uzunlikni saqlang). FAQAT JSON: {"fixes":[{"i":0,"narration":"to'g'rilangan matn yoki null","text":"to'g'rilangan matn yoki null","why":"qisqa sabab"}]}. Xato bo'lmasa fixes bo'sh.` },
      { role: "user", content: JSON.stringify({ maqola: art.slice(0, 6000), sahnalar: scenes.map((x: any, i: number) => ({ i, title: x.title, text: x.text, narration: x.narration, items: x.items, answer: x.answer })) }) },
    ], { json: true, max_tokens: 2500, temperature: 0.1, timeout: 45_000 }, uid, "study");
    for (const f of (parseJsonLoose(chk.content).fixes ?? [])) {
      const x = scenes[Number(f.i)];
      if (!x) continue;
      if (f.narration) x.narration = String(f.narration);
      if (f.text) x.text = String(f.text);
    }
  } catch (e) { console.warn("study fact-check skipped", errText(e)); }
  const test = (B.test ?? []).filter((q: any) => q?.q && Array.isArray(q.options) && q.options.length >= 3).slice(0, 4)
    .map((q: any) => ({ type: ["oddiy", "vaziyatli", "xato_topish"].includes(q.type) ? q.type : "oddiy", q: String(q.q), options: q.options.slice(0, 5).map(String), answer: Math.min(Math.max(Number(q.answer) || 0, 0), q.options.length - 1), why: String(q.why ?? "") }));
  if (scenes.length < 3 || test.length < 4 || !(B.curator?.questions?.length >= 2)) return json({ error: "Dars to'liq tuzilmadi, qayta urinib ko'ring.", stage: "study", retry: true }, 502);
  d.video = { title: B.video.title ?? d.article.title, scenes, seconds: secs };
  d.curator = { questions: B.curator.questions.slice(0, 2).map(String), explain_task: String(B.curator.explain_task ?? "Mavzuni o'z so'zlaringiz bilan 4-6 gapda tushuntiring.") };
  d.test = test.map(({ type, q, options }: any) => ({ type, q, options }));
  await db.from("study_secrets").upsert({ lesson_id: row.id, data: { test } });
  await db.from("study_lessons").update({ data: d, progress: { ...(row.progress ?? {}), stage: Math.max(2, row.progress?.stage ?? 1) }, updated_at: new Date().toISOString() }).eq("id", row.id);
  return json({ data: d });
}

/** Video sahnaga AI video lavha (Wan va b.) — 5 s video limitidan. */
async function routeStudyBroll(req: Request, uid: string) {
  const body = await req.json();
  const row = await ownLesson(body.id, uid);
  if (!row) return json({ error: "Dars topilmadi" }, 404);
  const i = Number(body.scene) || 0;
  const sc = row.data.video?.scenes?.[i];
  if (!sc) return json({ error: "Sahna topilmadi" }, 400);
  if (sc.media && sc.media_type === "video") return json({ media: sc.media, media_type: "video" });
  const resuming = !!sc.remote_id;
  let res: Reservation = { ok: true } as Reservation;
  if (!resuming) { res = await reserve(uid, "video", 5, body.idem ? String(body.idem).slice(0, 80) : null); if (!res.ok) return limitErr(res); }
  const prompt = String(sc.broll || `${row.data.topic}, ${sc.title}, educational, realistic, cinematic`).slice(0, 600);
  try {
    let image = sc.broll_image ?? null;
    if (!image && !resuming) { try { image = (await makeImage(uid, prompt, "16:9", "video_asset")).url; } catch { image = null; } }
    const clip = await generateClip(uid, { prompt, image_url: image, duration: 5, aspect: "16:9", remote_id: sc.remote_id ?? null });
    const d = (await ownLesson(row.id, uid))!.data;
    Object.assign(d.video.scenes[i], { media: clip.url, media_type: "video", remote_id: null, broll_image: image });
    await db.from("study_lessons").update({ data: d }).eq("id", row.id);
    if (!resuming) await settle(res, 5);
    return json({ media: clip.url, media_type: "video" });
  } catch (e) {
    const d = (await ownLesson(row.id, uid))!.data;
    if ((e as any).pending) {
      Object.assign(d.video.scenes[i], { remote_id: (e as any).pending });
      await db.from("study_lessons").update({ data: d }).eq("id", row.id);
      if (!resuming) await settle(res, 5);
      return json({ pending: true }, 202);
    }
    if (!resuming) await release(res);
    // video bo'lmasa — hech bo'lmasa rasm qo'yamiz
    try {
      const img = await makeImage(uid, prompt, "16:9", "video_asset");
      Object.assign(d.video.scenes[i], { media: img.url, media_type: "image", remote_id: null });
      await db.from("study_lessons").update({ data: d }).eq("id", row.id);
      return json({ media: img.url, media_type: "image", note: "AI video hozir band — o'rniga rasm qo'yildi." });
    } catch {
      Object.assign(d.video.scenes[i], { remote_id: null });
      await db.from("study_lessons").update({ data: d }).eq("id", row.id);
      return json({ error: "AI lavha hozir yaratilmadi (GPU band yoki kvota tugagan). Video darsning o'zi ishlayveradi.", stage: "render" }, 502);
    }
  }
}

/** 3-bosqich: kurator — o'quvchi javoblarini baholab, xatolarni tuzatadi. */
async function routeStudyCurator(req: Request, uid: string) {
  const body = await req.json();
  const row = await ownLesson(body.id, uid);
  if (!row?.data?.curator) return json({ error: "Dars topilmadi" }, 404);
  const P = row.progress ?? {};
  if ((P.curator_tries ?? 0) >= 6) return json({ error: "Bu dars uchun kurator tekshiruvi chegarasi tugadi." }, 429);
  const ans = (Array.isArray(body.answers) ? body.answers : []).slice(0, 2).map((x: unknown) => String(x ?? "").slice(0, 3000));
  const own = String(body.explain ?? "").slice(0, 4000);
  if (ans.filter((x: string) => x.trim().length >= 5).length < 2 || own.trim().length < 20) return json({ error: "Ikkala savolga javob yozing va mavzuni o'z so'zlaringiz bilan tushuntiring (kamida 1-2 gap)." }, 400);
  const d = row.data;
  const art = d.article.sections.map((x: any) => `## ${x.heading}\n${x.body}`).join("\n\n").slice(0, 7000);
  let C: any;
  try {
  const r = await completeJson(await studySteps(true), [
    { role: "system", content: `Siz AI kurator-ustozsiz. ${studyCtx(d)}
O'quvchi javoblarini maqola asosida baholang. FAQAT JSON:
{"items":[{"score":0-100,"verdict":"to'g'ri|qisman|noto'g'ri","mistakes":["aniq xato"],"correct":"to'g'ri va to'liq javob (2-4 gap)"},{...}],"explain":{"score":0-100,"mistakes":["..."],"missing":["tushuntirishda yetishmagan muhim fikr"]},"reexplain":"xatolar bo'yicha qayta izoh — markdown, 80-200 so'z, o'quvchining aynan xatosiga qaratilgan","topics":{"kuchli":["..."],"zaif":["..."]}}
BAHOLASH QOIDALARI:
- O'quvchi javobi "javob" maydonida berilgan — u bo'sh bo'lmasa, hech qachon "javob berilmagan" demang; uni o'qib, mazmunini baholang.
- Imlo, apostrof yoki uslub uchun ball kesmang — faqat tushunishni baholang (lotin harflari apostrofsiz yozilgan bo'lishi mumkin: "togri" = "to'g'ri").
- To'g'ri qismi bo'lsa — qisman ball (30-70) va qaysi qismi to'g'ri ekanini ayting; har bir aniq xatoni alohida ko'rsating (masalan: "qo'shish emas, ayirish kerak").
- Savolga aloqasiz javob — 0-20. Maqolada yo'q faktni to'g'ri deb hisoblamang.
- reexplain o'quvchining AYNAN xatolariga qaratilsin, uslubga mos.` },
    { role: "user", content: JSON.stringify({ maqola: art, savollar: [{ savol: d.curator.questions[0], javob: ans[0] }, { savol: d.curator.questions[1], javob: ans[1] }], topshiriq: d.curator.explain_task, oquvchi_tushuntirishi: own }) },
  ], { json: true, max_tokens: 3500, temperature: 0.3, timeout: 60_000 }, uid, "study", (j) => Array.isArray(j.items) && j.items.length > 0);
  C = r.json;
  } catch { return json({ error: "Kurator javobni baholay olmadi, qayta yuboring.", retry: true }, 502); }
  const sc = (x: any) => Math.min(100, Math.max(0, Math.round(Number(x?.score) || 0)));
  const result = { items: (C.items ?? []).slice(0, 2).map((x: any) => ({ ...x, score: sc(x) })), explain: { ...(C.explain ?? {}), score: sc(C.explain) }, reexplain: String(C.reexplain ?? ""), topics: C.topics ?? {}, answers: ans, own };
  const avg = Math.round(((result.items[0]?.score ?? 0) + (result.items[1]?.score ?? 0) + result.explain.score) / 3);
  const np = { ...P, stage: Math.max(4, P.stage ?? 1), curator: { ...result, avg }, curator_tries: (P.curator_tries ?? 0) + 1 };
  await db.from("study_lessons").update({ progress: np, updated_at: new Date().toISOString() }).eq("id", row.id);
  return json({ curator: np.curator });
}

/** 4-bosqich: test — javoblar faqat o'quvchi yuborgandan keyin ochiladi. */
async function routeStudyGrade(req: Request, uid: string) {
  const body = await req.json();
  const row = await ownLesson(body.id, uid);
  if (!row) return json({ error: "Dars topilmadi" }, 404);
  const { data: sec } = await db.from("study_secrets").select("data").eq("lesson_id", row.id).single();
  const test = sec?.data?.test ?? [];
  const picks = (Array.isArray(body.answers) ? body.answers : []).map((x: unknown) => (x === null || x === undefined ? -1 : Number(x)));
  if (picks.length !== test.length || picks.some((x: number) => !(x >= 0))) return json({ error: "Hamma savolga javob bering." }, 400);
  const items = test.map((q: any, i: number) => ({ type: q.type, correct: picks[i] === q.answer, picked: picks[i], answer: q.answer, why: q.why }));
  const pct = Math.round((items.filter((x: any) => x.correct).length / Math.max(1, items.length)) * 100);
  const P = row.progress ?? {};
  const attempts = [...(P.test?.attempts ?? []), pct].slice(-10);
  const np = { ...P, stage: Math.max(5, P.stage ?? 1), test: { items, pct, attempts } };
  await db.from("study_lessons").update({ progress: np, updated_at: new Date().toISOString() }).eq("id", row.id);
  return json({ test: np.test });
}

function asciiBars(rows: [string, number][], goal: number) {
  const W = 20;
  const pad = Math.max(...rows.map(([l]) => l.length));
  const lines = rows.map(([l, v]) => `${l.padEnd(pad)} │${"█".repeat(Math.round((v / 100) * W)).padEnd(W, "░")}│ ${String(v).padStart(3)}%`);
  const gpos = Math.round((goal / 100) * W);
  lines.push(`${"".padEnd(pad)}  ${" ".repeat(gpos)}▲ maqsad ${goal}%`);
  return lines.join("\n");
}

/** 5-bosqich: o'zlashtirish foizi, kuchli/zaif tomonlar, grafik va keyingi qadam. */
async function routeStudyReport(req: Request, uid: string) {
  const body = await req.json();
  const row = await ownLesson(body.id, uid);
  if (!row) return json({ error: "Dars topilmadi" }, 404);
  const P = row.progress ?? {};
  if (!P.curator || !P.test) return json({ error: "Avval kurator suhbati va testni yakunlang." }, 400);
  const d = row.data;
  const cur = P.curator;
  const byType: Record<string, number[]> = {};
  for (const it of P.test.items) (byType[it.type] ??= []).push(it.correct ? 100 : 0);
  const typeName: Record<string, string> = { oddiy: "Test: oddiy", vaziyatli: "Test: vaziyatli", xato_topish: "Test: xato topish" };
  const rows: [string, number][] = [
    ["Kurator 1-savol", cur.items?.[0]?.score ?? 0], ["Kurator 2-savol", cur.items?.[1]?.score ?? 0], ["O'z so'zim bilan", cur.explain?.score ?? 0],
    ...Object.entries(byType).map(([k, v]) => [typeName[k] ?? k, Math.round(v.reduce((a, b) => a + b, 0) / v.length)] as [string, number]),
  ];
  const mastery = Math.round(cur.avg * 0.4 + P.test.pct * 0.6);
  const goalNum = Number(String(d.goal ?? "").match(/(\d{2,3})\s*%/)?.[1] ?? 85);
  let R: any = {};
  try {
  const r = await completeJson([...(await chain("fast")), ...(await studySteps(false))], [
    { role: "system", content: `Siz AI kuratorsiz. ${studyCtx(d)} O'quvchi natijalari asosida FAQAT JSON qaytaring: {"strengths":["aniq kuchli tomon"],"weaknesses":["aniq zaif tomon — qaysi tushuncha"],"next_steps":["aniq, bajariladigan qadam (nima, qancha vaqt)"],"verdict":"1-2 gapli umumiy xulosa ustoz uslubida"}. 2-4 tadan band. Umumiy gaplar emas — aynan shu mavzu va shu xatolar haqida yozing.` },
    { role: "user", content: JSON.stringify({ mavzu: d.topic, maqsad: d.goal, maqsad_foiz: goalNum, ozlashtirish: mastery, ballar: Object.fromEntries(rows), kurator_xatolari: [...(cur.items ?? []).flatMap((x: any) => x.mistakes ?? []), ...(cur.explain?.mistakes ?? []), ...(cur.explain?.missing ?? [])].slice(0, 10), test: P.test.items.map((x: any) => ({ tur: x.type, togri: x.correct })), kurator_mavzular: cur.topics }) },
  ], { json: true, max_tokens: 1500, temperature: 0.3, timeout: 45_000 }, uid, "study");
  R = r.json;
  } catch { R = {}; }
  const report = { mastery, goal: goalNum, reached: mastery >= goalNum, rows, ascii: asciiBars([...rows, ["UMUMIY", mastery]], goalNum), strengths: R.strengths ?? [], weaknesses: R.weaknesses ?? [], next_steps: R.next_steps ?? [], verdict: R.verdict ?? "", at: new Date().toISOString() };
  await db.from("study_lessons").update({ progress: { ...P, stage: 6, report, done: true }, updated_at: new Date().toISOString() }).eq("id", row.id);
  return json({ report });
}

/** "Tushunmadim" — bitta qadamni soddaroq qayta tushuntirish (limitdan yechilmaydi, dars egasi uchun 30 marta). */
async function routeStudyExplain(req: Request, uid: string) {
  const body = await req.json();
  const { data: row } = await db.from("study_lessons").select("id,topic,level,data,progress").eq("id", body.lesson_id).eq("user_id", uid).single();
  if (!row) return json({ error: "Dars topilmadi" }, 404);
  const used = Number(row.progress?.explains ?? 0);
  if (used >= 30) return json({ error: "Bu dars uchun qayta tushuntirish chegarasi tugadi." }, 429);
  const sec = row.data.article?.sections?.[Number(body.section ?? body.step) || 0];
  const st = sec ? { title: sec.heading, explain: sec.body } : row.data.steps?.[Number(body.step) || 0];
  if (!st) return json({ error: "Bo'lim topilmadi" }, 400);
  const q = String(body.question ?? "").slice(0, 500);
  const r = await completeChain(await chain("fast"), [
    { role: "system", content: `Siz sabrli o'qituvchisiz. ${row.data.v === 2 ? studyCtx(row.data) : "Daraja: " + (LEVELS[row.level] ?? LEVELS["5-9"]) + "."} O'zbek (lotin) tilida, boshqacha yo'l bilan, soddaroq tushuntiring: o'xshatish (analogiya) va bitta yangi misol keltiring. 60-120 so'z. Kirish so'zlarisiz.` },
    { role: "user", content: `Mavzu: ${row.topic}\nBo'lim: ${st.title}\nAvvalgi tushuntirish: ${String(st.explain ?? "").slice(0, 1500)}${q ? "\nO'quvchi savoli: " + q : ""}` },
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

/** AI hissiyot: matn so'zlarini o'zgartirmasdan, kerakli joylarga [warmly], [excited], [curious]… belgilarini qo'yadi
 *  (Fish S2 / ElevenLabs v3 shu belgilar bilan ohangni o'zgartiradi) va Gemini uchun umumiy ohang ko'rsatmasini beradi. */
async function emotionize(text: string, uid: string, ctx = ""): Promise<{ tagged: string; style: string }> {
  const plain = stripCues(text);
  if (plain.length < 12) return { tagged: plain, style: "" };
  try {
    const r = await completeChain(await chain("fast"), [
      { role: "system", content: `You are a voice director for an expressive text-to-speech engine. Insert short English delivery cues in square brackets right before the phrase they apply to, so the reading sounds like a real, emotional human — not a robot.
Rules:
- NEVER change, translate, add or remove any word of the text. Only insert cues. Keep the language, punctuation and line breaks.
- Use about one cue per sentence (fewer for very short text), only where the feeling changes. Pick from natural cues like: [warmly], [cheerfully], [excited], [proud], [curious], [thoughtful], [serious], [calm], [softly], [gently], [confident], [surprised], [amused], [sympathetic], [encouraging], [emphasis], [short pause], [light laugh], [sighs].
- Match the meaning: questions → [curious]; good news → [excited]/[cheerfully]; advice → [encouraging]; sad facts → [sympathetic]/[softly]; key facts → [confident]/[emphasis].
- Also write "style": one short English sentence describing the overall voice performance (tone, energy, pace) for the whole text.
Return ONLY JSON: {"tagged":"...","style":"..."}` },
      { role: "user", content: (ctx ? `Context: ${ctx.slice(0, 200)}\n\n` : "") + plain.slice(0, 2500) },
    ], { json: true, temperature: 0.4, max_tokens: 1800, timeout: 9000 }, uid, "voice");
    const j = JSON.parse(String(r.content).replace(/^```(json)?|```$/g, "").trim());
    const tagged = String(j.tagged ?? "").trim();
    const norm = (x: string) => x.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
    // so'zlar o'zgarmagan bo'lishi shart — aks holda belgisiz asl matn
    if (!tagged || norm(stripCues(tagged)) !== norm(plain) || (tagged.match(/\[/g) ?? []).length > Math.max(2, plain.split(/[.!?…]+/).length + 2)) return { tagged: plain, style: String(j.style ?? "").slice(0, 200) };
    return { tagged, style: String(j.style ?? "").slice(0, 200) };
  } catch { return { tagged: plain, style: "" }; }
}

/** Free tarifda yopiq yo'llar (bo'limlar: video, slides, assign, study, voice studio). */
const PRO_ROUTE = /^(slide-image|scene-image|assign-|video-questions|video-plan|video-shot|video-finish|slides-stream|motion-script|study|intake|render-start|research-sources|clone-tts|voice-gen)/;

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
  // Limitga urilgan model bir muddat chetlab o'tiladi; javob 20 soniyadan oshmaydi (video render qotib qolmasin)
  const models = ((await chain("tts")) as Step[]).map((x) => x.model).filter((m) => !isCool("tts:" + m));
  if (!models.length && !env("FISH_API_KEY")) return json({ error: "AI ovoz limiti hozircha tugagan. Birozdan keyin urinib ko'ring.", code: "tts_off" }, 503);
  let last = "";
  const em = body.emotion === false ? { tagged: text, style: "" } : await emotionize(text, uid);
  for (const model of models) {
    try {
      const a = await geminiTtsOnce(model, text, voice, body.style ? String(body.style) : em.style ? `${em.style} Read this naturally, like a real person` : undefined, 20_000);
      return json({ audio_base64: bytesToB64(a.bytes), mime: a.mime });
    } catch (e) {
      last = errText(e);
      coolDown("tts:" + model, /timeout|aborted/i.test(last) ? "429" : last);
      await logGen({ user_id: uid, kind: "voice", provider: "gemini", model, status: "error", error: last });
    }
  }
  if (env("FISH_API_KEY") && !isCool("tts:fish")) {
    try { const a = (await shadowSpeak(voice, em.tagged)) ?? await fishTts(em.tagged); return json({ audio_base64: bytesToB64(a.bytes), mime: a.mime }); }
    catch (e) { last = errText(e); coolDown("tts:fish", last); }
  }
  return json({ error: /429|quota/i.test(last) ? "AI ovoz limiti hozircha tugagan. Birozdan keyin urinib ko'ring." : "Ovoz yaratilmadi", code: "tts_off" }, 503);
}

/** Klonlangan ovozda gapirtirish (chat va video diktori uchun): VoiceStudio → Colab F5-TTS. */
async function routeCloneTts(req: Request, uid: string) {
  const body = await req.json();
  const { data: v } = await db.from("voices").select("id,name,audio_url,ref_text,ext").eq("id", body.voice_id).eq("user_id", uid).single();
  if (!v) return json({ error: "Ovoz namunasi topilmadi" }, 404);
  try {
    const t0 = String(body.text ?? "").slice(0, 1500);
    const a = await cloneSpeak(v, body.emotion === false ? t0 : (await emotionize(t0, uid)).tagged, Number(body.speed ?? 1));
    await logGen({ user_id: uid, kind: "voice", provider: a.engine, model: a.model, status: "ok" });
    return json({ audio_base64: bytesToB64(a.bytes), mime: a.mime });
  } catch (e) {
    await logGen({ user_id: uid, kind: "voice", provider: "clone", model: "-", status: "error", error: errText(e) });
    return json({ error: "Klon ovoz serveri javob bermadi. Oddiy ovoz ishlatiladi.", code: "clone_off" }, 502);
  }
}

/** Ovoz studiyasi: matndan nutq (tayyor ovoz yoki klon), natija saqlanadi va tarixda ko'rinadi. */
async function routeVoiceGen(req: Request, uid: string) {
  const b = await req.json();
  const text = String(b.text ?? "").trim().slice(0, 2500);
  if (text.length < 2) return json({ error: "Matn yozing." }, 400);
  const voice = String(b.voice ?? "Kore");
  const speed = Math.min(1.5, Math.max(0.7, Number(b.speed ?? 1)));
  const res = await reserve(uid, "voice", 1, b.idem ? String(b.idem).slice(0, 80) : null);
  if (!res.ok) return limitErr(res);
  try {
    let a, label = voice;
    if (voice.startsWith("clone:")) {
      const { data: v } = await db.from("voices").select("id,name,audio_url,ref_text,ext").eq("id", voice.slice(6)).eq("user_id", uid).single();
      if (!v) { await release(res); return json({ error: "Ovoz topilmadi" }, 404); }
      label = v.name;
      a = await cloneSpeak(v, b.emotion === false ? text : (await emotionize(text, uid)).tagged, speed);
    } else {
      const STY: Record<string, string> = { tabiiy: "", xotirjam: "Say calmly and warmly", quvnoq: "Say cheerfully and energetically", jiddiy: "Say in a serious, confident news-anchor tone", hikoya: "Narrate like an audiobook storyteller", sekin: "Say slowly and clearly" };
      const models = ((await chain("tts")) as Step[]).map((x) => x.model);
      const em = b.emotion === false ? { tagged: text, style: "" } : await emotionize(text, uid);
      a = await geminiTts(models.length ? models : ["gemini-2.5-flash-preview-tts"], em.tagged, voice, STY[String(b.style ?? "")] || (em.style ? `${em.style} Read this naturally, like a real person` : undefined));
    }
    const ext = /mpeg|mp3/.test(a.mime) ? "mp3" : /ogg/.test(a.mime) ? "ogg" : "wav";
    const url = await uploadMedia(uid, a.bytes, a.mime, ext, "tts");
    await db.from("generations").insert({ user_id: uid, kind: "voice", provider: a.engine, model: `${a.model} · ${label}`.slice(0, 120), status: "ok", prompt: text.slice(0, 500), result_url: url });
    await settle(res);
    return json({ url, mime: a.mime, engine: a.engine, voice: label });
  } catch (e) {
    await release(res);
    const m = errText(e);
    await logGen({ user_id: uid, kind: "voice", provider: voice.startsWith("clone:") ? "clone" : "gemini", model: "-", status: "error", error: m });
    if ((e as any).code === "clone_off") return json({ error: "Klon ovoz serveri hozir ishlamayapti. Tayyor ovozlardan birini tanlang yoki birozdan keyin urinib ko'ring.", code: "clone_off" }, 503);
    return json({ error: "Ovoz yaratilmadi: " + m.slice(0, 160), retry: true }, 502);
  }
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
  checks.push((async () => ({ provider: "qidiruv", model: "taqsimot", ok: true, status: await searchStatus() }))());
  checks.push((async () => { const t0 = Date.now(); try { const r = await webResearch(["Toshkent"], "uz", 2); return { provider: "web", model: "bing+wikipedia", ok: r.length > 0, ms: Date.now() - t0 }; } catch (e) { return { provider: "web", model: "bing+wikipedia", ok: false, error: errText(e) }; } })());
  for (const key of ["colab_url", "clone_url", "voicestudio_url"]) {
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
      if (route === "or-catalog") {
        const b = await req.json();
        const r = await fetch("https://openrouter.ai/api/v1/models?output_modalities=all", { headers: { Authorization: `Bearer ${env("OPENROUTER_API_KEY")}` } });
        const d = await r.json();
        const all = (d.data ?? []) as any[];
        const want = (b.ids ?? []) as string[];
        const kw = (b.kw ?? []) as string[];
        const pick = (m: any) => ({ id: m.id, in: m.pricing?.prompt, out: m.pricing?.completion, img: m.pricing?.image, ctx: m.context_length, mod: m.architecture?.output_modalities });
        return json({ total: all.length, found: want.map((id) => { const m = all.find((x) => x.id === id); return m ? pick(m) : { id, missing: true, similar: all.filter((x) => x.id.split("/")[0] === id.split("/")[0]).map((x) => x.id).slice(0, 12) }; }),
          kw: kw.map((k) => ({ k, ids: all.filter((x) => x.id.toLowerCase().includes(k)).map(pick).slice(0, 15) })) });
      }
      if (route === "img-search-test") { const b = await req.json(); return json(await webImages(String(b.q ?? "Registan Samarkand"), 5)); }
      if (route === "hf-render-deploy") {
        // Render serverini (Remotion · Blender · Python) foydalanuvchining Hugging Face akkauntida Docker Space qilib ochadi
        const b = await req.json();
        const tok = env("HF_TOKEN");
        const H = { Authorization: `Bearer ${tok}`, "Content-Type": "application/json" };
        const who = await (await fetch("https://huggingface.co/api/whoami-v2", { headers: H })).json();
        const user = String(who.name ?? "");
        if (!user) return json({ error: "HF token ishlamadi", who }, 400);
        const name = String(b.name ?? "afeks-render");
        const repo = `${user}/${name}`;
        const out: Record<string, unknown> = { repo };
        const cr = await fetch("https://huggingface.co/api/repos/create", { method: "POST", headers: H, body: JSON.stringify({ type: "space", name, sdk: "docker", private: false }) });
        out.create = `${cr.status} ${(await cr.text()).slice(0, 200)}`;
        const sha = String(b.sha ?? "main");
        const base = `https://raw.githubusercontent.com/afekis/afekis.github.io/${sha}/afeks-design/render-server/`;
        const files = ["Dockerfile", ".dockerignore", "server.py", "blender_scene.py", "python_render.py", "requirements.txt", "remotion/package.json", "remotion/package-lock.json", "remotion/tsconfig.json",
          "remotion/src/index.ts", "remotion/src/Root.tsx", "remotion/src/AfeksVideo.tsx", "remotion/src/StudyLesson.tsx", "remotion/src/fonts.ts", "remotion/src/player-entry.tsx",
          "remotion/public/Inter-Regular.otf", "remotion/public/Inter-Bold.otf", "remotion/public/Inter-Black.otf", "remotion/public/FONTS-LICENSE.txt"];
        const lines: string[] = [JSON.stringify({ key: "header", value: { summary: "AFEKS render serveri (Remotion · Blender · Python)", description: "afeks-design/render-server dan avtomatik" } })];
        const readme = `---\ntitle: AFEKS Render\nemoji: 🎬\ncolorFrom: green\ncolorTo: gray\nsdk: docker\napp_port: 7860\npinned: false\n---\n\nAFEKS Design uchun motion render serveri: Remotion, Blender (bpy) va Python (MoviePy). Kirish faqat X-Render-Key bilan.\n`;
        lines.push(JSON.stringify({ key: "file", value: { path: "README.md", content: btoa(unescape(encodeURIComponent(readme))), encoding: "base64" } }));
        for (const f of files) {
          const r = await fetch(base + f);
          if (!r.ok) return json({ ...out, error: `${f} olinmadi: ${r.status}` }, 502);
          const bytes = new Uint8Array(await r.arrayBuffer());
          let bin = ""; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
          lines.push(JSON.stringify({ key: "file", value: { path: f, content: btoa(bin), encoding: "base64" } }));
        }
        const cm = await fetch(`https://huggingface.co/api/spaces/${repo}/commit/main`, { method: "POST", headers: { Authorization: `Bearer ${tok}`, "Content-Type": "application/x-ndjson" }, body: lines.join("\n") });
        out.commit = `${cm.status} ${(await cm.text()).slice(0, 300)}`;
        if (!cm.ok) return json(out, 502);
        // Kalit: Space secret + Vault, manzil: app_settings.render_url
        const key = env("RENDER_KEY") || Array.from(crypto.getRandomValues(new Uint8Array(24))).map((x) => x.toString(16).padStart(2, "0")).join("");
        const sr = await fetch(`https://huggingface.co/api/spaces/${repo}/secrets`, { method: "POST", headers: H, body: JSON.stringify({ key: "RENDER_KEY", value: key, description: "AFEKS render kaliti" }) });
        out.secret = sr.status;
        if (!env("RENDER_KEY")) { const { error } = await db.rpc("afeks_set_secret", { p_name: "RENDER_KEY", p_value: key }); out.vault = error ? error.message : "ok"; }
        const host = `https://${repo.toLowerCase().replace(/[^a-z0-9/-]/g, "-").replace("/", "-")}.hf.space`;
        await db.from("app_settings").upsert({ key: "render_url", value: host, updated_at: new Date().toISOString() });
        clearSettingsCache();
        out.render_url = host;
        return json(out);
      }
      if (route === "hf-render-status") {
        const b = await req.json();
        const tok = env("HF_TOKEN");
        const r = await fetch(`https://huggingface.co/api/spaces/${b.repo}/runtime`, { headers: { Authorization: `Bearer ${tok}` } });
        const rt = await r.json().catch(() => ({}));
        let health: unknown = null;
        const s0 = await settings();
        if (s0.render_url && env("RENDER_KEY")) { try { const h = await fetch(`${s0.render_url}/health`, { headers: { "X-Render-Key": env("RENDER_KEY")! }, signal: AbortSignal.timeout(10000) }); health = `${h.status} ${(await h.text()).slice(0, 200)}`; } catch (e) { health = errText(e); } }
        return json({ runtime: { stage: rt.stage, hardware: rt.hardware?.current, error: rt.errorMessage }, health });
      }
      if (route === "study-test") return await routeStudy(req, adm!.id);
      if (route === "intake-test") return await routeIntake(req, adm!.id);
      if (route === "study-build-test") return await routeStudyBuild(req, adm!.id);
      if (route === "study-voice-test") return await routeStudyVoice(req, adm!.id);
      if (route === "study-plan-test") return await routeStudyPlan(req, adm!.id);
      if (route === "study-speaking-test") return await routeStudySpeaking(req, adm!.id);
      if (route === "study-rebuild-test") { // qotib qolgan darsni egasi nomidan qayta tuzish (javob mazmuni qaytarilmaydi)
        const b = await req.clone().json();
        const { data: L } = await db.from("study_lessons").select("user_id").eq("id", String(b.id ?? "")).single();
        if (!L) return json({ error: "yo'q" }, 404);
        const r = await routeStudyBuild(req, L.user_id);
        const j = await r.json();
        return json({ status: r.status, scenes: j.data?.video?.scenes?.length ?? 0, tests: j.data?.test?.length ?? 0, error: j.error ?? null });
      }
      if (route === "study-grade-test") return await routeStudyGrade(req, adm!.id);
      if (route === "study-curator-test") return await routeStudyCurator(req, adm!.id);
      if (route === "study-report-test") return await routeStudyReport(req, adm!.id);
      if (route === "slides-test") return await routeSlidesStream(req, adm!.id);
      if (route === "slide-image-test") return await routeAssetImage(req, adm!.id, "slide_image");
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
      if (route === "voicestudio-probe") return json(await voiceStudioProbe());
      if (route === "tts-refs-build") {
        const b = await req.json().catch(() => ({}));
        const out: Record<string, string> = {};
        const models = ((await chain("tts")) as Step[]).map((x) => x.model);
        const have = await voiceRefs();
        for (const v of (b.voices ?? ["Kore", "Aoede", "Leda", "Zephyr", "Puck", "Charon", "Fenrir", "Orus"]) as string[]) {
          if (have[v] && !b.force) { out[v] = "bor"; continue; }
          let done = "";
          for (const m of models) { try { const g = await geminiTtsOnce(m, REF_TEXT, v, "Say warmly and naturally, like a friendly teacher", 40_000); done = await saveVoiceRef(v, g.bytes, REF_TEXT); break; } catch (e) { done = "xato: " + errText(e).slice(0, 80); } }
          out[v] = done;
        }
        return json(out);
      }
      if (route === "study-voice-test2") return await routeStudyVoice(req, adm!.id);
      if (route === "voice-gen-test") return await routeVoiceGen(req, adm!.id);
      if (route === "search-test") return json(await searchProbe(String((await req.json()).q ?? "Amir Temur")));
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
    // Free tarifda yopiq bo'limlar: Video, Prezentatsiya, Assignmentlar, Study, Ovoz studiyasi
    if (PRO_ROUTE.test(route)) {
      const { data: pr } = await db.from("profiles").select("plan,role").eq("id", user.id).single();
      const plan = pr?.role === "admin" ? "ultra" : (await db.rpc("afeks_plan_of", { p_user: user.id })).data ?? pr?.plan ?? "free";
      if (plan === "free") return json({ error: "Bu bo'lim Pro tarifda ochiladi. Sozlamalar → Tarif bo'limidan Pro'ni oching.", code: "plan_section" }, 403);
    }
    switch (route) {
      case "chat": return await routeChat(req, user.id);
      case "image": return await routeImage(req, user.id);
      case "image-series": return await routeImageSeries(req, user.id);
      case "slide-image": return await routeAssetImage(req, user.id, "slide_image");
      case "scene-image": return await routeAssetImage(req, user.id, "video_asset");
      case "assign-image": return await routeAssignImage(req, user.id);
      case "video-questions": return await routeVideoQuestions(req, user.id);
      case "slides-stream": return await routeSlidesStream(req, user.id);
      case "motion-script": return await routeMotionScript(req, user.id);
      case "video-plan": return await routeVideoPlan(req, user.id);
      case "study": return await routeStudy(req, user.id);
      case "intake": return await routeIntake(req, user.id);
      case "study-explain": return await routeStudyExplain(req, user.id);
      case "study-voice": return await routeStudyVoice(req, user.id);
      case "study-plan": return await routeStudyPlan(req, user.id);
      case "study-speaking": return await routeStudySpeaking(req, user.id);
      case "study-build": return await routeStudyBuild(req, user.id);
      case "study-broll": return await routeStudyBroll(req, user.id);
      case "study-curator": return await routeStudyCurator(req, user.id);
      case "study-grade": return await routeStudyGrade(req, user.id);
      case "study-report": return await routeStudyReport(req, user.id);
      case "render-health": return await routeRenderHealth();
      case "render-start": return await routeRenderStart(req, user.id);
      case "render-status": return await routeRenderStatus(req, user.id);
      case "video-shot": return await routeVideoShot(req, user.id);
      case "video-finish": return await routeVideoFinish(req, user.id);
      case "research-sources": return await routeResearchSources(req, user.id);
      case "assign-outline": return await routeAssignOutline(req, user.id);
      case "assign-section": return await routeAssignSection(req, user.id);
      case "assign-finish": return await routeAssignFinish(req, user.id);
      case "jobs": { // TZ-32: ishlar ro'yxati; 3 soatdan beri yangilanmagan ish "to'xtab qolgan" deb yopiladi va limiti qaytariladi
        const { data: rows } = await db.from("jobs").select("id,kind,status,stage,total_units,done_units,reservation_id,data,error,created_at,updated_at").eq("user_id", user.id).order("created_at", { ascending: false }).limit(20);
        const now = Date.now();
        for (const j of rows ?? []) {
          if (["queued", "generating", "running"].includes(j.status) && now - new Date(j.updated_at ?? j.created_at).getTime() > 3 * 3600_000) {
            if (j.reservation_id) await release({ ok: true, id: j.reservation_id }).catch(() => {});
            await db.from("jobs").update({ status: "error", stage: "stale", error: "Ish uzoq vaqt javob bermadi va avtomatik to'xtatildi. Limit qaytarildi — qayta boshlashingiz mumkin.", updated_at: new Date().toISOString() }).eq("id", j.id);
            j.status = "stale"; j.error = "Ish uzoq vaqt javob bermadi va avtomatik to'xtatildi. Limit qaytarildi.";
          }
        }
        return json({ jobs: (rows ?? []).map(({ reservation_id, data, ...j }: any) => ({ ...j, data: { topic: data?.topic, title: data?.title, prompt: typeof data?.prompt === "string" ? data.prompt.slice(0, 160) : undefined } })) });
      }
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
      case "voice-gen": return await routeVoiceGen(req, user.id);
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

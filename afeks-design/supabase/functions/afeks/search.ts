// AFEKS Design — internetdan izlanish: Bing + Wikipedia + manba sahifalarini o'qish
import { env, settings, coolDown, isCool } from "./lib.ts";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
export type Source = { title: string; url: string; snippet?: string; text?: string };

const decodeEnt = (s: string) => s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));
const strip = (s: string) => decodeEnt(s.replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();

function bingTarget(href: string) {
  const h = decodeEnt(href);
  const m = h.match(/[?&]u=a1([^&]+)/);
  if (!m) return h.startsWith("http") && !h.includes("bing.com") ? h : null;
  try {
    const b64 = m[1].replace(/-/g, "+").replace(/_/g, "/");
    return decodeURIComponent(escape(atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4))));
  } catch { return null; }
}

export async function bingSearch(q: string, lang = "uz", count = 8): Promise<Source[]> {
  const mkt = lang === "ru" ? "ru-RU" : lang === "en" ? "en-US" : "en-US";
  const r = await fetch(`https://www.bing.com/search?q=${encodeURIComponent(q)}&count=${count + 4}&setmkt=${mkt}`, {
    headers: { "user-agent": UA, "accept-language": lang === "ru" ? "ru,en;q=0.7" : "en-US,en;q=0.8,uz;q=0.6" },
    signal: AbortSignal.timeout(10_000),
  });
  if (!r.ok) throw new Error("bing " + r.status);
  const html = await r.text();
  const out: Source[] = [];
  const blocks = html.split('<li class="b_algo"').slice(1);
  for (const b of blocks) {
    const a = b.match(/<h2[^>]*>\s*<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    if (!a) continue;
    const url = bingTarget(a[1]);
    if (!url || /bing\.com|microsoft\.com\/en-us\/bing/.test(url)) continue;
    const sn = b.match(/<p[^>]*>([\s\S]*?)<\/p>/);
    out.push({ title: strip(a[2]).slice(0, 160), url, snippet: sn ? strip(sn[1]).slice(0, 400) : "" });
    if (out.length >= count) break;
  }
  return out;
}

export async function wikiSearch(q: string, lang = "uz", n = 3, only = false): Promise<Source[]> {
  const langs = only ? [lang] : lang === "uz" ? ["uz", "ru", "en"] : lang === "ru" ? ["ru", "en"] : ["en"];
  const out: Source[] = [];
  for (const L of langs) {
    try {
      const r = await fetch(`https://${L}.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(q)}&gsrlimit=${n}&prop=extracts|info&inprop=url&exintro=0&explaintext=1&exchars=3500&format=json&origin=*`, {
        headers: { "user-agent": "AFEKS-Design/1.0 (https://afekis.github.io/afeks-design/)" }, signal: AbortSignal.timeout(8000),
      });
      const d = await r.json();
      const pages = Object.values(d?.query?.pages ?? {}) as any[];
      pages.sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
      for (const p of pages) if (p.extract && p.extract.length > 200) out.push({ title: `${p.title} — Vikipediya (${L})`, url: p.fullurl, text: p.extract });
      if (out.length >= n) break;
    } catch { /* keyingi til */ }
  }
  return out.slice(0, n);
}

export async function fetchPage(url: string, maxChars = 4000): Promise<string> {
  try {
    const r = await fetch(url, { headers: { "user-agent": UA, accept: "text/html,application/xhtml+xml" }, signal: AbortSignal.timeout(7000), redirect: "follow" });
    const ct = r.headers.get("content-type") ?? "";
    if (!r.ok || !ct.includes("html")) return "";
    let html = (await r.text()).slice(0, 600_000);
    html = html.replace(/<(script|style|noscript|svg|nav|footer|header|form|aside)[\s\S]*?<\/\1>/gi, " ");
    const main = html.match(/<(article|main)[\s\S]*?<\/\1>/i)?.[0] ?? html;
    const paras = [...main.matchAll(/<(p|li|h2|h3|td)[^>]*>([\s\S]*?)<\/\1>/gi)].map((m) => strip(m[2])).filter((t) => t.length > 40);
    return paras.join("\n").slice(0, maxChars);
  } catch { return ""; }
}

/** Mavzu bo'yicha: bir nechta so'rov → Bing + Wikipedia → eng yaxshi sahifalarni o'qish. */
export async function webResearch(queries: string[], lang = "uz", maxSources = 8): Promise<Source[]> {
  const seen = new Set<string>();
  const results: Source[] = [];
  const add = (s: Source) => { const k = s.url.replace(/[#?].*$/, "").replace(/\/$/, ""); if (!seen.has(k)) { seen.add(k); results.push(s); } };
  const bing = await Promise.allSettled(queries.slice(0, 3).map((q) => generalSearch(q, lang, 6)));
  const wiki = await wikiSearch(queries[0], lang, 3).catch(() => []);
  for (const w of wiki) add(w);
  for (const b of bing) if (b.status === "fulfilled") for (const s of b.value) add(s);
  const top = results.filter((s) => !s.text).slice(0, Math.max(0, maxSources - wiki.length));
  const texts = await Promise.all(top.map((s) => fetchPage(s.url)));
  top.forEach((s, i) => { s.text = texts[i] || s.snippet || ""; });
  return results.filter((s) => (s.text ?? "").length > 120).slice(0, maxSources);
}

// ---------------- Rasmiy qidiruv API'lari (kalit bo'lsa): Brave, Tavily. Bing serverdan cheklangan natija beradi.
async function braveSearch(q: string, n = 8): Promise<Source[]> {
  const k = env("BRAVE_API_KEY"); if (!k) return [];
  const r = await fetch(`https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(q)}&count=${n}&safesearch=strict`, { headers: { "X-Subscription-Token": k, accept: "application/json" }, signal: AbortSignal.timeout(10_000) });
  if (!r.ok) throw new Error("brave " + r.status);
  const d = await r.json();
  return (d.web?.results ?? []).map((x: any) => ({ title: strip(x.title ?? ""), url: x.url, snippet: strip(x.description ?? "") }));
}
async function tavilySearch(q: string, n = 8): Promise<Source[]> {
  const k = env("TAVILY_API_KEY"); if (!k) return [];
  const r = await fetch("https://api.tavily.com/search", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${k}` }, body: JSON.stringify({ query: q, max_results: n, search_depth: "basic", include_raw_content: true }), signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw new Error("tavily " + r.status);
  const d = await r.json();
  return (d.results ?? []).map((x: any) => ({ title: x.title ?? "", url: x.url, snippet: x.content ?? "", text: String(x.raw_content ?? x.content ?? "").slice(0, 4500) }));
}
export const searchApis = () => ({ brave: !!env("BRAVE_API_KEY"), tavily: !!env("TAVILY_API_KEY") });

// ---------------- SearXNG (o'zimizning metaqidiruv serverimiz): app_settings.searx_url, ixtiyoriy kalit SEARX_KEY
export async function searxBase(): Promise<string> {
  try { return String((await settings()).searx_url ?? "").trim().replace(/\/$/, ""); } catch { return ""; }
}
export async function searxSearch(q: string, n = 8, category: "general" | "images" | "news" = "general", lang = "auto"): Promise<any[]> {
  const base = await searxBase();
  if (!base || isCool("search:searx")) return [];
  const u = `${base}/search?q=${encodeURIComponent(q)}&format=json&categories=${category}&language=${lang}&safesearch=2`;
  const headers: Record<string, string> = { accept: "application/json", "user-agent": "AFEKS-Design/1.0" };
  const k = env("SEARX_KEY"); if (k) headers["X-Searx-Key"] = k;
  try {
    const r = await fetch(u, { headers, signal: AbortSignal.timeout(9000) });
    if (!r.ok) throw new Error("searxng " + r.status + (r.status === 403 ? " (settings.yml da formats: json yoqilmagan)" : ""));
    const d = await r.json();
    return (d.results ?? []).slice(0, n);
  } catch (e) { coolDown("search:searx", String(e)); return []; }
}
async function searxWeb(q: string, n = 8, lang = "auto"): Promise<Source[]> {
  return (await searxSearch(q, n, "general", lang)).filter((x) => x.url).map((x) => ({ title: strip(x.title ?? ""), url: x.url, snippet: strip(x.content ?? "") }));
}
/** Tavily — kvotasi cheklangan (oyiga ~1000 kredit), shuning uchun faqat tekshirilgan izlanishning eng muhim 2 so'rovida.
 *  Kvota tugasa (429/432) 15 daqiqa chetlab o'tiladi. */
async function tavilySafe(q: string, n = 8): Promise<Source[]> {
  if (!env("TAVILY_API_KEY") || isCool("search:tavily")) return [];
  try { return await tavilySearch(q, n); } catch (e) { coolDown("search:tavily", String(e).includes("429") || String(e).includes("432") ? "kvota tugagan" : String(e)); return []; }
}
/** Vazifa taqsimoti: SearXNG (asosiy, bepul, cheksiz) → Brave → Bing (zaxira). */
export async function generalSearch(q: string, lang = "uz", n = 8): Promise<Source[]> {
  const sx = await searxWeb(q, n, lang === "uz" ? "auto" : lang);
  if (sx.length >= 3) return sx;
  if (env("BRAVE_API_KEY")) { try { const b = await braveSearch(q, n); if (b.length) return [...sx, ...b]; } catch { /* zaxira */ } }
  try { return [...sx, ...(await bingSearch(q, lang, n))]; } catch { return sx; }
}
export async function searchProbe(q: string) {
  const t0 = Date.now(); const t = await tavilySafe(q, 5); const t1 = Date.now();
  const x = await searxWeb(q, 5); const t2 = Date.now();
  let b: Source[] = []; try { b = await bingSearch(q, "en", 5); } catch { /* */ }
  return { tavily: { n: t.length, ms: t1 - t0, withText: t.filter((s) => (s.text ?? "").length > 300).length }, searxng: { n: x.length, ms: t2 - t1 }, bing: { n: b.length, ms: Date.now() - t2 }, status: await searchStatus() };
}
/** Qaysi qidiruvchi nimaga javob beradi — tekshiruv sahifasi uchun. */
export async function searchStatus() {
  const base = await searxBase();
  return {
    tavily: env("TAVILY_API_KEY") ? (isCool("search:tavily") ? "kvota/xato — vaqtincha chetda" : "tayyor (tekshirilgan izlanish: Study, Assignment, prezentatsiya faktlari)") : "kalit yo'q",
    searxng: base ? (isCool("search:searx") ? "javob bermadi — vaqtincha chetda" : "ulangan (chat qidiruvi, tezkor izlanish, rasmlar)") : "manzil kiritilmagan (admin → Sozlamalar → SearXNG manzili)",
    brave: env("BRAVE_API_KEY") ? "tayyor" : "kalit yo'q",
    bing: "zaxira", wikipedia: "doim",
  };
}

// ================================================================ Tekshirilgan manbalar (TZ-01, TZ-15, TZ-24)
const BAD = /porn|xxx|sex|xvideo|hentai|escort|casino|1xbet|mostbet|melbet|bet365|betting|gambl|slots?\b|dating|onlyfans|torrent|crack|keygen|warez|nsfw|adult/i;
const SPAMMY = /pinterest\.|facebook\.com|instagram\.com|tiktok\.com|vk\.com\/|ok\.ru|youtube\.com\/shorts|t\.me\/|quora\.com\/profile/i;
export type Checked = Source & { org?: string; date?: string; kind?: string };
export type ResearchResult = { sources: Checked[]; checked: number; wanted: number; rejected: number; debug?: any };
/** Nomzodlarni yig'adi, sahifani o'qiydi, AI hakam bilan mavzuga moslik/xavfsizlikni tekshiradi. judge — JSON qaytaruvchi LLM chaqiruvi. */
export async function verifiedResearch(opts: { question: string; queries: string[]; wiki?: Record<string, string>; urls?: string[]; lang?: string; wanted?: number; school?: boolean; judge: (prompt: string) => Promise<string> }): Promise<ResearchResult> {
  const wanted = opts.wanted ?? 10;
  const seen = new Set<string>();
  const cands: Checked[] = [];
  const add = (s: Checked) => {
    if (!s.url || BAD.test(s.url) || BAD.test(s.title) || SPAMMY.test(s.url)) return;
    const k = s.url.replace(/^https?:\/\/(www\.)?/, "").replace(/[#?].*$/, "").replace(/\/$/, "").toLowerCase();
    if (seen.has(k)) return;
    seen.add(k); cands.push(s);
  };
  const wikiPlan = Object.entries(opts.wiki ?? {}).filter(([L, t]) => ["en", "uz", "ru"].includes(L) && String(t ?? "").trim());
  if (!wikiPlan.length) wikiPlan.push(["en", opts.queries.find((q) => /^[\x00-\x7F]+$/.test(q)) ?? opts.queries[0]]);
  // Vazifa taqsimoti: eng muhim 2 so'rov — Tavily (sahifa matni bilan), qolganlari — SearXNG/Brave/Bing.
  const langOf = (q: string) => /site:\S+\.uz|[ʻ‘’]|o'|g'/.test(q) ? "uz" : "en";
  const engine = async (q: string, i: number) => {
    const t = i < 2 ? await tavilySafe(q, 8) : [];
    return t.length >= 3 ? t : [...t, ...(await generalSearch(q, langOf(q), 8))];
  };
  const direct: Checked[] = (opts.urls ?? []).filter((u) => /^https:\/\/[^\s]+$/.test(u)).slice(0, 5).map((u) => ({ title: u.replace(/^https:\/\/(www\.)?/, "").slice(0, 80), url: u }));
  const [bing, wikis] = await Promise.all([
    Promise.allSettled(opts.queries.slice(0, 4).map((q, i) => engine(q, i))),
    Promise.allSettled(wikiPlan.map(([L, t]) => wikiSearch(String(t), L, 3, true))),
  ]);
  for (const w of wikis) if (w.status === "fulfilled") for (const s of w.value) add(s);
  for (const d of direct) add(d);
  for (const b of bing) if (b.status === "fulfilled") for (const s of b.value) add(s);
  const pool = cands.slice(0, 24);
  const texts = await Promise.all(pool.map((s) => (s.text ? Promise.resolve(s.text) : fetchPage(s.url, 4500))));
  pool.forEach((s, i) => { s.text = texts[i] || ""; });
  const readable = pool.filter((s) => (s.text ?? "").length > 300 && !BAD.test((s.text ?? "").slice(0, 3000)));
  if (!readable.length) return { sources: [], checked: 0, wanted, rejected: pool.length };
  // AI hakam: mavzuga aloqadorlik, yoshga moslik, manba turi, takror
  let verdict: any[] = [];
  let raw = "";
  try {
    raw = await opts.judge(`Savol/mavzu: "${opts.question}"
${opts.school ? "Auditoriya: maktab o'quvchisi — yoshga nomunosib, reklama, qimor, kattalar uchun sahifalar QAT'IY rad etiladi." : ""}
Har bir sahifani tekshiring: matni shu savolga BEVOSITA aloqadormi (faqat bir xil so'z uchrashi yetmaydi; boshqa bank/tashkilot, transport, musiqa kabi aloqasiz mavzu — rad), xavfsiz va yoshga mosmi, qanday manba: official (davlat/rasmiy idora), primary (ilmiy tadqiqot, xalqaro tashkilot), edu, encyclopedia, news, other. Bir xil xabarning ko'chirmasi — faqat birinchisini oling.
Javob — FAQAT shu ixcham JSON (indekslar raqam): {"keep":[0,3],"kind":{"0":"encyclopedia","3":"official"},"org":{"3":"tashkilot nomi"},"date":{"3":"2024-05-01"}}

${readable.map((s, i) => `#${i} ${s.title}\nURL: ${s.url}\n${(s.text ?? "").slice(0, 700)}`).join("\n\n")}`);
    const body = raw.replace(/<think>[\s\S]*?<\/think>/g, "");
    const j = JSON.parse(body.slice(body.indexOf("{"), body.lastIndexOf("}") + 1));
    if (Array.isArray(j.items)) verdict = j.items;
    else verdict = (j.keep ?? []).map((n: any) => Number(n)).filter((n: number) => Number.isInteger(n)).map((i: number) => ({ i, relevant: true, safe: true, kind: j.kind?.[i] ?? j.kind?.[String(i)] ?? "other", org: j.org?.[i] ?? j.org?.[String(i)], date: j.date?.[i] ?? j.date?.[String(i)] }));
  } catch { verdict = []; /* hakam ishlamasa — tekshirilmagan manba ko'rsatilmaydi */ }
  const rank: Record<string, number> = { official: 0, primary: 1, edu: 2, encyclopedia: 3, news: 4, other: 5 };
  const ok = verdict.filter((v) => v && v.relevant && v.safe && !v.duplicate && readable[v.i])
    .sort((a, b) => (rank[a.kind] ?? 5) - (rank[b.kind] ?? 5))
    .map((v) => ({ ...readable[v.i], kind: v.kind, org: v.org || undefined, date: v.date || undefined }));
  return { sources: ok.slice(0, wanted), checked: readable.length, wanted, rejected: readable.length - ok.length, debug: { raw: raw.slice(0, 1500), titles: readable.map((r, i) => `#${i} ${r.title.slice(0, 70)} | ${r.url.slice(0, 80)} | ${(r.text ?? "").slice(0, 80)}`) } };
}

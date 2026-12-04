// AFEKS Design — internetdan izlanish: Bing + Wikipedia + manba sahifalarini o'qish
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

export async function wikiSearch(q: string, lang = "uz", n = 3): Promise<Source[]> {
  const langs = lang === "uz" ? ["uz", "ru", "en"] : lang === "ru" ? ["ru", "en"] : ["en"];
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
  const bing = await Promise.allSettled(queries.slice(0, 3).map((q) => bingSearch(q, lang, 6)));
  const wiki = await wikiSearch(queries[0], lang, 3).catch(() => []);
  for (const w of wiki) add(w);
  for (const b of bing) if (b.status === "fulfilled") for (const s of b.value) add(s);
  const top = results.filter((s) => !s.text).slice(0, Math.max(0, maxSources - wiki.length));
  const texts = await Promise.all(top.map((s) => fetchPage(s.url)));
  top.forEach((s, i) => { s.text = texts[i] || s.snippet || ""; });
  return results.filter((s) => (s.text ?? "").length > 120).slice(0, maxSources);
}

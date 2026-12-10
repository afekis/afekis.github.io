// Prezentatsiya va motion uchun REAL rasmlar: ochiq litsenziyali manbalardan qidiradi (rasm chizish shart emas).
// Openverse (CC litsenziyali, kalitsiz) · Wikimedia Commons (kalitsiz) · Pexels / Unsplash (kalit Vault'da bo'lsa).
// Har natijada muallif va litsenziya qaytadi — slaydda kichik atributsiya sifatida ko'rsatiladi.
import { env } from "./lib.ts";
import { searxSearch } from "./search.ts";

export type WebImage = { url: string; width: number; height: number; title: string; author: string; license: string; source_url: string; provider: string };

const UA = { "User-Agent": "AFEKS-Design/1.0 (https://afekis.github.io/afeks-design/; education)" };
const strip = (s: unknown) => String(s ?? "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim().slice(0, 120);

async function openverse(q: string, n: number): Promise<WebImage[]> {
  const u = `https://api.openverse.org/v1/images/?q=${encodeURIComponent(q)}&page_size=${Math.min(20, n * 3)}&mature=false&license_type=commercial,modification&size=large`;
  const r = await fetch(u, { headers: UA, signal: AbortSignal.timeout(9000) });
  if (!r.ok) throw new Error(`openverse ${r.status}`);
  const d = await r.json();
  return (d.results ?? []).filter((x: any) => x.url && (x.width ?? 0) >= 1000).map((x: any) => ({
    url: x.url, width: x.width, height: x.height, title: strip(x.title), author: strip(x.creator) || "noma'lum",
    license: `CC ${String(x.license ?? "").toUpperCase()} ${x.license_version ?? ""}`.trim(), source_url: x.foreign_landing_url ?? x.url, provider: "Openverse",
  }));
}

async function commons(q: string, n: number): Promise<WebImage[]> {
  const u = `https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=${Math.min(20, n * 3)}&gsrsearch=${encodeURIComponent(q + " filetype:bitmap")}&prop=imageinfo&iiprop=url|size|extmetadata&iiurlwidth=1920&origin=*`;
  const r = await fetch(u, { headers: UA, signal: AbortSignal.timeout(9000) });
  if (!r.ok) throw new Error(`commons ${r.status}`);
  const d = await r.json();
  const pages = Object.values(d.query?.pages ?? {}) as any[];
  pages.sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  return pages.map((p) => p.imageinfo?.[0]).filter((ii: any) => ii && (ii.width ?? 0) >= 1000 && /\.(jpe?g|png|webp)$/i.test(ii.url)).map((ii: any) => ({
    url: ii.thumburl ?? ii.url, width: ii.thumbwidth ?? ii.width, height: ii.thumbheight ?? ii.height,
    title: strip(ii.extmetadata?.ObjectName?.value), author: strip(ii.extmetadata?.Artist?.value) || "Wikimedia Commons",
    license: strip(ii.extmetadata?.LicenseShortName?.value) || "CC", source_url: ii.descriptionurl ?? ii.url, provider: "Wikimedia Commons",
  }));
}

async function pexels(q: string, n: number): Promise<WebImage[]> {
  const k = env("PEXELS_API_KEY");
  if (!k) return [];
  const r = await fetch(`https://api.pexels.com/v1/search?query=${encodeURIComponent(q)}&per_page=${n * 2}&orientation=landscape`, { headers: { Authorization: k }, signal: AbortSignal.timeout(9000) });
  if (!r.ok) throw new Error(`pexels ${r.status}`);
  const d = await r.json();
  return (d.photos ?? []).map((p: any) => ({ url: p.src?.large2x ?? p.src?.original, width: p.width, height: p.height, title: strip(p.alt), author: strip(p.photographer), license: "Pexels License", source_url: p.url, provider: "Pexels" }));
}

async function unsplash(q: string, n: number): Promise<WebImage[]> {
  const k = env("UNSPLASH_ACCESS_KEY");
  if (!k) return [];
  const r = await fetch(`https://api.unsplash.com/search/photos?query=${encodeURIComponent(q)}&per_page=${n * 2}&orientation=landscape`, { headers: { Authorization: `Client-ID ${k}` }, signal: AbortSignal.timeout(9000) });
  if (!r.ok) throw new Error(`unsplash ${r.status}`);
  const d = await r.json();
  return (d.results ?? []).map((p: any) => ({ url: `${p.urls?.raw}&w=1920&q=82&fm=jpg`, width: p.width, height: p.height, title: strip(p.alt_description), author: strip(p.user?.name), license: "Unsplash License", source_url: p.links?.html, provider: "Unsplash" }));
}

/** Kalit so'zlar bo'yicha yuqori sifatli real rasmlar. Avval kalitli fotobanklar (sifat yuqori), keyin ochiq arxivlar. */
/** SearXNG rasm qidiruvi (Google/Bing/DuckDuckGo rasmlari bir joyda). Litsenziyasi noma'lum — manba havolasi bilan ko'rsatiladi. */
async function searx(q: string, n: number): Promise<WebImage[]> {
  const rows = await searxSearch(q, n * 3, "images");
  return rows.filter((x: any) => /^https:\/\//.test(x.img_src ?? "") && !/\.svg(\?|$)|\.gif(\?|$)/i.test(x.img_src)).map((x: any) => {
    const [w, h] = String(x.resolution ?? "").split(/\s*[x×]\s*/).map(Number);
    return { url: x.img_src, width: w || 1200, height: h || 800, title: strip(x.title), author: strip(x.source || (x.url ? new URL(x.url).hostname.replace(/^www\./, "") : "") || x.engine || ""), license: "manba saytida", source_url: x.url ?? x.img_src, provider: "SearXNG" };
  }).filter((x: WebImage) => x.width >= 800);
}

export async function webImages(query: string, n = 6, exclude: string[] = []): Promise<WebImage[]> {
  const q = query.replace(/[^\p{L}\p{N}\s'-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 90);
  if (!q) return [];
  const all = await Promise.all([pexels(q, n), unsplash(q, n), commons(q, n), openverse(q, n), searx(q, n)].map((p) => p.catch(() => [] as WebImage[])));
  const seen = new Set(exclude);
  const out: WebImage[] = [];
  // provayderlarni aralashtirib, landshaft va katta rasmlarni oldinga
  const pool = all.flat().filter((x) => x.url && !seen.has(x.url));
  pool.sort((a, b) => score(b) - score(a));
  for (const x of pool) { if (seen.has(x.url)) continue; seen.add(x.url); out.push(x); if (out.length >= n) break; }
  return out;
}
const score = (x: WebImage) => {
  const r = x.width / Math.max(1, x.height);
  return (r >= 1.2 && r <= 2.1 ? 3 : r > 0.9 ? 1 : 0) + Math.min(3, x.width / 1000) + (x.provider === "Pexels" || x.provider === "Unsplash" ? 2 : 0) + (x.provider === "SearXNG" ? 1.5 : 0); // SearXNG (Google/Bing) — mavzuga eng mos
};

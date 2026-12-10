// Rasmlar — yaratish paneli + Pinterest uslubidagi lenta (Ilhom / Mening rasmlarim)
import { h, icon, state, sb, toast, api, ago, modal, myUsage, usageOf, leftOf } from "./core.js";
import { shell, needCredits } from "./shell.js";
import { aiBadge } from "./library.js";

let imgLeft = null;
const refreshLeft = async () => { try { imgLeft = leftOf(usageOf(await myUsage(), "image")); } catch { imgLeft = null; } };
const lbTitle = (p) => { const t = String(p ?? "").replace(/\s+/g, " ").trim(); if (!t) return "Rasm"; const w = t.split(" ").slice(0, 7).join(" "); return w.length < t.length ? w + "…" : w; };
const STYLES = [["", "Avtomatik"], ["photorealistic, 35mm photo, natural light", "Realistik"], ["cinematic, dramatic lighting, film grain", "Kinematik"], ["3D render, minimal, soft studio light", "3D"], ["anime illustration, vibrant", "Anime"], ["flat vector illustration", "Vektor"], ["minimal logo design, white background", "Logo"], ["e-commerce product photo, clean background", "Mahsulot"], ["watercolor painting", "Akvarel"], ["oil painting, impressionism", "Moybo‘yoq"]];
const ASPECTS = [["1:1", "1:1"], ["3:4", "3:4"], ["4:3", "4:3"], ["16:9", "16:9"], ["9:16", "9:16"]];
const IDEAS = ["Toshkent kechasi, neon chiroqlar, yomg‘irdan keyin", "Samarqand Registoni ustida tong, tuman", "Choyxonada choynak va non, issiq yorug‘lik", "Kosmonavt paxta dalasida, kinematik", "Minimal logotip: yashil barg va A harfi", "Qorli tog‘lardagi kichik yog‘och uy"];

function lightbox(g, list, onChange) {
  let idx = list.indexOf(g);
  const img = h("img", { alt: "" });
  const cap = h("p", { class: "lb-cap" });
  const meta = h("div", { class: "row" });
  const draw = () => {
    const it = list[idx];
    img.src = it.result_url; img.alt = it.prompt?.slice(0, 140) ?? "";
    cap.textContent = it.prompt ?? "";
    const ttl = m?.box?.querySelector("h3"); if (ttl) ttl.textContent = lbTitle(it.prompt); m?.box?.setAttribute("aria-label", lbTitle(it.prompt));
    const mine = it.user_id === state.user?.id;
    const pub = h("input", { type: "checkbox", checked: !!it.public });
    pub.onchange = async () => {
      const { error } = await sb.rpc("afeks_set_public", { p_id: it.id, p_public: pub.checked });
      if (error) { toast(error.message, "bad"); pub.checked = !pub.checked; return; }
      it.public = pub.checked; toast(pub.checked ? "Lentada hammaga ko‘rinadi" : "Faqat sizga ko‘rinadi"); onChange?.();
    };
    meta.replaceChildren(
      h("a", { class: "btn", href: it.result_url, download: "", target: "_blank", rel: "noopener" }, icon("download"), "Yuklab olish"),
      h("button", { class: "btn", type: "button", onclick: () => { navigator.clipboard.writeText(it.prompt ?? ""); toast("Prompt nusxalandi"); } }, icon("copy"), "Promptni olish"),
      h("button", { class: "btn", type: "button", onclick: () => { m.close(); window.dispatchEvent(new CustomEvent("afeks-remix", { detail: it.prompt })); } }, icon("refresh"), "Shunga o‘xshash"),
      mine ? h("label", { class: "row", style: { fontSize: "14px" } }, h("span", { class: "switch" }, pub, h("span", {})), "Lentada ulashish") : null,
      h("span", { class: "spacer" }), aiBadge(it), h("small", { class: "muted" }, `AI bilan yaratilgan${it.model ? " · " + it.model : ""} · ${ago(it.created_at)}`));
  };
  const nav = (d) => { idx = (idx + d + list.length) % list.length; draw(); };
  const m = modal(lbTitle(g.prompt), h("div", { class: "lb" },
    h("button", { class: "lb-nav l", type: "button", "aria-label": "Oldingi", onclick: () => nav(-1) }, icon("left")), img,
    h("button", { class: "lb-nav r", type: "button", "aria-label": "Keyingi", onclick: () => nav(1) }, icon("right"))), [h("div", { class: "col", style: { width: "100%" } }, cap, meta)]);
  m.box.classList.add("lb-box");
  const key = (e) => { if (!m.box.isConnected) return document.removeEventListener("keydown", key); if (e.key === "ArrowRight") nav(1); else if (e.key === "ArrowLeft") nav(-1); };
  document.addEventListener("keydown", key);
  draw();
}

function masonry(items, onChange) {
  if (!items.length) return h("p", { class: "muted", style: { padding: "30px 0" } }, "Bu yerda hali rasm yo‘q.");
  return h("div", { class: "masonry" }, items.map((g) => h("button", { type: "button", class: "m-item", onclick: () => lightbox(g, items, onChange) },
    h("img", { src: g.result_url, alt: g.prompt?.slice(0, 120) ?? "", loading: "lazy", decoding: "async", onerror: (e) => e.target.closest(".m-item")?.remove() }),
    aiBadge(g), h("span", { class: "m-cap" }, g.prompt?.slice(0, 90) ?? ""))));
}

export async function imageStudio() {
  const view = shell("image", "Rasmlar");
  const opts = { aspect: "1:1", count: 2, style: "", enhance: true, public: !!state.settings.autoPublic, series: false, frames: 4 };
  const prompt = h("textarea", { class: "gamma-input", rows: "2", placeholder: "Nimani chizamiz? Har qanday tilda yozing…" });
  const out = h("div", { class: "img-out" });
  const feed = h("div", {});
  const costLabel = h("span", {});
  const updCost = () => (costLabel.textContent = `${opts.count} ta rasm` + (imgLeft == null || imgLeft === Infinity ? "" : ` · ${imgLeft} qoldi`));
  refreshLeft().then(updCost);
  updCost();
  const btn = h("button", { class: "btn primary", type: "submit" }, icon("bolt"), "Yaratish · ", costLabel);
  const pill = (list, key, label, after) => h("select", { class: "pill-sel", "aria-label": label, onchange: (e) => { opts[key] = isNaN(+e.target.value) || key === "aspect" ? e.target.value : +e.target.value; after?.(); } },
    list.map(([v, l]) => h("option", { value: v, selected: v === opts[key] }, l)));
  const pubTog = h("label", { class: "tool-toggle" + (opts.public ? " on" : ""), title: "Yaratilgan rasmlar umumiy lentada ko‘rinsin", onclick: (e) => { e.preventDefault(); opts.public = !opts.public; e.currentTarget.classList.toggle("on", opts.public); } }, icon("globe"), h("span", {}, "Lentaga"));
  const enhTog = h("label", { class: "tool-toggle on", title: "Promptni AI bilan boyitish", onclick: (e) => { e.preventDefault(); opts.enhance = !opts.enhance; e.currentTarget.classList.toggle("on", opts.enhance); } }, icon("star"), h("span", {}, "Boyitish"));

  let tab = "explore";
  const tabs = h("div", { class: "seg" });
  const loadFeed = async () => {
    feed.replaceChildren(h("div", { class: "loading-box" }, h("div", { class: "spinner" }), h("span", {}, "Yuklanmoqda…")));
    let q = sb.from("generations").select("id,user_id,result_url,prompt,created_at,public").eq("kind", "image").eq("status", "ok").not("result_url", "is", null).order("created_at", { ascending: false }).limit(120);
    q = tab === "mine" ? q.eq("user_id", state.user.id) : q.eq("public", true);
    const { data, error } = await q;
    feed.replaceChildren(error ? h("div", { class: "notice bad" }, error.message) : masonry(data ?? [], loadFeed));
  };
  const drawTabs = () => tabs.replaceChildren(...[["explore", "Ilhom lentasi"], ["mine", "Mening rasmlarim"]].map(([v, l]) => h("button", { type: "button", class: v === tab ? "on" : "", onclick: () => { tab = v; drawTabs(); loadFeed(); } }, l)));
  drawTabs();

  // Lentali rasm: bitta g'oya → bir xil uslubdagi ketma-ket kadrlar
  const runSeries = async () => {
    btn.disabled = true;
    const strip = h("div", { class: "series-strip" });
    const head = h("div", { class: "series-head" }, h("div", { class: "spinner" }), h("span", {}, "Lenta rejasi tuzilmoqda: umumiy uslub, palitra va kadrlar…"));
    out.replaceChildren(h("div", { class: "series" }, head, strip));
    try {
      const plan = await api("image-series", { prompt: prompt.value, count: opts.frames, style: opts.style });
      head.replaceChildren(h("b", {}, plan.title || "Rasm lentasi"), h("small", { class: "muted" }, ` · ${plan.frames.length} kadr · bir xil uslub`));
      const cells = plan.frames.map((f, i) => {
        const c = h("figure", { class: "series-cell", style: { aspectRatio: opts.aspect.replace(":", "/") } }, h("div", { class: "m-item skel" }), h("figcaption", {}, `${i + 1}. ${f.caption}`));
        strip.append(c); return c;
      });
      const got = [];
      for (let i = 0; i < plan.frames.length; i++) {
        const f = plan.frames[i];
        try {
          const d = await api("image", { prompt: `${f.prompt}. ${plan.bible}`, aspect: opts.aspect, count: 1, enhance: false, public: opts.public, idem: crypto.randomUUID() });
          const url = d.images[0].url;
          got.push({ id: d.images[0].id, user_id: state.user.id, result_url: url, prompt: f.caption, created_at: new Date().toISOString() });
          cells[i].replaceChildren(h("button", { type: "button", class: "m-item", onclick: () => lightbox(got.find((g) => g.result_url === url), got, loadFeed) }, h("img", { src: url, alt: f.caption, loading: "lazy" })), h("figcaption", {}, `${i + 1}. ${f.caption}`));
        } catch (err) {
          cells[i].replaceChildren(h("div", { class: "m-item noimg" }, h("small", {}, err.message)), h("figcaption", {}, `${i + 1}. ${f.caption}`));
          if (["limit_h6", "limit_d7", "plan"].includes(err.code)) { needCredits(err); break; }
          if (/kvota|band/i.test(err.message)) { toast(err.message, "bad"); break; }
        }
      }
      if (got.length) loadFeed();
    } catch (err) { out.replaceChildren(h("div", { class: "notice bad" }, err.message)); needCredits(err); }
    finally { btn.disabled = false; refreshLeft().then(updCost); }
  };

  const form = h("form", { class: "gamma-box", onsubmit: async (e) => {
    e.preventDefault();
    if (!prompt.value.trim()) return prompt.focus();
    if (opts.series) return runSeries();
    btn.disabled = true;
    out.replaceChildren(h("div", { class: "masonry" }, Array.from({ length: opts.count }, () => h("div", { class: "m-item skel", style: { aspectRatio: opts.aspect.replace(":", "/") } }))));
    try {
      const d = await api("image", { prompt: prompt.value, aspect: opts.aspect, count: opts.count, style: opts.style, enhance: opts.enhance, public: opts.public });
      const items = d.images.map((i) => ({ id: i.id, user_id: state.user.id, result_url: i.url, prompt: d.prompt, created_at: new Date().toISOString(), public: opts.public }));
      out.replaceChildren(masonry(items, loadFeed));
      if (tab === "mine" || opts.public) loadFeed();
    } catch (err) { out.replaceChildren(h("div", { class: "notice bad" }, err.message)); needCredits(err); }
    finally { btn.disabled = false; refreshLeft().then(updCost); }
  } }, prompt,
    h("div", { class: "row", style: { gap: "8px" } },
      pill(STYLES, "style", "Uslub"), pill(ASPECTS, "aspect", "O‘lcham"),
      h("select", { class: "pill-sel", "aria-label": "Rejim", onchange: (e) => { const v = e.target.value; opts.series = v.startsWith("s"); if (opts.series) opts.frames = +v.slice(1); else opts.count = +v; costLabel.textContent = opts.series ? `lenta · ${opts.frames} kadr` : ""; if (!opts.series) updCost(); } },
        [["1", "1 ta rasm"], ["2", "2 ta rasm"], ["3", "3 ta rasm"], ["4", "4 ta rasm"], ["s4", "Lenta · 4 kadr"], ["s5", "Lenta · 5 kadr"], ["s6", "Lenta · 6 kadr"]].map(([v, l]) => h("option", { value: v, selected: v === String(opts.count) }, l))),
      enhTog, pubTog, h("span", { class: "spacer" }), btn));
  prompt.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); } });
  const remix = (e) => { prompt.value = e.detail ?? ""; prompt.focus(); view.scrollTop = 0; };
  window.addEventListener("afeks-remix", remix);
  window.addEventListener("hashchange", () => window.removeEventListener("afeks-remix", remix), { once: true });

  view.append(h("div", { class: "wrap wide" },
    h("div", { class: "gamma-hero" }, h("h1", {}, "Rasm yarating"), h("p", { class: "muted" }, "Tasvirlab bering — AFEKS uni bir necha soniyada chizadi."), form,
      h("div", { class: "quick" }, IDEAS.map((t) => h("button", { type: "button", class: "chip", onclick: () => { prompt.value = t; prompt.focus(); } }, t)))),
    out,
    h("div", { class: "row", style: { margin: "28px 0 14px" } }, tabs, h("span", { class: "spacer" }), h("small", { class: "muted" }, "Prezentatsiya va video rasmlari bu yerda ko‘rinmaydi")),
    feed));
  loadFeed();
  const sp = sessionStorage.getItem("afeks-image-topic");
  if (sp) { sessionStorage.removeItem("afeks-image-topic"); prompt.value = sp; }
  prompt.focus();
}

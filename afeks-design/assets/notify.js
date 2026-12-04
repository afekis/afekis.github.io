// Admin yuborgan shaxsiy xabar / takliflar va Free tarif reklamasi
import { h, icon, state, sb, toast } from "./core.js";

let polling = null, showing = false;

export async function notifications() {
  if (!polling) polling = setInterval(notifications, 5 * 60_000);
  if (showing || !state.user) return;
  const { data: list } = await sb.from("notifications").select("*").order("send_at", { ascending: false }).limit(10);
  if (!list?.length) return;
  const { data: reads } = await sb.from("notification_reads").select("notification_id").in("notification_id", list.map((n) => n.id));
  const seen = new Set((reads ?? []).map((r) => r.notification_id));
  const n = list.find((x) => !seen.has(x.id));
  if (n) show(n);
}

function show(n) {
  showing = true;
  const mark = (clicked = false) => sb.from("notification_reads").upsert({ notification_id: n.id, user_id: state.user.id, clicked }).then(() => {});
  const close = () => { bg.remove(); showing = false; mark(); setTimeout(notifications, 400); };
  const label = { offer: "Siz uchun taklif", update: "Yangilik", message: "Xabar" }[n.kind] ?? "Xabar";
  const bg = h("div", { class: "modal-bg", onclick: (e) => { if (e.target === bg) close(); } },
    h("div", { class: "modal notif", role: "dialog", "aria-modal": "true", "aria-label": n.title },
      h("div", { class: "row" }, h("span", { class: "badge acc" }, n.kind === "offer" ? "🎁 " : "", label), h("span", { class: "spacer" }),
        h("button", { class: "icon-btn", type: "button", "aria-label": "Yopish", onclick: close }, icon("x"))),
      h("h3", { class: "notif-title" }, n.title),
      n.body ? h("p", { class: "notif-body" }, n.body) : null,
      n.promo_code ? h("button", { class: "notif-code", type: "button", title: "Nusxalash", onclick: () => { navigator.clipboard.writeText(n.promo_code); toast("Promo-kod nusxalandi"); } }, h("span", {}, "Promo-kod"), h("b", {}, n.promo_code), icon("copy")) : null,
      h("div", { class: "row", style: { justifyContent: "flex-end" } },
        h("button", { class: "btn ghost", type: "button", onclick: close }, "Keyinroq"),
        n.cta_url ? h("a", { class: "btn primary", href: n.cta_url, target: n.cta_url.includes("afeks-design") ? "_self" : "_blank", rel: "noopener", onclick: () => { mark(true); bg.remove(); showing = false; } }, n.cta_label || "Ochish") : null)));
  document.body.append(bg);
}

// ---------------------------------------------------------------- reklama (ChatGPT uslubida, javob ostida)
let adsCache = null, adsAt = 0;
export async function maybeAd(afterEl) {
  if (!state.user || !["free"].includes(state.profile?.plan ?? "free")) return;
  if (!adsCache || Date.now() - adsAt > 5 * 60_000) {
    const [{ data: ads }, { data: views }] = await Promise.all([sb.from("ads").select("*").limit(30), sb.from("ad_views").select("ad_id")]);
    const seen = new Set((views ?? []).map((v) => v.ad_id));
    adsCache = (ads ?? []).filter((a) => !seen.has(a.id));
    adsAt = Date.now();
  }
  if (!adsCache.length || document.querySelector(".ad-card")) return;
  const ad = adsCache.splice(Math.floor(Math.random() * adsCache.length), 1)[0];
  sb.rpc("afeks_ad_seen", { p_ad: ad.id, p_click: false }).then(() => {});
  const ttl = Math.min(600, Math.max(60, ad.display_seconds || 150)) * 1000;
  const card = h("div", { class: "ad-card" },
    h("div", { class: "ad-head" }, h("span", {}, "Homiy"), ad.advertiser ? h("span", { class: "muted" }, "· " + ad.advertiser) : null, h("span", { class: "spacer" }),
      h("button", { class: "ad-x", type: "button", "aria-label": "Reklamani yopish", onclick: () => hide() }, icon("x"))),
    h("a", { class: "ad-main", href: ad.url, target: "_blank", rel: "noopener sponsored", onclick: () => sb.rpc("afeks_ad_seen", { p_ad: ad.id, p_click: true }) },
      ad.image_url ? h("img", { src: ad.image_url, alt: "", loading: "lazy" }) : null,
      h("div", { class: "ad-txt" }, h("b", {}, ad.title), ad.body ? h("p", {}, ad.body) : null, h("span", { class: "ad-cta" }, ad.cta_label || "Batafsil", " →"))),
    h("i", { class: "ad-timer", style: { animationDuration: ttl + "ms" } }));
  const hide = () => { card.classList.add("leaving"); setTimeout(() => card.remove(), 450); };
  afterEl.append(card);
  setTimeout(hide, ttl);
}

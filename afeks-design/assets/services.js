// AFEKS Xizmatlar markazi — barcha imkoniyatlar bir joyda, guruhlab; ulangan tashqi serverlar holati bilan.
import { h, icon, state, myUsage, usageOf } from "./core.js";
import { shell } from "./shell.js";

const GROUPS = [
  ["Yaratish", [
    ["/image", "image", "Rasmlar", "Matndan rasm, lenta (3–6 kadr) va uslublar.", "image"],
    ["/video", "video", "AI video", "Bog‘liq sahnali video, diktor ovozi bilan.", "video"],
    ["/video", "play", "Motion video", "Remotion · Blender · Python bilan animatsiya.", "motion"],
    ["/slides", "slides", "Prezentatsiya", "Gamma uslubidagi lenta, internetdan rasmlar, PPTX.", "slides"],
    ["/voice", "wave", "Ovoz studiyasi", "Matndan nutq va o‘z ovozingizni klonlash.", "voice", "Yangi"],
  ]],
  ["O‘qish", [
    ["/study", "star", "Study", "5 bosqich: maqola → video dars → kurator → test → natija.", "study", "Beta"],
    ["/assignments", "book", "Assignment", "Manbali referat, esse va mustaqil ish.", "research"],
  ]],
  ["Muloqot", [
    ["/app", "chat", "Chat", "AFEKS modellari va premium modellar.", "chat"],
    ["/app?voice=1", "mic", "Ovozli suhbat", "Gapiring — AFEKS ovoz bilan javob beradi.", null],
  ]],
  ["Ish joyi", [
    ["/library", "folder", "Loyihalar", "Hamma ishlaringiz va jarayondagi vazifalar.", null],
    ["/settings/usage", "bolt", "Limitlar", "Har xizmat bo‘yicha 6 soat / 7 kunlik limit.", null],
  ]],
];

const SERVERS = [
  ["voicestudio_url", "Ovoz klonlash (VoiceStudio)", "wave"],
  ["clone_url", "Ovoz klonlash (Colab F5-TTS)", "mic"],
  ["searx_url", "SearXNG qidiruv", "search"],
  ["render_url", "Video render (Remotion/Blender)", "video"],
  ["colab_url", "GPU server (Wan video, FLUX)", "bolt"],
];

export async function servicesView() {
  const view = shell("services", "Xizmatlar");
  const usage = await myUsage().catch(() => null);
  const left = (f) => {
    if (!f || !usage) return null;
    const u = usageOf(usage, f);
    if (!u || (!u.h6 && !u.d7)) return h("small", { class: "svc-lim muted" }, "Tarifingizda yo‘q");
    const free = Math.max(0, Math.min(u.h6 - u.used_h6, u.d7 - u.used_d7));
    return h("small", { class: "svc-lim" + (free <= 0 ? " bad-txt" : "") }, `Hozir: ${Math.round(free)} ${u.unit ?? ""}`);
  };
  view.append(h("div", { class: "wrap svc" },
    h("h1", { style: { margin: "0 0 4px" } }, "Xizmatlar"),
    h("p", { class: "muted", style: { margin: "0 0 18px" } }, "AFEKS Design’dagi barcha imkoniyatlar. Kerakli xizmatni tanlang."),
    ...GROUPS.map(([g, items]) => h("section", { class: "svc-group" },
      h("h2", { class: "sec-title" }, g),
      h("div", { class: "svc-grid" }, items.map(([href, ic, name, d, feat, badge]) => h("a", { class: "svc-card", href: "#" + href },
        h("span", { class: "svc-ic" }, icon(ic)),
        h("span", { class: "col", style: { gap: "4px", minWidth: 0 } },
          h("b", { class: "row", style: { gap: "6px" } }, name, badge ? h("span", { class: "nav-badge" }, badge) : null),
          h("small", { class: "muted" }, d), left(feat))))))),
    h("section", { class: "svc-group" },
      h("h2", { class: "sec-title" }, "Ulangan serverlar"),
      h("p", { class: "muted", style: { marginTop: 0 } }, "O‘z serverlaringizda ishlaydigan qo‘shimcha xizmatlar. Ular ulanmasa, AFEKS bepul zaxira yo‘llar bilan ishlayveradi."),
      h("div", { class: "svc-servers" }, SERVERS.map(([k, name, ic]) => {
        const on = !!String(state.appSettings[k] ?? "").trim();
        return h("div", { class: "svc-srv" }, icon(ic), h("span", { class: "grow" }, name), h("span", { class: "vs-status" + (on ? " on" : "") }, h("i"), on ? "Ulangan" : "Ulanmagan"));
      })))));
}

// AFEKS Design — boshlashdan oldin savollarni ketma-ket berish (Study va prezentatsiya).
// Mavzuga qarab AI 2-4 ta savol tuzadi; har biri alohida qadamda, tayyor variant yoki o'z javobi bilan.
import { h, icon, api, modal } from "./core.js";

/** Javoblar matnini qaytaradi ("Savol: javob" qatorlari). Bekor qilinsa — null. Savol olinmasa — "". */
export async function askIntake(mode, topic, known = {}) {
  const loading = modal(mode === "slides" ? "Prezentatsiyani aniqlashtiramiz" : "Darsni sizga moslaymiz",
    h("div", { class: "row", style: { gap: "10px", padding: "10px 0" } }, h("div", { class: "spinner" }), h("span", { class: "muted" }, "Mavzuga mos savollar tayyorlanmoqda…")));
  let qs = [];
  try { qs = (await api("intake", { mode, topic, known })).questions ?? []; } catch { qs = []; }
  loading.close();
  if (!qs.length) return "";

  return await new Promise((resolve) => {
    const ans = qs.map(() => "");
    let i = 0, done = false;
    const body = h("div", { class: "intake" });
    const m = modal(mode === "slides" ? "Prezentatsiyani aniqlashtiramiz" : "Darsni sizga moslaymiz", body);
    m.box.classList.add("intake-box");
    const finish = (val) => { if (done) return; done = true; m.close(); resolve(val); };
    // modal yopilsa (X yoki fon) — bekor qilindi
    const obs = new MutationObserver(() => { if (!m.box.isConnected) { obs.disconnect(); finish(null); } });
    obs.observe(document.body, { childList: true, subtree: true });

    const result = () => qs.map((q, k) => (ans[k] ? `${q.q} — ${ans[k]}` : "")).filter(Boolean).join("\n");
    const next = () => { if (i < qs.length - 1) { i++; draw(); } else { obs.disconnect(); finish(result()); } };

    const draw = () => {
      const q = qs[i];
      const own = h("input", { class: "input", value: q.options.includes(ans[i]) ? "" : ans[i], placeholder: q.placeholder || "O‘z javobingizni yozing…", "aria-label": "O‘z javobingiz",
        oninput: (e) => { ans[i] = e.target.value; body.querySelectorAll(".intake-opt").forEach((b) => b.classList.remove("on")); },
        onkeydown: (e) => { if (e.key === "Enter" && own.value.trim()) next(); } });
      body.replaceChildren(
        h("div", { class: "intake-steps", "aria-hidden": "true" }, qs.map((_, k) => h("i", { class: k < i ? "done" : k === i ? "on" : "" }))),
        h("small", { class: "muted" }, `${i + 1}-savol / ${qs.length}`),
        h("h3", { class: "intake-q" }, q.q),
        q.options.length ? h("div", { class: "intake-opts" }, q.options.map((o) => h("button", { type: "button", class: "intake-opt" + (ans[i] === o ? " on" : ""), onclick: () => { ans[i] = o; next(); } }, o))) : null,
        own,
        h("div", { class: "row", style: { marginTop: "6px" } },
          i > 0 ? h("button", { class: "btn ghost", type: "button", onclick: () => { i--; draw(); } }, icon("left"), "Orqaga") : null,
          h("span", { class: "spacer" }),
          h("button", { class: "btn ghost", type: "button", onclick: () => { ans[i] = ""; next(); } }, "O‘tkazib yuborish"),
          h("button", { class: "btn primary", type: "button", onclick: next }, i < qs.length - 1 ? "Keyingisi" : "Boshlash", icon("right"))));
      setTimeout(() => (q.options.length ? body.querySelector(".intake-opt") : own)?.focus(), 30);
    };
    draw();
  });
}

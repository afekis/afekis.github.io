// Birinchi kirishdan keyin: "Promo-kodingiz bormi?" (o'tkazib yuborish mumkin)
import { h, icon, state, sb, saveSettings, loadProfile, displayName } from "./core.js";
import { renderSidebar } from "./shell.js";
import { notifications } from "./notify.js";

let shown = false;
export function onboarding() {
  if (shown || state.settings.onboarded || document.querySelector(".onb")) return;
  shown = true;
  const done = async () => { bg.remove(); await saveSettings({ onboarded: true }); notifications(); };
  const code = h("input", { class: "input", placeholder: "PROMO-KOD", autocomplete: "off", style: { textTransform: "uppercase", textAlign: "center", fontSize: "18px", letterSpacing: ".08em" }, "aria-label": "Promo-kod" });
  const msg = h("div", {});
  const btn = h("button", { class: "btn primary lg", type: "submit", style: { width: "100%" } }, icon("gift"), "Faollashtirish");
  const form = h("form", { class: "col", style: { gap: "10px" }, onsubmit: async (e) => {
    e.preventDefault();
    if (!code.value.trim()) return code.focus();
    btn.disabled = true;
    const { data, error } = await sb.rpc("afeks_redeem_promo", { p_code: code.value.trim() });
    btn.disabled = false;
    if (error || !data?.ok) { msg.replaceChildren(h("div", { class: "notice bad" }, error?.message ?? data?.error ?? "Kod qabul qilinmadi")); return; }
    await loadProfile(); renderSidebar();
    msg.replaceChildren(h("div", { class: "notice" }, `Ajoyib! +${data.credits} kredit${data.plan ? ` va ${String(data.plan).toUpperCase()} tarif ${data.plan_days} kunga` : ""} qo‘shildi.`));
    setTimeout(done, 1600);
  } }, code, btn, msg);
  const bg = h("div", { class: "modal-bg onb" },
    h("div", { class: "modal", role: "dialog", "aria-modal": "true", "aria-label": "Promo-kod", style: { textAlign: "center", width: "min(440px,100%)" } },
      h("div", { class: "onb-ic" }, icon("gift")),
      h("h3", { style: { fontSize: "22px", margin: "6px 0 4px" } }, `Xush kelibsiz, ${displayName()}!`),
      h("p", { class: "muted", style: { margin: "0 0 14px" } }, "Promo-kodingiz bormi? Uni kiriting — bonus kredit yoki Pro tarif olasiz."),
      form,
      h("button", { class: "btn ghost", type: "button", onclick: done, style: { marginTop: "6px" } }, "Promo-kodim yo‘q — o‘tkazib yuborish")));
  document.body.append(bg);
  setTimeout(() => code.focus(), 50);
}

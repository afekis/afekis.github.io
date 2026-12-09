// Birinchi kirishdan keyin: "Promo kodingiz bormi?" (o'tkazib yuborish mumkin)
import { h, icon, state, saveSettings, displayName } from "./core.js";
import { notifications } from "./notify.js";
import { promoForm } from "./settings.js";

let shown = false;
export function onboarding() {
  if (shown || state.settings.onboarded || document.querySelector(".onb")) return;
  shown = true;
  const done = async () => { bg.remove(); await saveSettings({ onboarded: true }); notifications(); };
  const bg = h("div", { class: "modal-bg onb" },
    h("div", { class: "modal", role: "dialog", "aria-modal": "true", "aria-label": "Promo kod", style: { textAlign: "center", width: "min(460px,100%)" } },
      h("div", { class: "onb-ic" }, icon("gift")),
      h("h3", { style: { fontSize: "22px", margin: "6px 0 4px" } }, displayName() ? `Xush kelibsiz, ${displayName()}!` : "Xush kelibsiz!"),
      h("p", { class: "muted", style: { margin: "0 0 14px" } }, "Promo kodingiz bormi? Kiriting — avval nima berishini ko‘rasiz, keyin faollashtirasiz."),
      h("div", { style: { display: "flex", justifyContent: "center" } }, promoForm(() => setTimeout(done, 1800))),
      h("button", { class: "btn ghost", type: "button", onclick: done, style: { marginTop: "6px" } }, "Promo kodim yo‘q — o‘tkazib yuborish")));
  document.body.append(bg);
  setTimeout(() => bg.querySelector("input")?.focus(), 50);
}

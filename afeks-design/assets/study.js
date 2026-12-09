// Study — hozircha "Tez orada" (TZ-20): ishlamaydigan tugma va limit sarfi yo'q
import { h, icon, state, saveSettings, toast } from "./core.js";
import { shell } from "./shell.js";

export function studyView() {
  const view = shell("study", "Study");
  const on = !!state.settings.studyNotify;
  const btn = h("button", { class: "btn" + (on ? "" : " primary"), type: "button", onclick: async () => {
    const v = !state.settings.studyNotify;
    await saveSettings({ studyNotify: v });
    toast(v ? "Study ishga tushganda xabar beramiz. Istalgan vaqtda bekor qilishingiz mumkin." : "Xabarnoma bekor qilindi.");
    studyView();
  } }, icon(on ? "x" : "bolt"), on ? "Xabarnomani bekor qilish" : "Ishga tushganda xabar bering");
  view.append(h("div", { class: "wrap" }, h("div", { class: "study-soon" },
    h("span", { class: "badge acc" }, "Tez orada"),
    h("h1", {}, "Study"),
    h("p", { class: "muted" }, "Mavzularni bosqichma-bosqich, vizual Canvasda tushuntiradigan o‘quv bo‘limi. Hozircha ishlamaydi — dars boshlash tugmasi yo‘q va limit sarflanmaydi."),
    h("div", { class: "study-grid" },
      [["Vizual Canvas", "Mavzu sxema, rasm va misollar bilan qadamma-qadam ochiladi."], ["Savol-javob", "Har qadamdan keyin tushunganingizni tekshiruvchi savollar."], ["Kunlik reja", "Bitta mavzu yoki kunlik dars rejasi."], ["AI video dars", "Mavzuni qisqa video orqali tushuntirish."]]
        .map(([t, d]) => h("div", { class: "study-card" }, h("b", {}, t), h("p", {}, d)))),
    h("p", { class: "muted", style: { fontSize: "13px" } }, "Kontent yoshga mos, manbali va o‘zbekcha bo‘ladi. “Tayyor” deb faqat sinovlardan keyin e’lon qilinadi."),
    btn)));
}

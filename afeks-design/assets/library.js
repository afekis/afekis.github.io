// AFEKS Design — Loyiha kutubxonasi (TZ-31) va jarayondagi ishlar markazi (TZ-32).
// Hamma narsa akkauntga bog'langan bulutda saqlanadi — telefon, kompyuter yoki ilovada bir xil ko'rinadi.
import { sb, state, h, icon, toast, modal, ago, api } from "./core.js";
import { shell } from "./shell.js";

const TABS = [
  ["all", "Hammasi"], ["chat", "Chatlar"], ["slides", "Prezentatsiyalar"], ["assign", "Assignmentlar"],
  ["study", "Study"], ["image", "Rasmlar"], ["video", "Videolar"],
];
const KIND_LABEL = { chat: "Chat", slides: "Prezentatsiya", assign: "Assignment", study: "Study", image: "Rasm", video: "Video" };
const KIND_ICON = { chat: "chat", slides: "slides", assign: "book", study: "star", image: "image", video: "video" };
const JOB_LABEL = { video: "AI video", research: "Assignment izlanishi", motion_render: "Video render", study: "Study" };
const JOB_STATUS = { queued: "Navbatda", generating: "Tayyorlanmoqda", running: "Tayyorlanmoqda", done: "Tayyor", cancelled: "Bekor qilindi", error: "Xato", stale: "To‘xtab qolgan" };
const LIVE = ["queued", "generating", "running"];

/** AI kelib chiqishi belgisi (TZ-34): qaysi model, qachon yaratilgani. */
export function aiBadge(g) {
  const model = g.model && !["montaj", "web"].includes(g.model) ? ` · ${g.model}` : "";
  return h("span", { class: "ai-badge", title: `AI bilan yaratilgan${model}. ${g.created_at ? new Date(g.created_at).toLocaleString("uz") : ""}` }, icon("star"), "AI");
}

async function loadItems() {
  const uid = state.user.id;
  const q = (t, cols, order = "updated_at") => sb.from(t).select(cols).eq("user_id", uid).order(order, { ascending: false }).limit(120);
  const [chats, decks, asg, study, gens] = await Promise.all([
    q("chats", "id,title,mode,updated_at"),
    q("decks", "id,title,updated_at,data"),
    q("assignments", "id,topic,kind,status,created_at", "created_at"),
    q("study_lessons", "id,topic,level,progress,updated_at"),
    sb.from("generations").select("id,kind,model,prompt,result_url,created_at,user_id,public").eq("user_id", uid).eq("status", "ok")
      .in("kind", ["image", "video", "video_shot"]).not("result_url", "is", null).order("created_at", { ascending: false }).limit(200),
  ]);
  const out = [];
  for (const c of chats.data ?? []) out.push({ kind: "chat", id: c.id, title: c.title || "Chat", at: c.updated_at, href: "#/c/" + c.id });
  for (const d of decks.data ?? []) out.push({ kind: "slides", id: d.id, title: d.title || "Prezentatsiya", at: d.updated_at, href: "#/slides/" + d.id, sub: `${d.data?.slides?.length ?? 0} slayd`, thumb: d.data?.slides?.find((s) => s.image)?.image });
  for (const a of asg.data ?? []) out.push({ kind: "assign", id: a.id, title: a.topic, at: a.created_at, href: "#/assignments/" + a.id, sub: [a.kind, a.status === "done" ? "tayyor" : a.status].filter(Boolean).join(" · ") });
  for (const s of study.data ?? []) out.push({ kind: "study", id: s.id, title: s.topic, at: s.updated_at, href: "#/study/" + s.id, sub: s.progress?.done ? `yakunlangan · ${s.progress?.report?.mastery ?? ""}%` : `${Math.min(s.progress?.stage ?? 1, 5)}/5 bosqich` });
  for (const g of gens.data ?? []) {
    const vid = g.kind !== "image" || /\.(mp4|webm)(\?|$)/i.test(g.result_url);
    out.push({ kind: vid ? "video" : "image", id: g.id, title: (g.prompt ?? "").slice(0, 90) || (vid ? "Video" : "Rasm"), at: g.created_at, url: g.result_url, gen: g, sub: vid && g.kind === "video_shot" ? "video lavha" : "" });
  }
  return out.sort((a, b) => String(b.at).localeCompare(String(a.at)));
}

function mediaModal(it) {
  const media = it.kind === "video" ? h("video", { src: it.url, controls: true, playsinline: true, style: { width: "100%", maxHeight: "70vh", borderRadius: "12px", background: "#000" } })
    : h("img", { src: it.url, alt: it.title, style: { width: "100%", maxHeight: "70vh", objectFit: "contain", borderRadius: "12px" } });
  const m = modal(it.kind === "video" ? "Video" : "Rasm", h("div", { class: "col" }, media,
    h("p", { class: "muted", style: { margin: 0, fontSize: "14px" } }, it.gen?.prompt ?? ""),
    h("div", { class: "row" }, aiBadge(it.gen ?? {}), h("small", { class: "muted" }, `AI bilan yaratilgan${it.gen?.model ? " · " + it.gen.model : ""} · ${ago(it.at)}`))),
  [h("a", { class: "btn primary", href: it.url, download: "", target: "_blank", rel: "noopener" }, icon("download"), "Yuklab olish"),
   h("button", { class: "btn", type: "button", onclick: () => { navigator.clipboard.writeText(it.url); toast("Havola nusxalandi"); } }, icon("copy"), "Havola")]);
  m.box.classList.add("lb-box");
}

function card(it) {
  const media = it.url
    ? (it.kind === "video" ? h("video", { src: it.url + "#t=0.5", muted: true, preload: "metadata", playsinline: true }) : h("img", { src: it.url, alt: "", loading: "lazy" }))
    : it.thumb ? h("img", { src: it.thumb, alt: "", loading: "lazy" }) : h("div", { class: "lib-ico" }, icon(KIND_ICON[it.kind]));
  const inner = [
    h("div", { class: "lib-thumb" }, media, it.url ? aiBadge(it.gen) : null),
    h("div", { class: "lib-meta" },
      h("span", { class: "lib-kind" }, icon(KIND_ICON[it.kind]), KIND_LABEL[it.kind]),
      h("b", { class: "lib-title" }, it.title),
      h("small", { class: "muted" }, [it.sub, ago(it.at)].filter(Boolean).join(" · "))),
  ];
  return it.href ? h("a", { class: "lib-card", href: it.href }, ...inner)
    : h("button", { class: "lib-card", type: "button", onclick: () => mediaModal(it) }, ...inner);
}

/** Jarayondagi ishlar: holat, bosqich, foiz va bekor qilish tugmasi. */
export async function jobsPanel(box, { onlyLive = false } = {}) {
  let r;
  try { r = await api("jobs", {}); } catch (e) { box.replaceChildren(h("p", { class: "muted" }, e.message)); return; }
  const jobs = (r.jobs ?? []).filter((j) => !onlyLive || LIVE.includes(j.status));
  if (!jobs.length) { box.replaceChildren(onlyLive ? "" : h("p", { class: "muted", style: { margin: 0 } }, "Hozir jarayonda ish yo‘q.")); return jobs; }
  box.replaceChildren(...jobs.map((j) => {
    const pct = j.total_units > 0 ? Math.min(100, Math.round((Number(j.done_units) / Number(j.total_units)) * 100)) : null;
    const live = LIVE.includes(j.status);
    const title = j.data?.topic || j.data?.title || j.data?.prompt || "";
    return h("div", { class: "job-row" + (live ? " live" : "") },
      h("div", { class: "col grow", style: { gap: "4px", minWidth: 0 } },
        h("div", { class: "row", style: { gap: "8px" } }, h("b", {}, JOB_LABEL[j.kind] ?? j.kind), h("span", { class: "job-st st-" + j.status }, JOB_STATUS[j.status] ?? j.status), h("small", { class: "muted" }, ago(j.updated_at ?? j.created_at))),
        title ? h("small", { class: "muted lib-title" }, String(title).slice(0, 120)) : null,
        live ? h("div", { class: "job-bar" }, h("i", { style: { width: (pct ?? 8) + "%" } })) : null,
        live && j.stage ? h("small", { class: "muted" }, `Bosqich: ${j.stage}${pct != null ? ` · ${pct}%` : ""}`) : null,
        j.status === "error" && j.error ? h("small", { class: "bad-txt" }, String(j.error).slice(0, 160)) : null),
      live ? h("button", { class: "btn sm danger", type: "button", onclick: async (e) => {
        e.currentTarget.disabled = true;
        try { await api("job-cancel", { job_id: j.id }); toast("Ish bekor qilindi. Ishlatilmagan limit qaytarildi."); }
        catch (er) { toast(er.message, "bad"); }
        jobsPanel(box, { onlyLive });
      } }, icon("x"), "Bekor qilish") : null);
  }));
  return jobs;
}

export async function libraryView() {
  const view = shell("library", "Loyihalar");
  const wrap = h("div", { class: "wrap" });
  view.append(wrap);
  let tab = sessionStorage.getItem("afeks-lib-tab") || "all", items = [], term = (sessionStorage.getItem("afeks-lib-q") ?? "").toLowerCase();
  sessionStorage.removeItem("afeks-lib-q");
  const grid = h("div", { class: "lib-grid" }, h("div", { class: "spinner" }));
  const jobsBox = h("div", { class: "col", style: { gap: "8px" } });
  const tabs = h("div", { class: "tabs", role: "tablist" });
  const search = h("input", { class: "input", type: "search", placeholder: "Kutubxonadan qidirish…", "aria-label": "Qidirish", value: term, oninput: (e) => { term = e.target.value.trim().toLowerCase(); draw(); } });
  const draw = () => {
    tabs.replaceChildren(...TABS.map(([k, l]) => h("button", { type: "button", role: "tab", class: tab === k ? "on" : "", onclick: () => { tab = k; sessionStorage.setItem("afeks-lib-tab", k); draw(); } },
      l, h("small", { class: "muted" }, " " + (k === "all" ? items.length : items.filter((x) => x.kind === k).length)))));
    const list = items.filter((x) => (tab === "all" || x.kind === tab) && (!term || String(x.title).toLowerCase().includes(term)));
    grid.replaceChildren(...(list.length ? list.slice(0, 240).map(card) : [h("p", { class: "muted", style: { padding: "30px 0" } }, term ? "Hech narsa topilmadi." : "Bu bo‘limda hali hech narsa yo‘q.")]));
  };
  wrap.append(
    h("div", { class: "row", style: { alignItems: "flex-end", marginBottom: "6px" } },
      h("div", { class: "col", style: { gap: "4px" } }, h("h1", { style: { margin: 0 } }, "Loyihalar"),
        h("p", { class: "muted", style: { margin: 0 } }, "Barcha chat, prezentatsiya, assignment, dars, rasm va videolaringiz bir joyda. Akkauntingizga kirgan har qanday qurilmada (telefon, kompyuter, ilova) shu yerdan davom ettirasiz.")),
      h("span", { class: "spacer" }),
      h("button", { class: "btn", type: "button", onclick: () => libraryView() }, icon("refresh"), "Yangilash")),
    h("section", { class: "card", style: { margin: "14px 0" } }, h("h3", { style: { margin: "0 0 10px" } }, "Jarayondagi ishlar"), jobsBox),
    h("div", { class: "row", style: { margin: "6px 0 12px" } }, search),
    tabs, grid);
  jobsPanel(jobsBox);
  try { items = await loadItems(); } catch (e) { toast("Kutubxona yuklanmadi: " + e.message, "bad"); }
  draw();
  // ish davom etayotgan bo'lsa — holatni har 8 soniyada yangilaymiz
  const timer = setInterval(async () => {
    if (!jobsBox.isConnected) return clearInterval(timer);
    if (jobsBox.querySelector(".job-row.live")) jobsPanel(jobsBox);
  }, 8000);
}

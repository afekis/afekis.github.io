import { continueRender, delayRender, staticFile } from "remotion";

// Server render uchun mahalliy shrift (Inter, OFL) — internetga bog'liq emas
if (typeof document !== "undefined") {
  const handle = delayRender("fonts");
  const faces = [["Inter-Regular.otf", 400], ["Inter-Bold.otf", 700], ["Inter-Black.otf", 900]] as const;
  Promise.all(faces.map(([f, w]) => new FontFace("AfeksInter", `url(${staticFile(f)})`, { weight: String(w) }).load().then((ff) => (document.fonts as any).add(ff))))
    .finally(() => continueRender(handle));
}
export {};

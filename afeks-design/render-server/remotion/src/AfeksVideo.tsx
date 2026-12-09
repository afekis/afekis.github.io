import React from "react";
import {
  AbsoluteFill, Audio, Img, Sequence, interpolate, spring, staticFile,
  useCurrentFrame, useVideoConfig, Easing, continueRender, delayRender,
} from "remotion";

export type Scene = {
  visual?: string; title?: string; text?: string; number?: string; narration?: string;
  image?: string; animation?: string; duration?: number;
};
export type Spec = {
  title?: string; aspect?: string; fps?: number; brand?: string; audio_url?: string;
  theme?: { bg?: string; fg?: string; accent?: string };
  scenes: Scene[];
};

// Mahalliy shrift (Inter, OFL) — internetga bog'liq emas
const fontHandle = typeof document !== "undefined" ? delayRender("fonts") : null;
if (typeof document !== "undefined") {
  const faces = [["Inter-Regular.otf", 400], ["Inter-Bold.otf", 700], ["Inter-Black.otf", 900]] as const;
  Promise.all(faces.map(([f, w]) => new FontFace("AfeksInter", `url(${staticFile(f)})`, { weight: String(w) }).load().then((ff) => (document.fonts as any).add(ff))))
    .finally(() => fontHandle !== null && continueRender(fontHandle));
}
const FONT = "AfeksInter, Inter, system-ui, sans-serif";

const hex = (h: string | undefined, d: string) => (/^#[0-9a-f]{6}$/i.test(String(h ?? "").trim()) ? String(h).trim() : d);
const ease = Easing.bezier(0.16, 1, 0.3, 1);

function useEnterExit(dur: number) {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const n = Math.round(dur * fps);
  const out = interpolate(f, [n - Math.min(12, n / 4), n], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return { f, fps, n, out };
}

const Background: React.FC<{ bg: string; accent: string; seed: number }> = ({ bg, accent, seed }) => {
  const f = useCurrentFrame();
  const a = (f / 90 + seed) % (Math.PI * 2);
  return (
    <AbsoluteFill style={{ background: bg, overflow: "hidden" }}>
      <div style={{
        position: "absolute", width: "70%", aspectRatio: "1", borderRadius: "50%",
        left: `${45 + Math.cos(a) * 18}%`, top: `${-10 + Math.sin(a) * 12}%`,
        background: `radial-gradient(circle, ${accent}44 0%, transparent 65%)`, filter: "blur(40px)",
      }} />
      <div style={{
        position: "absolute", width: "55%", aspectRatio: "1", borderRadius: "50%",
        left: `${-15 + Math.sin(a * 0.7) * 10}%`, top: `${50 + Math.cos(a * 0.8) * 10}%`,
        background: `radial-gradient(circle, ${accent}22 0%, transparent 65%)`, filter: "blur(50px)",
      }} />
      <AbsoluteFill style={{
        backgroundImage: "linear-gradient(rgba(255,255,255,.035) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.035) 1px, transparent 1px)",
        backgroundSize: "64px 64px", maskImage: "radial-gradient(ellipse at center, black 30%, transparent 75%)",
      }} />
    </AbsoluteFill>
  );
};

const Words: React.FC<{ text: string; size: number; color: string; accent: string; delay?: number; weight?: number; highlightLast?: boolean }> = ({ text, size, color, accent, delay = 0, weight = 900, highlightLast = true }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const words = text.split(/\s+/).filter(Boolean);
  return (
    <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: `0 ${size * 0.28}px`, lineHeight: 1.05 }}>
      {words.map((w, i) => {
        const p = spring({ frame: f - delay - i * 3, fps, config: { damping: 14, stiffness: 140 } });
        return (
          <span key={i} style={{
            display: "inline-block", fontSize: size, fontWeight: weight, letterSpacing: "-0.03em",
            color: highlightLast && i === words.length - 1 && words.length > 1 ? accent : color,
            transform: `translateY(${(1 - p) * size * 0.8}px) rotate(${(1 - p) * 6}deg)`, opacity: p,
          }}>{w}</span>
        );
      })}
    </div>
  );
};

const Kinetic: React.FC<{ s: Scene; c: Colors; big: number }> = ({ s, c, big }) => {
  const { f, fps } = useEnterExit(s.duration ?? 3);
  const sub = spring({ frame: f - 14, fps, config: { damping: 18 } });
  return (
    <Center>
      <Words text={s.title ?? ""} size={big} color={c.fg} accent={c.accent} />
      {s.text ? <div style={{ marginTop: big * 0.35, fontSize: big * 0.34, color: c.fg, opacity: sub * 0.82, transform: `translateY(${(1 - sub) * 20}px)`, fontWeight: 400, maxWidth: "80%", textAlign: "center" }}>{s.text}</div> : null}
    </Center>
  );
};

const Counter: React.FC<{ s: Scene; c: Colors; big: number }> = ({ s, c, big }) => {
  const { f, n } = useEnterExit(s.duration ?? 3);
  const m = String(s.number ?? "").match(/^([^\d]*)([\d.,]+)(.*)$/);
  const target = m ? parseFloat(m[2].replace(",", ".")) : 0;
  const dec = m && m[2].includes(".") ? m[2].split(".")[1].length : 0;
  const v = interpolate(f, [4, n * 0.6], [0, target], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: ease });
  const ring = interpolate(f, [4, n * 0.6], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: ease });
  const R = big * 1.7;
  return (
    <Center>
      <div style={{ position: "relative", width: R * 2, height: R * 2, display: "grid", placeItems: "center" }}>
        <svg width={R * 2} height={R * 2} style={{ position: "absolute", transform: "rotate(-90deg)" }}>
          <circle cx={R} cy={R} r={R - 8} stroke={`${c.fg}22`} strokeWidth={10} fill="none" />
          <circle cx={R} cy={R} r={R - 8} stroke={c.accent} strokeWidth={10} fill="none" strokeLinecap="round"
            strokeDasharray={2 * Math.PI * (R - 8)} strokeDashoffset={2 * Math.PI * (R - 8) * (1 - ring)} />
        </svg>
        <div style={{ fontSize: big * 1.25, fontWeight: 900, color: c.fg, letterSpacing: "-0.04em" }}>
          {m ? `${m[1]}${v.toFixed(dec)}${m[3]}` : s.number}
        </div>
      </div>
      <div style={{ marginTop: big * 0.3 }}><Words text={s.title ?? ""} size={big * 0.5} color={c.fg} accent={c.accent} delay={10} weight={700} highlightLast={false} /></div>
    </Center>
  );
};

const List: React.FC<{ s: Scene; c: Colors; big: number }> = ({ s, c, big }) => {
  const { f, fps } = useEnterExit(s.duration ?? 3);
  const items = String(s.text ?? "").split(/\s*[·•;\n]\s*/).filter(Boolean).slice(0, 5);
  return (
    <Center>
      <Words text={s.title ?? ""} size={big * 0.7} color={c.fg} accent={c.accent} />
      <div style={{ marginTop: big * 0.4, display: "flex", flexDirection: "column", gap: big * 0.18, alignItems: "flex-start" }}>
        {items.map((it, i) => {
          const p = spring({ frame: f - 12 - i * 7, fps, config: { damping: 16 } });
          return (
            <div key={i} style={{ display: "flex", alignItems: "center", gap: big * 0.2, opacity: p, transform: `translateX(${(1 - p) * -60}px)`, fontSize: big * 0.4, color: c.fg, fontWeight: 600 }}>
              <span style={{ width: big * 0.42, height: big * 0.42, borderRadius: 999, background: c.accent, color: c.bg, display: "grid", placeItems: "center", fontSize: big * 0.24, fontWeight: 900 }}>{i + 1}</span>
              {it}
            </div>
          );
        })}
      </div>
    </Center>
  );
};

const Quote: React.FC<{ s: Scene; c: Colors; big: number }> = ({ s, c, big }) => {
  const { f, n } = useEnterExit(s.duration ?? 3);
  const text = String(s.text || s.title || "");
  const shown = Math.round(interpolate(f, [6, n * 0.7], [0, text.length], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }));
  return (
    <Center>
      <div style={{ fontSize: big * 2.2, lineHeight: 0.6, color: c.accent, fontWeight: 900 }}>“</div>
      <div style={{ fontSize: big * 0.62, color: c.fg, fontWeight: 700, maxWidth: "82%", textAlign: "center", lineHeight: 1.2 }}>
        {text.slice(0, shown)}<span style={{ opacity: f % 20 < 10 ? 1 : 0, color: c.accent }}>|</span>
      </div>
      {s.text && s.title ? <div style={{ marginTop: big * 0.3, fontSize: big * 0.3, color: c.accent, fontWeight: 600 }}>— {s.title}</div> : null}
    </Center>
  );
};

const ImageScene: React.FC<{ s: Scene; c: Colors; big: number }> = ({ s, c, big }) => {
  const { f, n } = useEnterExit(s.duration ?? 3);
  const t = f / Math.max(1, n);
  const anim = s.animation ?? "zoom-in";
  const scale = anim === "zoom-out" ? 1.18 - t * 0.14 : 1.04 + t * 0.14;
  const x = anim === "pan-left" ? 4 - t * 8 : anim === "pan-right" ? -4 + t * 8 : 0;
  return (
    <AbsoluteFill>
      <Img src={s.image!} style={{ width: "100%", height: "100%", objectFit: "cover", transform: `scale(${scale}) translateX(${x}%)` }} />
      <AbsoluteFill style={{ background: `linear-gradient(180deg, transparent 35%, ${c.bg}ee 100%)` }} />
      <AbsoluteFill style={{ justifyContent: "flex-end", padding: "6%" }}>
        <Words text={s.title ?? ""} size={big * 0.8} color={c.fg} accent={c.accent} />
        {s.text ? <div style={{ marginTop: 14, fontSize: big * 0.32, color: c.fg, opacity: 0.85, textAlign: "center" }}>{s.text}</div> : null}
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

type Colors = { bg: string; fg: string; accent: string };
const Center: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", padding: "6%", textAlign: "center", fontFamily: FONT }}>{children}</AbsoluteFill>
);

const SceneView: React.FC<{ s: Scene; c: Colors; big: number; i: number }> = ({ s, c, big, i }) => {
  const { out } = useEnterExit(s.duration ?? 3);
  const v = s.image ? "image" : s.visual ?? "kinetic";
  const Comp = v === "image" ? ImageScene : v === "counter" && s.number ? Counter : v === "list" ? List : v === "quote" ? Quote : Kinetic;
  return (
    <AbsoluteFill style={{ opacity: out, fontFamily: FONT }}>
      {v !== "image" ? <Background bg={c.bg} accent={c.accent} seed={i * 1.7} /> : null}
      <Comp s={s} c={c} big={big} />
    </AbsoluteFill>
  );
};

export const AfeksVideo: React.FC<Spec> = (spec) => {
  const { fps, width, height, durationInFrames } = useVideoConfig();
  const f = useCurrentFrame();
  const c: Colors = { bg: hex(spec.theme?.bg, "#0B0F0D"), fg: hex(spec.theme?.fg, "#ECF2EE"), accent: hex(spec.theme?.accent, "#2BD563") };
  const big = Math.min(width, height) * 0.115;
  let at = 0;
  return (
    <AbsoluteFill style={{ background: c.bg }}>
      {spec.scenes.map((s, i) => {
        const d = Math.max(1, Math.round((Number(s.duration) || 3) * fps));
        const from = at; at += d;
        return <Sequence key={i} from={from} durationInFrames={d}><SceneView s={s} c={c} big={big} i={i} /></Sequence>;
      })}
      <div style={{ position: "absolute", left: 0, bottom: 0, height: 5, width: `${(f / durationInFrames) * 100}%`, background: c.accent }} />
      <div style={{ position: "absolute", right: 24, top: 18, fontFamily: FONT, fontWeight: 700, fontSize: 18, color: c.fg, opacity: 0.55 }}>{spec.brand ?? "AFEKS Design"}</div>
      {spec.audio_url ? <Audio src={spec.audio_url} /> : null}
    </AbsoluteFill>
  );
};

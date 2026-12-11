// AFEKS Study — video dars kompozitsiyasi. Brauzerda (@remotion/player) va serverda (remotion render) bir xil ishlaydi.
import React from "react";
import { AbsoluteFill, Audio, Img, OffthreadVideo, Sequence, Video, interpolate, spring, useCurrentFrame, useVideoConfig, Easing, getRemotionEnvironment } from "remotion";

export type StudyScene = {
  type: "intro" | "concept" | "formula" | "flow" | "cycle" | "compare" | "timeline" | "example" | "quiz" | "summary" | "steps" | "chart" | "diagram";
  title?: string; text?: string; items?: string[]; formula?: string; left?: string; right?: string; pairs?: [string, string][];
  answer?: string; narration?: string; duration?: number; media?: string; media_type?: "video" | "image"; source?: string;
};
export type StudyProps = {
  title: string; subtitle?: string; aspect?: string; fps?: number; audio_url?: string | null; brand?: string; captions?: boolean;
  theme?: { bg?: string; fg?: string; accent?: string; accent2?: string };
  scenes: StudyScene[];
};

const FONT = "AfeksInter, Lexend, Inter, system-ui, sans-serif";
const ease = Easing.bezier(0.16, 1, 0.3, 1);
const hex = (h: string | undefined, d: string) => (/^#[0-9a-f]{6}$/i.test(String(h ?? "").trim()) ? String(h).trim() : d);
type C = { bg: string; fg: string; ac: string; ac2: string; muted: string };
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

function useS() {
  const f = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const u = Math.min(width, height) / 100; // 1 birlik = qisqa tomonning 1%
  const sp = (delay: number, damping = 16) => spring({ frame: f - delay, fps, config: { damping, stiffness: 120 } });
  return { f, fps, u, sp, portrait: height > width };
}

const Media: React.FC<{ s: StudyScene; style?: React.CSSProperties }> = ({ s, style }) => {
  if (!s.media) return null;
  const st: React.CSSProperties = { width: "100%", height: "100%", objectFit: "cover", ...style };
  if (s.media_type === "video") {
    return getRemotionEnvironment().isRendering ? <OffthreadVideo src={s.media} muted style={st} /> : <Video src={s.media} muted loop style={st} />;
  }
  return <Img src={s.media} style={st} />;
};

const Bg: React.FC<{ c: C; i: number }> = ({ c, i }) => {
  const f = useCurrentFrame();
  const a = f / 120 + i * 1.3;
  return (
    <AbsoluteFill style={{ background: c.bg, overflow: "hidden" }}>
      <div style={{ position: "absolute", width: "75%", aspectRatio: "1", borderRadius: "50%", left: `${50 + Math.cos(a) * 15}%`, top: `${-20 + Math.sin(a) * 10}%`, background: `radial-gradient(circle, ${c.ac}33 0%, transparent 62%)`, filter: "blur(30px)" }} />
      <div style={{ position: "absolute", width: "60%", aspectRatio: "1", borderRadius: "50%", left: `${-20 + Math.sin(a * 0.8) * 8}%`, top: `${45 + Math.cos(a) * 8}%`, background: `radial-gradient(circle, ${c.ac2}26 0%, transparent 62%)`, filter: "blur(40px)" }} />
      <AbsoluteFill style={{ backgroundImage: `radial-gradient(${c.fg}14 1px, transparent 1px)`, backgroundSize: "28px 28px", opacity: 0.6 }} />
    </AbsoluteFill>
  );
};

const Heading: React.FC<{ text?: string; c: C; size: number; delay?: number; align?: "center" | "left" }> = ({ text = "", c, size, delay = 0, align = "left" }) => {
  const { sp } = useS();
  const words = text.split(/\s+/).filter(Boolean);
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: `0 ${size * 0.26}px`, justifyContent: align === "center" ? "center" : "flex-start", lineHeight: 1.08 }}>
      {words.map((w, i) => { const p = sp(delay + i * 2.5, 14); return <span key={i} style={{ fontSize: size, fontWeight: 800, letterSpacing: "-0.025em", color: c.fg, opacity: p, transform: `translateY(${(1 - p) * size * 0.6}px)`, display: "inline-block" }}>{w}</span>; })}
    </div>
  );
};

const Chip: React.FC<{ c: C; children: React.ReactNode; u: number }> = ({ c, children, u }) => (
  <span style={{ display: "inline-flex", alignItems: "center", gap: u * 0.8, padding: `${u * 0.6}px ${u * 1.6}px`, borderRadius: 999, background: `${c.ac}22`, color: c.ac, fontWeight: 700, fontSize: u * 2.2, letterSpacing: "0.04em", textTransform: "uppercase" }}>{children}</span>
);

const Panel: React.FC<{ c: C; u: number; children: React.ReactNode; style?: React.CSSProperties }> = ({ c, u, children, style }) => (
  <div style={{ background: `${c.fg}0D`, border: `1px solid ${c.fg}1F`, borderRadius: u * 2.6, padding: u * 3, backdropFilter: "blur(6px)", ...style }}>{children}</div>
);

// ---------------------------------------------------------------- sahna turlari
const Intro: React.FC<{ s: StudyScene; c: C; total: string }> = ({ s, c, total }) => {
  const { u, sp, f } = useS();
  const line = interpolate(f, [10, 40], [0, 1], { ...clamp, easing: ease });
  return (
    <AbsoluteFill>
      {s.media ? <AbsoluteFill style={{ opacity: 0.55 }}><Media s={s} /></AbsoluteFill> : null}
      {s.media ? <AbsoluteFill style={{ background: `linear-gradient(90deg, ${c.bg}F2 0%, ${c.bg}B3 55%, ${c.bg}40 100%)` }} /> : null}
      <AbsoluteFill style={{ justifyContent: "center", padding: "0 8%" }}>
        <div style={{ opacity: sp(0) }}><Chip c={c} u={u}>Video dars · {total}</Chip></div>
        <div style={{ height: u * 3 }} />
        <Heading text={s.title} c={c} size={u * 9.5} delay={4} />
        <div style={{ height: u * 0.9, width: `${line * 26}%`, background: c.ac, borderRadius: 99, margin: `${u * 3}px 0` }} />
        {s.text ? <div style={{ fontSize: u * 3.4, color: c.muted, maxWidth: "70%", opacity: sp(18), lineHeight: 1.35 }}>{s.text}</div> : null}
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

const Concept: React.FC<{ s: StudyScene; c: C }> = ({ s, c }) => {
  const { u, sp } = useS();
  const items = (s.items ?? []).slice(0, 4);
  return (
    <AbsoluteFill style={{ padding: "7% 8%", justifyContent: "center" }}>
      <div style={{ display: "flex", gap: u * 4, alignItems: "center" }}>
        <div style={{ flex: 1 }}>
          <div style={{ opacity: sp(0) }}><Chip c={c} u={u}>Asosiy tushuncha</Chip></div>
          <div style={{ height: u * 2 }} />
          <Heading text={s.title} c={c} size={u * 7} delay={3} />
          {s.text ? <div style={{ marginTop: u * 2.5, fontSize: u * 3.3, color: c.fg, opacity: sp(14) * 0.88, lineHeight: 1.4 }}>{s.text}</div> : null}
          <div style={{ marginTop: u * 3, display: "flex", flexWrap: "wrap", gap: u * 1.4 }}>
            {items.map((it, i) => { const p = sp(22 + i * 6); return <span key={i} style={{ opacity: p, transform: `scale(${0.8 + p * 0.2})`, padding: `${u}px ${u * 2}px`, borderRadius: u * 1.4, border: `2px solid ${c.ac}`, color: c.fg, fontWeight: 700, fontSize: u * 2.8 }}>{it}</span>; })}
          </div>
        </div>
        {s.media ? <div style={{ width: "40%", aspectRatio: "4/3", borderRadius: u * 2.5, overflow: "hidden", opacity: sp(8), transform: `translateX(${(1 - sp(8)) * u * 10}px)`, boxShadow: `0 ${u * 2}px ${u * 6}px #0006` }}><Media s={s} /></div> : null}
      </div>
    </AbsoluteFill>
  );
};

const Formula: React.FC<{ s: StudyScene; c: C }> = ({ s, c }) => {
  const { u, sp, f } = useS();
  const fm = String(s.formula ?? "").replace(/\^2/g, "²").replace(/\^3/g, "³");
  const shown = Math.round(interpolate(f, [6, 6 + fm.length * 1.6], [0, fm.length], clamp));
  return (
    <AbsoluteFill style={{ padding: "7% 8%", justifyContent: "center", alignItems: "center", textAlign: "center" }}>
      <div style={{ opacity: sp(0) }}><Chip c={c} u={u}>Formula / qoida</Chip></div>
      <div style={{ height: u * 2 }} />
      <Heading text={s.title} c={c} size={u * 5.4} delay={2} align="center" />
      <Panel c={c} u={u} style={{ marginTop: u * 4, padding: `${u * 3}px ${u * 6}px` }}>
        <div style={{ fontFamily: "ui-monospace, Menlo, monospace", fontSize: u * 8, fontWeight: 700, color: c.ac, letterSpacing: "0.02em" }}>{fm.slice(0, shown)}<span style={{ opacity: f % 24 < 12 && shown < fm.length ? 1 : 0 }}>|</span></div>
      </Panel>
      <div style={{ marginTop: u * 3.5, display: "grid", gap: u * 1.2 }}>
        {(s.items ?? []).slice(0, 4).map((it, i) => { const p = sp(14 + fm.length * 1.6 + i * 7); return <div key={i} style={{ opacity: p, transform: `translateY(${(1 - p) * 20}px)`, fontSize: u * 3, color: c.fg }}>{it}</div>; })}
      </div>
    </AbsoluteFill>
  );
};

const Flow: React.FC<{ s: StudyScene; c: C; cycle?: boolean; timeline?: boolean }> = ({ s, c, cycle, timeline }) => {
  const { u, sp, f, fps, portrait } = useS();
  const items = (s.items ?? []).slice(0, cycle ? 6 : 5);
  const n = Math.max(1, items.length);
  const dur = (s.duration ?? 8) * fps;
  const active = Math.min(n - 1, Math.floor(interpolate(f, [dur * 0.25, dur * 0.95], [0, n], clamp)));
  if (cycle) {
    const R = u * 26;
    const rot = interpolate(f, [0, dur], [0, 360]);
    return (
      <AbsoluteFill style={{ padding: "5% 6%", flexDirection: portrait ? "column" : "row", alignItems: "center", gap: u * 4 }}>
        <div style={{ flex: portrait ? "none" : 0.8 }}>
          <div style={{ opacity: sp(0) }}><Chip c={c} u={u}>Jarayon aylanasi</Chip></div>
          <div style={{ height: u * 2 }} /><Heading text={s.title} c={c} size={u * 6} delay={2} />
          {s.text ? <div style={{ marginTop: u * 2, fontSize: u * 3, color: c.muted, opacity: sp(10), lineHeight: 1.35 }}>{s.text}</div> : null}
        </div>
        <div style={{ position: "relative", width: R * 2 + u * 22, height: R * 2 + u * 14, flex: "none" }}>
          <svg width="100%" height="100%" viewBox={`0 0 ${R * 2 + u * 22} ${R * 2 + u * 14}`} style={{ position: "absolute", inset: 0 }}>
            <circle cx={R + u * 11} cy={R + u * 7} r={R} fill="none" stroke={`${c.fg}33`} strokeWidth={u * 0.5} strokeDasharray={`${u * 1.5} ${u * 1.5}`} />
            <circle cx={R + u * 11 + R * Math.cos(((rot - 90) * Math.PI) / 180)} cy={R + u * 7 + R * Math.sin(((rot - 90) * Math.PI) / 180)} r={u * 1.4} fill={c.ac} />
          </svg>
          {items.map((it, i) => {
            const ang = (i / n) * Math.PI * 2 - Math.PI / 2;
            const p = sp(8 + i * 6);
            const on = i === active;
            return <div key={i} style={{ position: "absolute", left: R + u * 11 + R * Math.cos(ang), top: R + u * 7 + R * Math.sin(ang), transform: `translate(-50%,-50%) scale(${(0.6 + p * 0.4) * (on ? 1.08 : 1)})`, opacity: p, maxWidth: u * 22, textAlign: "center", padding: `${u}px ${u * 1.6}px`, borderRadius: u * 1.6, background: on ? c.ac : c.bg, color: on ? c.bg : c.fg, border: `2px solid ${c.ac}`, fontWeight: 700, fontSize: u * 2.4 }}>{it}</div>;
          })}
        </div>
      </AbsoluteFill>
    );
  }
  const vertical = portrait || timeline;
  return (
    <AbsoluteFill style={{ padding: "7% 7%", justifyContent: "center" }}>
      <div style={{ opacity: sp(0) }}><Chip c={c} u={u}>{timeline ? "Vaqt chizig‘i" : "Bosqichma-bosqich"}</Chip></div>
      <div style={{ height: u * 2 }} /><Heading text={s.title} c={c} size={u * 6} delay={2} />
      <div style={{ marginTop: u * 4, display: "flex", flexDirection: vertical ? "column" : "row", alignItems: vertical ? "stretch" : "center", gap: u * 1.6 }}>
        {items.flatMap((it, i) => {
          const p = sp(10 + i * 8);
          const on = i <= active;
          const box = <div key={"b" + i} style={{ flex: vertical ? "none" : 1, opacity: p, transform: `translateY(${(1 - p) * 30}px)`, display: "flex", alignItems: "center", gap: u * 1.4, padding: `${u * 1.8}px ${u * 2}px`, borderRadius: u * 2, background: on ? `${c.ac}24` : `${c.fg}0A`, border: `2px solid ${on ? c.ac : c.fg + "26"}`, color: c.fg, fontWeight: 700, fontSize: u * 2.7 }}>
            <span style={{ flex: "none", width: u * 4.2, height: u * 4.2, borderRadius: 99, display: "grid", placeItems: "center", background: on ? c.ac : `${c.fg}22`, color: on ? c.bg : c.fg, fontSize: u * 2.2, fontWeight: 900 }}>{i + 1}</span>{it}</div>;
          return i && !vertical ? [<div key={"a" + i} style={{ color: c.ac, fontSize: u * 4, fontWeight: 900, opacity: p }}>→</div>, box] : [box];
        })}
      </div>
    </AbsoluteFill>
  );
};

const Compare: React.FC<{ s: StudyScene; c: C }> = ({ s, c }) => {
  const { u, sp } = useS();
  const pairs = (s.pairs ?? []).slice(0, 5);
  return (
    <AbsoluteFill style={{ padding: "6% 7%", justifyContent: "center" }}>
      <div style={{ opacity: sp(0) }}><Chip c={c} u={u}>Taqqoslash</Chip></div>
      <div style={{ height: u * 2 }} /><Heading text={s.title} c={c} size={u * 5.6} delay={2} />
      <div style={{ marginTop: u * 3, display: "grid", gridTemplateColumns: "1fr 1fr", gap: u * 1.2 }}>
        {[s.left ?? "A", s.right ?? "B"].map((t, k) => <div key={k} style={{ padding: `${u * 1.4}px ${u * 2}px`, borderRadius: u * 1.6, background: k ? `${c.ac2}33` : `${c.ac}33`, color: c.fg, fontWeight: 800, fontSize: u * 3, opacity: sp(6) }}>{t}</div>)}
        {pairs.flatMap(([a, b], i) => { const p = sp(12 + i * 7); return [a, b].map((t, k) => <div key={i + "-" + k} style={{ opacity: p, transform: `translateX(${(1 - p) * (k ? 40 : -40)}px)`, padding: `${u * 1.2}px ${u * 2}px`, borderRadius: u * 1.4, background: `${c.fg}0A`, color: c.fg, fontSize: u * 2.6 }}>{t}</div>); })}
      </div>
    </AbsoluteFill>
  );
};

const Example: React.FC<{ s: StudyScene; c: C }> = ({ s, c }) => {
  const { u, sp, portrait } = useS();
  return (
    <AbsoluteFill style={{ padding: "6% 7%", flexDirection: portrait ? "column" : "row", alignItems: "center", gap: u * 4 }}>
      <div style={{ flex: 1 }}>
        <div style={{ opacity: sp(0) }}><Chip c={c} u={u}>Hayotiy misol</Chip></div>
        <div style={{ height: u * 2 }} /><Heading text={s.title} c={c} size={u * 6} delay={2} />
        <Panel c={c} u={u} style={{ marginTop: u * 3, opacity: sp(12), borderLeft: `${u * 0.8}px solid ${c.ac}` }}>
          <div style={{ fontSize: u * 3.1, color: c.fg, lineHeight: 1.45 }}>{s.text}</div>
        </Panel>
      </div>
      {s.media ? <div style={{ width: portrait ? "100%" : "44%", aspectRatio: "16/10", borderRadius: u * 2.5, overflow: "hidden", opacity: sp(6), transform: `scale(${0.9 + sp(6) * 0.1})`, boxShadow: `0 ${u * 2}px ${u * 6}px #0006` }}><Media s={s} /></div> : null}
    </AbsoluteFill>
  );
};

const Quiz: React.FC<{ s: StudyScene; c: C }> = ({ s, c }) => {
  const { u, sp, f, fps } = useS();
  const dur = (s.duration ?? 8) * fps;
  const reveal = dur * 0.62;
  const left = Math.max(0, Math.ceil((reveal - f) / fps));
  const r = sp(reveal, 12);
  return (
    <AbsoluteFill style={{ padding: "7% 8%", justifyContent: "center", alignItems: "center", textAlign: "center" }}>
      <div style={{ opacity: sp(0) }}><Chip c={c} u={u}>O‘ylab ko‘ring</Chip></div>
      <div style={{ height: u * 2.5 }} />
      <Heading text={s.title} c={c} size={u * 5.6} delay={2} align="center" />
      <div style={{ marginTop: u * 4, height: u * 12, display: "grid", placeItems: "center" }}>
        {f < reveal
          ? <div style={{ width: u * 11, height: u * 11, borderRadius: 99, border: `${u * 0.7}px solid ${c.ac}`, display: "grid", placeItems: "center", fontSize: u * 5.5, fontWeight: 900, color: c.ac }}>{left}</div>
          : <Panel c={c} u={u} style={{ opacity: r, transform: `scale(${0.85 + r * 0.15})`, background: `${c.ac}26`, borderColor: c.ac }}><div style={{ fontSize: u * 3.6, fontWeight: 800, color: c.fg }}>{s.answer ?? s.text}</div></Panel>}
      </div>
    </AbsoluteFill>
  );
};

const Summary: React.FC<{ s: StudyScene; c: C }> = ({ s, c }) => {
  const { u, sp } = useS();
  return (
    <AbsoluteFill style={{ padding: "7% 9%", justifyContent: "center" }}>
      <div style={{ opacity: sp(0) }}><Chip c={c} u={u}>Xulosa</Chip></div>
      <div style={{ height: u * 2 }} /><Heading text={s.title} c={c} size={u * 6.4} delay={2} />
      <div style={{ marginTop: u * 3.5, display: "grid", gap: u * 1.6 }}>
        {(s.items ?? []).slice(0, 5).map((it, i) => {
          const p = sp(12 + i * 9);
          return <div key={i} style={{ display: "flex", alignItems: "center", gap: u * 1.6, opacity: p, transform: `translateX(${(1 - p) * -40}px)`, fontSize: u * 3.1, color: c.fg, fontWeight: 600 }}>
            <svg width={u * 4} height={u * 4} viewBox="0 0 24 24"><circle cx="12" cy="12" r="11" fill={c.ac} /><path d="M7 12.5l3.2 3.2L17 9" stroke={c.bg} strokeWidth="2.6" fill="none" strokeLinecap="round" strokeDasharray="16" strokeDashoffset={16 * (1 - p)} /></svg>{it}</div>;
        })}
      </div>
    </AbsoluteFill>
  );
};

// Ishlangan misol: yechim qatorlari birma-bir yoziladi, joriy qator ajratiladi, oxirida javob ramkada
const Steps: React.FC<{ s: StudyScene; c: C }> = ({ s, c }) => {
  const { u, sp, f, fps } = useS();
  const lines = (s.items ?? []).slice(0, 7);
  const dur = (s.duration ?? 10) * fps;
  const per = (dur * 0.78) / Math.max(1, lines.length + (s.answer ? 1 : 0));
  const shown = Math.min(lines.length, Math.floor((f - fps * 0.6) / per) + 1);
  const ansP = s.answer ? sp(fps * 0.6 + per * lines.length, 14) : 0;
  return (
    <AbsoluteFill style={{ padding: "5% 8%", justifyContent: "center" }}>
      <div style={{ opacity: sp(0) }}><Chip c={c} u={u}>Misolni birga yechamiz</Chip></div>
      <div style={{ height: u * 1.6 }} /><Heading text={s.title} c={c} size={u * 5} delay={2} />
      {s.text ? <div style={{ marginTop: u * 1.4, fontSize: u * 2.7, color: c.muted, opacity: sp(6) }}>{s.text}</div> : null}
      <div style={{ marginTop: u * 3, display: "grid", gap: u * 1.1, fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace" }}>
        {lines.map((ln, i) => {
          if (i >= shown) return <div key={i} style={{ height: u * 4.6 }} />;
          const local = f - (fps * 0.6 + per * i);
          const chars = Math.max(0, Math.min(ln.length, Math.floor(local / 1.1)));
          const on = i === shown - 1 && chars < ln.length + 8;
          return <div key={i} style={{ display: "flex", alignItems: "center", gap: u * 1.6, padding: `${u * 0.8}px ${u * 1.6}px`, borderRadius: u * 1.2, background: on ? `${c.ac}22` : "transparent", borderLeft: `${u * 0.5}px solid ${on ? c.ac : c.fg + "22"}`, fontSize: u * 3.1, color: c.fg }}>
            <span style={{ color: c.ac, fontWeight: 800, width: u * 4 }}>{i + 1}.</span><span>{ln.slice(0, chars)}{chars < ln.length ? <span style={{ color: c.ac }}>▍</span> : null}</span></div>;
        })}
      </div>
      {s.answer ? <div style={{ marginTop: u * 2.4, alignSelf: "flex-start", padding: `${u * 1.4}px ${u * 2.6}px`, borderRadius: u * 1.6, border: `${u * 0.45}px solid ${c.ac}`, background: `${c.ac}26`, fontSize: u * 3.6, fontWeight: 900, color: c.fg, opacity: ansP, transform: `scale(${0.85 + ansP * 0.15})` }}>Javob: {s.answer}</div> : null}
    </AbsoluteFill>
  );
};

// Diagramma: "Nomi: 42" ko'rinishidagi qatorlardan animatsiyali ustunlar, eng kattasi ajratiladi
const Chart: React.FC<{ s: StudyScene; c: C }> = ({ s, c }) => {
  const { u, sp, portrait } = useS();
  const rows = (s.items ?? []).map((it) => { const m = String(it).match(/^(.*?)[:—–-]\s*(-?[\d.,]+)\s*(.*)$/); return m ? { label: m[1].trim(), v: Number(m[2].replace(",", ".")), unit: m[3].trim() } : null; }).filter(Boolean).slice(0, 6) as { label: string; v: number; unit: string }[];
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.v)));
  const top = rows.reduce((a, r, i) => (r.v > rows[a].v ? i : a), 0);
  return (
    <AbsoluteFill style={{ padding: "6% 8%", justifyContent: "center" }}>
      <div style={{ opacity: sp(0) }}><Chip c={c} u={u}>Raqamlarda</Chip></div>
      <div style={{ height: u * 1.6 }} /><Heading text={s.title} c={c} size={u * 5.2} delay={2} />
      <div style={{ marginTop: u * 3.4, display: "flex", alignItems: "flex-end", gap: u * (portrait ? 1.5 : 2.6), height: u * (portrait ? 40 : 34) }}>
        {rows.map((r, i) => {
          const p = sp(10 + i * 6, 18);
          const hgt = (Math.abs(r.v) / max) * 100 * p;
          return <div key={i} style={{ flex: 1, height: "100%", display: "flex", flexDirection: "column", justifyContent: "flex-end", alignItems: "center", gap: u }}>
            <div style={{ fontSize: u * 3, fontWeight: 900, color: i === top ? c.ac : c.fg, opacity: p }}>{Number.isInteger(r.v) ? Math.round(r.v * p) : (r.v * p).toFixed(1)}{r.unit ? <span style={{ fontSize: u * 1.8, color: c.muted }}> {r.unit}</span> : null}</div>
            <div style={{ width: "100%", height: `${hgt}%`, borderRadius: `${u * 1.2}px ${u * 1.2}px 0 0`, background: i === top ? c.ac : `${c.fg}33` }} />
            <div style={{ fontSize: u * 2.2, color: c.fg, textAlign: "center", minHeight: u * 5, opacity: p }}>{r.label}</div>
          </div>;
        })}
      </div>
      {s.text ? <div style={{ marginTop: u * 2, fontSize: u * 2.6, color: c.muted, opacity: sp(30) }}>{s.text}</div> : null}
    </AbsoluteFill>
  );
};

// Tushunchalar xaritasi: markazda asosiy tushuncha, atrofida bog'liq g'oyalar chiziqlar bilan
const Diagram: React.FC<{ s: StudyScene; c: C }> = ({ s, c }) => {
  const { u, sp, width, height } = { ...useS(), ...useVideoConfig() };
  const items = (s.items ?? []).slice(0, 6);
  const cx = width / 2, cy = height * 0.56, R = Math.min(width, height) * 0.3;
  const core = sp(4);
  return (
    <AbsoluteFill>
      <div style={{ position: "absolute", left: "6%", top: "6%", right: "6%" }}>
        <div style={{ opacity: sp(0) }}><Chip c={c} u={u}>Tushunchalar xaritasi</Chip></div>
        <div style={{ height: u * 1.4 }} /><Heading text={s.title} c={c} size={u * 4.8} delay={2} />
      </div>
      <svg width={width} height={height} style={{ position: "absolute", inset: 0 }}>
        {items.map((_, i) => {
          const a = (i / items.length) * Math.PI * 2 - Math.PI / 2, p = sp(12 + i * 6);
          const x = cx + Math.cos(a) * R * 1.25 * p, y = cy + Math.sin(a) * R * 0.78 * p;
          return <line key={i} x1={cx} y1={cy} x2={x} y2={y} stroke={c.ac} strokeOpacity={0.55} strokeWidth={u * 0.35} strokeDasharray={`${u * 1.2} ${u * 0.8}`} />;
        })}
      </svg>
      <div style={{ position: "absolute", left: cx, top: cy, transform: `translate(-50%,-50%) scale(${0.6 + core * 0.4})`, opacity: core, padding: `${u * 2}px ${u * 3}px`, borderRadius: u * 3, background: c.ac, color: c.bg, fontWeight: 900, fontSize: u * 3.4, maxWidth: u * 34, textAlign: "center", boxShadow: `0 0 ${u * 6}px ${c.ac}66` }}>{s.text || s.title}</div>
      {items.map((it, i) => {
        const a = (i / items.length) * Math.PI * 2 - Math.PI / 2, p = sp(14 + i * 6);
        return <div key={i} style={{ position: "absolute", left: cx + Math.cos(a) * R * 1.25, top: cy + Math.sin(a) * R * 0.78, transform: `translate(-50%,-50%) scale(${0.7 + p * 0.3})`, opacity: p, padding: `${u * 1.2}px ${u * 1.8}px`, borderRadius: u * 1.6, background: c.bg, border: `2px solid ${c.ac}`, color: c.fg, fontWeight: 700, fontSize: u * 2.4, maxWidth: u * 26, textAlign: "center" }}>{it}</div>;
      })}
    </AbsoluteFill>
  );
};

const SceneView: React.FC<{ s: StudyScene; c: C; i: number; total: string; captions: boolean }> = ({ s: s0, c, i, total, captions }) => {
  let s = s0;
  const f = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const u = Math.min(width, height) / 100;
  const n = Math.round((s.duration ?? 6) * fps);
  const fade = interpolate(f, [0, 8, n - 8, n], [0, 1, 1, 0], clamp);
  const chartOk = (s.items ?? []).filter((it) => /[:—–-]\s*-?[\d.,]+/.test(String(it))).length >= 2;
  const t = ["flow", "cycle", "timeline", "steps", "diagram"].includes(s.type) && (s.items?.length ?? 0) < 2 ? "concept" : s.type === "formula" && !s.formula ? "concept" : s.type === "chart" && !chartOk ? "concept" : s.type;
  s = t === s.type ? s : { ...s, type: t as StudyScene["type"] };
  const body = s.type === "intro" ? <Intro s={s} c={c} total={total} />
    : s.type === "formula" ? <Formula s={s} c={c} />
    : s.type === "flow" ? <Flow s={s} c={c} />
    : s.type === "cycle" ? <Flow s={s} c={c} cycle />
    : s.type === "timeline" ? <Flow s={s} c={c} timeline />
    : s.type === "compare" ? <Compare s={s} c={c} />
    : s.type === "example" ? <Example s={s} c={c} />
    : s.type === "quiz" ? <Quiz s={s} c={c} />
    : s.type === "summary" ? <Summary s={s} c={c} />
    : s.type === "steps" ? <Steps s={s} c={c} />
    : s.type === "chart" ? <Chart s={s} c={c} />
    : s.type === "diagram" ? <Diagram s={s} c={c} />
    : <Concept s={s} c={c} />;
  // Subtitr: diktor matni so'zma-so'z
  const words = String(s.narration ?? "").split(/\s+/).filter(Boolean);
  const per = Math.max(1, (n - 10) / Math.max(1, words.length));
  const k = Math.floor(f / per);
  const chunk = Math.floor(k / 9) * 9;
  return (
    <AbsoluteFill style={{ opacity: fade, fontFamily: FONT }}>
      <Bg c={c} i={i} />
      {body}
      {s.source ? <div style={{ position: "absolute", right: u * 3, bottom: captions && words.length ? u * 12 : u * 3, fontSize: u * 1.7, color: c.muted, background: `${c.bg}CC`, padding: `${u * 0.5}px ${u * 1.2}px`, borderRadius: u }}>Manba: {s.source}</div> : null}
      {captions && words.length ? (
        <div style={{ position: "absolute", left: "8%", right: "8%", bottom: u * 3.5, textAlign: "center" }}>
          <span style={{ background: "#000000B3", color: "#fff", padding: `${u * 0.8}px ${u * 1.6}px`, borderRadius: u, fontSize: u * 2.6, lineHeight: 1.6, boxDecorationBreak: "clone", WebkitBoxDecorationBreak: "clone" }}>
            {words.slice(chunk, chunk + 9).map((w, j) => <span key={j} style={{ color: chunk + j <= k ? "#fff" : "#ffffff88" }}>{w} </span>)}
          </span>
        </div>
      ) : null}
    </AbsoluteFill>
  );
};

export const StudyLesson: React.FC<StudyProps> = (p) => {
  const { fps, durationInFrames, width, height } = useVideoConfig();
  const f = useCurrentFrame();
  const c: C = { bg: hex(p.theme?.bg, "#0B1210"), fg: hex(p.theme?.fg, "#EEF4F0"), ac: hex(p.theme?.accent, "#2BD563"), ac2: hex(p.theme?.accent2, "#4F8CFF"), muted: hex(p.theme?.fg, "#EEF4F0") + "AA" };
  const u = Math.min(width, height) / 100;
  const totalSec = Math.round(durationInFrames / fps);
  const total = totalSec >= 60 ? `${Math.floor(totalSec / 60)} daq ${totalSec % 60 ? (totalSec % 60) + " s" : ""}`.trim() : `${totalSec} s`;
  let at = 0;
  return (
    <AbsoluteFill style={{ background: c.bg }}>
      {p.scenes.map((s, i) => {
        const d = Math.max(1, Math.round((Number(s.duration) || 6) * fps));
        const from = at; at += d;
        return <Sequence key={i} from={from} durationInFrames={d} name={`${i + 1}. ${s.type}`}><SceneView s={s} c={c} i={i} total={total} captions={p.captions !== false} /></Sequence>;
      })}
      <div style={{ position: "absolute", left: 0, top: 0, height: u * 0.6, width: `${(f / durationInFrames) * 100}%`, background: c.ac }} />
      <div style={{ position: "absolute", left: u * 3, top: u * 2.4, fontFamily: FONT, fontWeight: 800, fontSize: u * 2, color: c.fg, opacity: 0.6 }}>{p.brand ?? "AFEKS Study"}</div>
      {p.audio_url ? <Audio src={p.audio_url} /> : null}
    </AbsoluteFill>
  );
};

export const studyDuration = (p: StudyProps, fps: number) => Math.max(1, Math.round(p.scenes.reduce((a, s) => a + Math.max(1, Number(s.duration) || 6), 0) * fps));
export const SIZES: Record<string, [number, number]> = { "16:9": [1280, 720], "9:16": [720, 1280], "1:1": [1080, 1080] };

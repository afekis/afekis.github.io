// Brauzer uchun: AFEKS Study video darsini Remotion Player bilan sahifada o'ynatadi (server shart emas).
import React from "react";
import { createRoot, type Root } from "react-dom/client";
import { Player, type PlayerRef } from "@remotion/player";
import { StudyLesson, studyDuration, SIZES, type StudyProps } from "./StudyLesson";

export type { StudyProps };
type Opts = { autoPlay?: boolean; onScene?: (i: number, playing: boolean) => void; onPause?: () => void };
export function mountStudyPlayer(el: HTMLElement, props: StudyProps, opts: Opts = {}) {
  const fps = 30;
  const [w, h] = SIZES[props.aspect ?? "16:9"] ?? SIZES["16:9"];
  const ref = React.createRef<PlayerRef>();
  const root: Root = createRoot(el);
  const render = (p: StudyProps) => root.render(
    <Player ref={ref} component={StudyLesson} inputProps={p} durationInFrames={studyDuration(p, fps)} fps={fps} compositionWidth={w} compositionHeight={h}
      controls clickToPlay doubleClickToFullscreen allowFullscreen showVolumeControls spaceKeyToPlayOrPause autoPlay={!!opts.autoPlay}
      acknowledgeRemotionLicense style={{ width: "100%", aspectRatio: `${w} / ${h}`, borderRadius: 16, overflow: "hidden" }} />,
  );
  render(props);
  // Sahna almashinuvi signali (brauzer diktori va boshqa sinxron effektlar uchun)
  let cur = props, lastScene = -1, attached = false;
  const sceneAt = (frame: number) => {
    let acc = 0;
    for (let i = 0; i < (cur.scenes?.length ?? 0); i++) { acc += Math.max(1, Math.round((Number(cur.scenes[i].duration) || 6) * fps)); if (frame < acc) return i; }
    return Math.max(0, (cur.scenes?.length ?? 1) - 1);
  };
  const attach = () => {
    const pl = ref.current;
    if (!pl || attached) return;
    attached = true;
    pl.addEventListener("frameupdate", (e: any) => { const i = sceneAt(e.detail.frame); if (i !== lastScene) { lastScene = i; opts.onScene?.(i, pl.isPlaying()); } });
    pl.addEventListener("play", () => { lastScene = -1; opts.onScene?.(sceneAt(pl.getCurrentFrame()), true); lastScene = sceneAt(pl.getCurrentFrame()); });
    pl.addEventListener("pause", () => opts.onPause?.());
    pl.addEventListener("seeked", () => { lastScene = -1; });
  };
  const iv = setInterval(() => { attach(); if (attached) clearInterval(iv); }, 200);
  return {
    update: (p: StudyProps) => { cur = p; render(p); },
    player: () => ref.current,
    unmount: () => { clearInterval(iv); root.unmount(); },
  };
}

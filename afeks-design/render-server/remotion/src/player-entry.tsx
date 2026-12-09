// Brauzer uchun: AFEKS Study video darsini Remotion Player bilan sahifada o'ynatadi (server shart emas).
import React from "react";
import { createRoot, type Root } from "react-dom/client";
import { Player, type PlayerRef } from "@remotion/player";
import { StudyLesson, studyDuration, SIZES, type StudyProps } from "./StudyLesson";

export type { StudyProps };
export function mountStudyPlayer(el: HTMLElement, props: StudyProps, opts: { autoPlay?: boolean } = {}) {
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
  return {
    update: (p: StudyProps) => render(p),
    player: () => ref.current,
    unmount: () => root.unmount(),
  };
}

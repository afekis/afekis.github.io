import React from "react";
import { Composition } from "remotion";
import { AfeksVideo, type Spec } from "./AfeksVideo";

const SIZES: Record<string, [number, number]> = { "16:9": [1280, 720], "9:16": [720, 1280], "1:1": [1080, 1080] };

const demo: Spec = {
  title: "AFEKS Design",
  aspect: "16:9",
  fps: 30,
  theme: { bg: "#0B0F0D", fg: "#ECF2EE", accent: "#2BD563" },
  scenes: [
    { visual: "kinetic", title: "AFEKS Design", text: "Rasm, video va slayd — bitta chatda", duration: 3 },
    { visual: "counter", title: "Mijozlar mamnun", number: "87%", duration: 3 },
    { visual: "list", title: "Nimalar qila oladi", text: "Rasm chizadi · Video yasaydi · Referat yozadi", duration: 3.5 },
    { visual: "quote", title: "Fikr", text: "Yozing yoki gapiring — qolganini AFEKS qiladi.", duration: 3 },
  ],
};

export const Root: React.FC = () => (
  <Composition
    id="Afeks"
    component={AfeksVideo}
    defaultProps={demo}
    durationInFrames={300}
    fps={30}
    width={1280}
    height={720}
    calculateMetadata={({ props }) => {
      const fps = Math.min(Math.max(Number(props.fps) || 30, 12), 60);
      const total = (props.scenes ?? []).reduce((a, s) => a + Math.max(1, Number(s.duration) || 3), 0);
      const [width, height] = SIZES[props.aspect ?? "16:9"] ?? SIZES["16:9"];
      return { fps, width, height, durationInFrames: Math.max(1, Math.round(total * fps)) };
    }}
  />
);

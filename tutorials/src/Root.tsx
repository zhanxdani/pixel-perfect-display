import React from "react";
import { Composition, registerRoot } from "remotion";
import { FORMATS, type Format } from "./brand/tokens.ts";
import type { Lang } from "./captions.ts";
import { FPS } from "./sync.ts";
import { SPECS } from "./videos/specs.ts";
import { Tutorial, tutorialDuration, type TutorialProps } from "./videos/Tutorial.tsx";

/*
 * Compositions: every video in 9:16 («T2-TourCard») and 4:5 («T2-TourCard-4x5»).
 * T0, T1, T3–T5 and T-All register here once their recordings exist
 * (tutorials/README.md).
 */
const specs = SPECS;

const defaults: TutorialProps = { lang: "ru", format: "9:16", sfx: false };

function compositionsOf(format: Format) {
  const { width, height } = FORMATS[format];
  const suffix = format === "4:5" ? "-4x5" : "";
  return specs.map((spec) => (
    <Composition
      key={spec.id + suffix}
      id={spec.id + suffix}
      component={(props: TutorialProps) => <Tutorial {...props} spec={spec} />}
      durationInFrames={tutorialDuration(spec)}
      fps={FPS}
      width={width}
      height={height}
      defaultProps={{ ...defaults, format }}
    />
  ));
}

export const RemotionRoot: React.FC = () => (
  <>
    {compositionsOf("9:16")}
    {compositionsOf("4:5")}
  </>
);

registerRoot(RemotionRoot);

export type { Lang };

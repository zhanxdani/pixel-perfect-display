import React from "react";
import { AbsoluteFill, Audio, OffthreadVideo, Sequence, staticFile, useVideoConfig } from "remotion";
import { useBrandFonts } from "../brand/fonts.ts";
import { colors, FORMATS, SAFE, type Format } from "../brand/tokens.ts";
import { captionsFor, common, fill, type Lang, type VideoId } from "../captions.ts";
import { AsideCard, ASIDE_FRAMES, Intro, INTRO_FRAMES, Outro, OUTRO_FRAMES } from "../components/Cards.tsx";
import { Background, Captions, ProgressBar, TouchIndicator, TypingRing, toCanvas, useFocusZoom, type Zoom } from "../components/motion.tsx";
import { PhoneFrame, phoneGeometry, BEZEL } from "../components/PhoneFrame.tsx";
import { StatusBar } from "../components/StatusBar.tsx";
import { boxOf, eventsAt, FPS, type Timeline } from "../sync.ts";

/*
 * One tutorial video: intro → (optional aside) → the recording in the phone
 * with the motion layer → outro. The recording's sidecar drives every
 * overlay through the Timeline, so cuts and speed-ups keep everything in
 * sync. The same component serves 9:16 and 4:5 (`format`): on 4:5 the
 * phone is smaller and to the right, the captions to the left.
 */
export type TutorialProps = {
  lang: Lang;
  format: Format;
  music?: string;
  sfx?: boolean;
};

import type { TutorialSpec } from "./specs.ts";
export type { TutorialSpec };

export function tutorialDuration(spec: TutorialSpec) {
  return INTRO_FRAMES + (spec.withAside ? ASIDE_FRAMES : 0) + spec.timeline.durationInFrames + OUTRO_FRAMES;
}

export function Tutorial({ spec, lang, format, music, sfx = false }: TutorialProps & { spec: TutorialSpec }) {
  useBrandFonts();
  const { width, height } = FORMATS[format];
  const text = captionsFor(lang, spec.id);
  const c = common[lang];
  const tl = spec.timeline;
  const asideFrames = spec.withAside && text.aside ? ASIDE_FRAMES : 0;
  const recStart = INTRO_FRAMES + asideFrames;
  const recFrames = tl.durationInFrames;
  const compact = format === "4:5";
  return (
    <AbsoluteFill style={{ background: colors.background }}>
      {music ? <Audio src={staticFile(music)} volume={0.35} /> : null}
      <Sequence from={0} durationInFrames={INTRO_FRAMES} name="Intro">
        <Intro title={text.title} compact={compact} />
      </Sequence>
      {asideFrames && text.aside ? (
        <Sequence from={INTRO_FRAMES} durationInFrames={ASIDE_FRAMES} name="Aside">
          <AsideCard title={text.aside.title} text={text.aside.text} />
        </Sequence>
      ) : null}
      <Sequence from={recStart} durationInFrames={recFrames} name="Recording">
        <RecordingScene spec={spec} tl={tl} lang={lang} width={width} height={height} compact={compact} sfx={sfx} total={Object.keys(text.steps).length} stepLabel={(n, total) => fill(c.stepOf, { n, total })} />
      </Sequence>
      <Sequence from={recStart + recFrames} durationInFrames={OUTRO_FRAMES} name="Outro">
        <Outro line={text.outro} site={c.outroSite} compact={compact} />
      </Sequence>
    </AbsoluteFill>
  );
}

function RecordingScene({
  spec,
  tl,
  lang,
  width,
  height,
  compact,
  sfx,
  total,
  stepLabel,
}: {
  spec: TutorialSpec;
  tl: Timeline;
  lang: Lang;
  width: number;
  height: number;
  compact: boolean;
  sfx: boolean;
  total: number;
  stepLabel: (n: number, total: number) => string;
}) {
  const { durationInFrames } = useVideoConfig();
  const text = captionsFor(lang, spec.id);
  // Phone placement per format.
  // 9:16: a 570 px screen keeps the phone inside the top/bottom safe areas with the status band.
  const g = compact ? phoneGeometry(430) : phoneGeometry(570);
  const phoneLeft = compact ? width - SAFE.side - g.bodyWidth : Math.round((width - g.bodyWidth) / 2);
  const phoneTop = compact ? Math.round((height - g.bodyHeight) / 2) + 20 : 420;
  const origin = { x: phoneLeft + BEZEL, y: phoneTop + BEZEL + g.band, scale: g.scale };

  const steps = eventsAt(spec.sidecar, tl, "step");
  const taps = eventsAt(spec.sidecar, tl, "tap");
  const types = eventsAt(spec.sidecar, tl, "type");
  const captionItems = steps.map((e) => {
    const t = text.steps[e.key ?? ""] ?? { title: e.key ?? "" };
    return { frame: e.frame, text: { ...t, step: e.step ?? 1 } };
  });
  // Zooms start at the `focus` events (measured after the scroll), falling back to a step's own box.
  const focusEvents = eventsAt(spec.sidecar, tl, "focus");
  const zooms: Zoom[] = [...focusEvents, ...steps]
    .filter((e) => boxOf(e) && spec.zoomSteps?.[e.key ?? ""])
    .filter((e, i, all) => all.findIndex((x) => x.key === e.key) === i)
    .map((e) => ({ from: e.frame + 2, to: e.frame + (spec.zoomHold ?? 60), box: boxOf(e)!, scale: spec.zoomSteps![e.key ?? ""] }));
  const zoom = useFocusZoom(zooms, origin, { width, height }, { top: phoneTop, right: phoneLeft + g.bodyWidth, lockX: compact });

  const src = staticFile(`recordings/${spec.sidecar.id}.mp4`);

  return (
    <AbsoluteFill>
      <Background glowY={compact ? 0.5 : 0.62} />
      {/* The progress bar sits under the phone, so a zoomed phone covers it instead of being crossed by it. */}
      <div style={{ position: "absolute", left: SAFE.side, right: SAFE.side }}>
        <ProgressBar width={width - SAFE.side * 2} from={0} to={durationInFrames} y={height - SAFE.bottom + 24} />
      </div>
      {/* The phone and everything attached to its screen. */}
      <div style={{ position: "absolute", inset: 0, transform: zoom.transform, transformOrigin: zoom.transformOrigin }}>
        <PhoneFrame screenWidth={g.screenWidth} style={{ position: "absolute", left: phoneLeft, top: phoneTop }}>
          {/* One player per segment: each at its own start and speed. */}
          {tl.segmentFrames().map(({ segment, from, duration }, i) => (
            <Sequence key={i} from={from} durationInFrames={duration} name={`seg ${i + 1}`}>
              <OffthreadVideo
                src={src}
                startFrom={Math.round((segment.from / 1000) * FPS)}
                playbackRate={segment.speed ?? 1}
                muted
                style={{ position: "absolute", left: 0, top: g.band, width: g.screenWidth, height: g.screenHeight - g.band, objectFit: "cover", display: "block" }}
              />
            </Sequence>
          ))}
          <StatusBar scale={g.scale} light={spec.statusBarLight ?? false} band />
        </PhoneFrame>
        {taps.map((e, i) => {
          const b = boxOf(e);
          if (!b) return null;
          const cb = toCanvas(b, origin);
          return <TouchIndicator key={i} at={e.frame} x={cb.x + cb.w / 2} y={cb.y + cb.h / 2} />;
        })}
        {types.map((e, i) => {
          const b = boxOf(e);
          if (!b) return null;
          const cb = toCanvas(b, origin);
          const next = [...taps, ...types].map((x) => x.frame).filter((f) => f > e.frame).sort((a, b2) => a - b2)[0] ?? e.frame + 90;
          return <TypingRing key={`t${i}`} from={e.frame} to={Math.min(next, e.frame + 150)} box={cb} />;
        })}
      </div>
      {/* Captions stay in place while the phone zooms. */}
      <div style={{ position: "absolute", left: SAFE.side, top: compact ? 110 : SAFE.top, width: compact ? width - SAFE.side * 2 - g.bodyWidth - 40 : width - SAFE.side * 2 }}>
        <Captions items={captionItems} total={total} stepLabel={stepLabel} width={compact ? width - SAFE.side * 2 - g.bodyWidth - 40 : width - SAFE.side * 2} compact={compact} />
      </div>
      {sfx ? taps.map((e, i) => <Sequence key={`s${i}`} from={e.frame} durationInFrames={6}><Audio src={staticFile("sfx/tick.wav")} volume={0.04} /></Sequence>) : null}
    </AbsoluteFill>
  );
}

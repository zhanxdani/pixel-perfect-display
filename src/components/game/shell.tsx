import { Play, RotateCcw, Volume2, VolumeX } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { Stage } from "@/components/game/engine/stage";
import type { Dict } from "@/i18n";

export type Phase = "loading" | "ready" | "running" | "paused" | "over" | "failed" | "noGraphics";
type Texts = Dict["game"];

const SOUND = "tourricon:game-sound";

function soundChoice() {
  try {
    return localStorage.getItem(SOUND) !== "off";
  } catch {
    return true;
  }
}

function canDraw() {
  try {
    return !!document.createElement("canvas").getContext("webgl2");
  } catch {
    return false;
  }
}

/**
 * What the games of the site share on the page's side (docs/game.md): loading,
 * the pause with its «3, 2, 1», the sound, leaving in the middle of a run.
 */
export function useStage<G extends Stage>(play: {
  make(canvas: HTMLCanvasElement, paused: () => void, calm: boolean): G;
  load(g: G): Promise<void>;
  /** The page is left: what the run gathered counts too. */
  leave(g: G): void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const game = useRef<G | null>(null);
  const [phase, setPhase] = useState<Phase>("loading");
  const [tries, setTries] = useState(0);
  const [count, setCount] = useState(0);
  const [sound, setSound] = useState(soundChoice);
  const latest = useRef(play);
  latest.current = play;

  useEffect(() => {
    if (!canDraw()) {
      setPhase("noGraphics");
      return;
    }
    let here = true;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const paused = () => {
      setCount(0);
      setPhase("paused");
    };
    let g: G;
    try {
      g = latest.current.make(canvas.current!, paused, calm);
    } catch {
      setPhase("noGraphics");
      return;
    }
    game.current = g;
    latest.current.load(g).then(
      () => here && setPhase("ready"),
      () => here && setPhase("failed"),
    );
    return () => {
      here = false;
      game.current = null;
      latest.current.leave(g);
      g.dispose();
    };
  }, [tries]);

  useEffect(() => {
    game.current?.setSound(sound);
    try {
      localStorage.setItem(SOUND, sound ? "on" : "off");
    } catch {
      // A browser without storage: the choice lives as long as the page.
    }
  }, [sound, phase]);

  /** After a pause: three, two, one — the hands come back to the place. */
  const resume = useCallback(() => {
    setPhase("running");
    setCount(3);
  }, []);
  useEffect(() => {
    if (count === 0) return;
    const id = setTimeout(() => {
      if (count === 1) game.current?.resume();
      setCount(count - 1);
    }, 550);
    return () => clearTimeout(id);
  }, [count]);

  const pause = useCallback(() => {
    if (count) {
      setCount(0);
      setPhase("paused");
    } else game.current?.pause();
  }, [count]);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code !== "KeyP" && e.code !== "Escape") return;
      if (phase === "running") pause();
      else if (phase === "paused") resume();
    };
    window.addEventListener("keydown", down);
    return () => window.removeEventListener("keydown", down);
  }, [phase, pause, resume]);

  const retry = useCallback(() => {
    setPhase("loading");
    setTries((n) => n + 1);
  }, []);

  return { canvas, game, phase, setPhase, count, sound, setSound, pause, resume, retry };
}

type Shell = ReturnType<typeof useStage>;
type Exit = (className: string, children: ReactNode) => ReactNode;

export function SoundButton({ t, shell }: { t: Texts; shell: Pick<Shell, "sound" | "setSound"> }) {
  const { sound, setSound } = shell;
  return (
    <button
      type="button"
      className="game-round"
      onClick={() => setSound(!sound)}
      aria-label={sound ? t.soundOff : t.soundOn}
    >
      {sound ? <Volume2 aria-hidden /> : <VolumeX aria-hidden />}
    </button>
  );
}

export function PauseCard({
  t,
  shell,
  again,
  exit,
}: {
  t: Texts;
  shell: Pick<Shell, "sound" | "setSound" | "resume">;
  again: () => void;
  exit: Exit;
}) {
  return (
    <section
      className="game-veil"
      role="dialog"
      aria-modal="true"
      aria-label={t.pause}
      data-testid="game-pause"
    >
      <div className="game-card">
        <h2>{t.pause}</h2>
        <button type="button" className="game-main" onClick={shell.resume} autoFocus>
          <Play aria-hidden /> {t.resume}
        </button>
        <div className="game-row">
          <SoundButton t={t} shell={shell} />
          <button type="button" className="game-second" onClick={again}>
            <RotateCcw aria-hidden /> {t.again}
          </button>
          {exit("game-second", t.exit)}
        </div>
      </div>
    </section>
  );
}

export function TroubleCard({
  t,
  shell,
  exit,
}: {
  t: Texts;
  shell: Pick<Shell, "phase" | "retry">;
  exit: Exit;
}) {
  const failed = shell.phase === "failed";
  if (!failed && shell.phase !== "noGraphics") return null;
  return (
    <section className="game-veil" role="alert">
      <div className="game-card">
        <p className="game-trouble">{failed ? t.failed : t.noGraphics}</p>
        {failed ? (
          <button type="button" className="game-main" onClick={shell.retry}>
            {t.retry}
          </button>
        ) : null}
        <div className="game-row">{exit("game-second", t.exit)}</div>
      </div>
    </section>
  );
}

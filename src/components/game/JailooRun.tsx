import { ArrowDown, ArrowLeftRight, ArrowUp, Pause, RotateCcw } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { JailooGame, type Hud, type Result } from "@/components/game/engine/game";
import type { PlaceKey } from "@/components/game/engine/places";
import { POWER_TIME, type Move, type PowerKind } from "@/components/game/engine/rules";
import { PauseCard, SoundButton, TroubleCard, useStage } from "@/components/game/shell";
import type { Dict } from "@/i18n";
import { cn } from "@/lib/utils";
import "./game.css";

type Texts = Dict["game"];

const MOVES: Record<string, Move> = {
  ArrowLeft: "left",
  KeyA: "left",
  ArrowRight: "right",
  KeyD: "right",
  ArrowUp: "up",
  KeyW: "up",
  Space: "up",
  ArrowDown: "down",
  KeyS: "down",
};
const POWERS: { kind: PowerKind; icon: string }[] = [
  { kind: "tumar", icon: "🧿" },
  { kind: "kymyz", icon: "🥣" },
  { kind: "eagle", icon: "🦅" },
];
const SWIPE = 24;

/**
 * The game itself (docs/game.md): the scene, the figures over it, the start, the
 * pause and the result. It knows nothing of the account: `onStart` tells that a
 * run began, `onOver` how it ended or where it was left, `account` is drawn in
 * the result.
 */
export function JailooRun({
  t,
  models,
  number,
  pointsWord,
  best,
  exit,
  other,
  account,
  tours,
  onStart,
  onOver,
}: {
  t: Texts;
  /** The address of jailoo.glb. */
  models: string;
  number: (n: number) => string;
  /** «очко», «очка», «очков». */
  pointsWord: (n: number) => string;
  best: number;
  exit: (className: string, children: ReactNode) => ReactNode;
  /** The way to the other game. */
  other?: (className: string) => ReactNode;
  account?: ReactNode;
  tours?: (place: PlaceKey, className: string) => ReactNode;
  onStart: () => void;
  onOver: (r: Result) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const figures = useRef<{ score: HTMLElement | null; coins: HTMLElement | null }>({
    score: null,
    coins: null,
  });
  const rings = useRef(new Map<PowerKind, HTMLElement>());
  const [place, setPlace] = useState<PlaceKey>("jailoo");
  const [powers, setPowers] = useState("");
  const [result, setResult] = useState<(Result & { record: boolean }) | null>(null);
  const latest = useRef({ onStart, onOver, best, number });
  latest.current = { onStart, onOver, best, number };

  const shell = useStage<JailooGame>({
    make: (canvas, paused, calm) =>
      new JailooGame(
        canvas,
        {
          hud(h: Hud) {
            const { score, coins } = figures.current;
            if (score) score.textContent = latest.current.number(h.score);
            if (coins) coins.textContent = latest.current.number(h.coins);
            let active = "";
            for (const { kind } of POWERS) {
              const left = h.power[kind];
              if (left === undefined) continue;
              active += `${kind} `;
              const part = POWER_TIME[kind] === Infinity ? 1 : left / POWER_TIME[kind];
              rings.current.get(kind)?.style.setProperty("--left", String(part));
            }
            setPowers(active);
          },
          place: (k: PlaceKey) => setPlace(k),
          paused,
          over(r: Result) {
            setResult({ ...r, record: r.score > latest.current.best });
            setPowers("");
            shell.setPhase("over");
            latest.current.onOver(r);
          },
        },
        calm,
      ),
    load: (g) => g.load(models),
    leave(g) {
      const left = g.unfinished();
      if (left) latest.current.onOver(left);
    },
  });
  const { canvas, game, phase, setPhase, count, pause } = shell;

  const start = useCallback(() => {
    setResult(null);
    setPlace("jailoo");
    // «Ещё раз» from a pause: the points of the run before it count.
    const left = game.current?.unfinished();
    if (left) latest.current.onOver(left);
    latest.current.onStart();
    game.current?.start(Math.floor(Math.random() * 2 ** 31));
    setPhase("running");
  }, [game, setPhase]);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const move = MOVES[e.code];
      if (!move || phase !== "running") return;
      e.preventDefault();
      if (!e.repeat) game.current?.move(move);
    };
    window.addEventListener("keydown", down);
    return () => window.removeEventListener("keydown", down);
  }, [phase, game]);

  // A swipe counts as soon as the finger has gone far enough, not when it leaves.
  useEffect(() => {
    const el = box.current;
    if (!el || phase !== "running") return;
    let from: { id: number; x: number; y: number; done: Move | null } | null = null;
    const down = (e: PointerEvent) => {
      if ((e.target as Element).closest("button, a")) return;
      from = { id: e.pointerId, x: e.clientX, y: e.clientY, done: null };
    };
    const move = (e: PointerEvent) => {
      if (!from || e.pointerId !== from.id) return;
      const dx = e.clientX - from.x;
      const dy = e.clientY - from.y;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE) return;
      const m: Move =
        Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? "left" : "right") : dy < 0 ? "up" : "down";
      from.x = e.clientX;
      from.y = e.clientY;
      // One long swipe is one move; a turn of the finger is another.
      if (m === from.done) return;
      from.done = m;
      game.current?.move(m);
    };
    const up = () => (from = null);
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    return () => {
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
    };
  }, [phase, game]);

  const playing = phase === "running" || phase === "paused";

  return (
    <div
      ref={box}
      className={cn("game-box", phase === "running" && "game-box-live")}
      data-testid="game"
      data-phase={phase}
    >
      <canvas ref={canvas} className="game-canvas" aria-hidden />

      {playing ? (
        <>
          <div className="game-top">
            <div className="game-figures">
              <span
                className="game-score"
                ref={(el) => void (figures.current.score = el)}
                data-testid="game-score"
              />
              <span className="game-coins">
                <i className="game-coin" aria-hidden />
                <span ref={(el) => void (figures.current.coins = el)} />
                <span className="sr-only">{t.coinsName}</span>
              </span>
              <span className="game-powers">
                {POWERS.filter((p) => powers.includes(p.kind)).map((p) => (
                  <span
                    key={p.kind}
                    className="game-power"
                    title={t.powers[p.kind]}
                    ref={(el) =>
                      void (el ? rings.current.set(p.kind, el) : rings.current.delete(p.kind))
                    }
                  >
                    <b aria-hidden>{p.icon}</b>
                    <small>{t.powers[p.kind]}</small>
                  </span>
                ))}
              </span>
            </div>
            {phase === "running" ? (
              <button type="button" className="game-round" onClick={pause} aria-label={t.pause}>
                <Pause aria-hidden />
              </button>
            ) : null}
          </div>
          <p key={place} className="game-place" aria-live="polite">
            {t.places[place]}
          </p>
          {count ? (
            <p key={count} className="game-count" aria-live="assertive">
              {count}
            </p>
          ) : null}
        </>
      ) : null}

      {phase === "loading" || phase === "ready" ? (
        <section className="game-start" data-testid="game-start">
          <h1>{t.title}</h1>
          <div className="game-start-foot">
            {best > 0 ? <p className="game-best">{t.best.replace("{n}", number(best))}</p> : null}
            <button
              type="button"
              className="game-main"
              onClick={start}
              disabled={phase === "loading"}
            >
              {phase === "loading" ? t.loading : t.play}
            </button>
            <div className="game-how">
              <p className="game-lead">{t.lead}</p>
              <span className="game-how-touch">{t.touch}</span>
              <span className="game-how-keys">{t.keys}</span>
              <ul>
                <li>
                  <ArrowLeftRight aria-hidden /> {t.moves.side}
                </li>
                <li>
                  <ArrowUp aria-hidden /> {t.moves.up}
                </li>
                <li>
                  <ArrowDown aria-hidden /> {t.moves.down}
                </li>
              </ul>
            </div>
          </div>
          <div className="game-corner">
            {exit("game-round", <span aria-hidden>×</span>)}
            {other?.("game-other")}
            <SoundButton t={t} shell={shell} />
          </div>
        </section>
      ) : null}

      {phase === "paused" ? <PauseCard t={t} shell={shell} again={start} exit={exit} /> : null}

      {phase === "over" && result ? (
        <section
          className="game-veil"
          role="dialog"
          aria-modal="true"
          aria-label={t.over}
          data-testid="game-over"
        >
          <div className="game-card">
            <h2>{result.record ? t.newBest : t.over}</h2>
            <p className="game-total" data-testid="game-total">
              {number(result.score)}
              <small>{pointsWord(result.score)}</small>
            </p>
            <ul className="game-facts">
              <li>
                {t.metresName} <b>{t.metres.replace("{n}", number(result.metres))}</b>
              </li>
              <li>
                {t.coinsName} <b>{number(result.coins)}</b>
              </li>
              <li>
                <b>{result.record ? t.places[place] : t.best.replace("{n}", number(best))}</b>
              </li>
            </ul>
            {account}
            <button type="button" className="game-main" onClick={start} autoFocus>
              <RotateCcw aria-hidden /> {t.again}
            </button>
            <div className="game-row">
              {tours?.(place, "game-second")}
              {exit("game-second", t.exit)}
            </div>
            {other?.("game-other")}
          </div>
        </section>
      ) : null}

      <TroubleCard t={t} shell={shell} exit={exit} />
    </div>
  );
}

import { Bot, Hand, MousePointer2, Pause, RotateCcw, Zap } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  OtaraGame,
  type OtaraHud,
  type OtaraResult,
  type RivalKey,
  type Who,
} from "@/components/game/otara/scene";
import { DAY, type OtaraEvent } from "@/components/game/otara/rules";
import { PauseCard, SoundButton, TroubleCard, useStage } from "@/components/game/shell";
import type { Dict } from "@/i18n";
import { cn } from "@/lib/utils";
import "./game.css";
import "./otara.css";

type Texts = Dict["otara"];
type Tell = { id: number; text: string; kind: "good" | "bad" | "plain" };
type Row = { who: Who; n: number; place: number };

const KEYS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  KeyA: [-1, 0],
  ArrowRight: [1, 0],
  KeyD: [1, 0],
  ArrowUp: [0, -1],
  KeyW: [0, -1],
  ArrowDown: [0, 1],
  KeyS: [0, 1],
};
/** The first four and, when lower, the player. */
const TABLE = 4;

/**
 * «Отара» (docs/game.md): the figures over the field, the reins, the start and
 * the result. Like JailooRun, it knows nothing of the account.
 */
export function OtaraRun({
  t,
  shared,
  models,
  number,
  pointsWord,
  sheepWord,
  best,
  exit,
  other,
  tours,
  account,
  onStart,
  onOver,
}: {
  t: Texts;
  /** What the games say alike: the pause, the sound, a failure. */
  shared: Dict["game"];
  /** The addresses of jailoo.glb and otara.glb. */
  models: [string, string];
  number: (n: number) => string;
  pointsWord: (n: number) => string;
  sheepWord: (n: number) => string;
  best: number;
  exit: (className: string, children: ReactNode) => ReactNode;
  /** The way to the other game. */
  other?: (className: string) => ReactNode;
  tours?: (className: string) => ReactNode;
  account?: ReactNode;
  onStart: () => void;
  onOver: (r: OtaraResult) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const over = useRef<HTMLDivElement>(null);
  const stick = useRef<HTMLDivElement>(null);
  const figures = useRef<Partial<Record<"sheep" | "score" | "word", HTMLElement | null>>>({});
  const sun = useRef<SVGGElement>(null);
  const dashButton = useRef<HTMLButtonElement>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [powers, setPowers] = useState({ kymyz: false, dog: false });
  const [tells, setTells] = useState<Tell[]>([]);
  const [result, setResult] = useState<(OtaraResult & { record: boolean }) | null>(null);
  const told = useRef({ rows: "", powers: "", id: 0, lost: 0, left: 0 });
  const now = { t, onStart, onOver, best, number, pointsWord, sheepWord };
  const latest = useRef(now);
  latest.current = now;

  const say = useCallback((text: string, kind: Tell["kind"]) => {
    const id = ++told.current.id;
    setTells((l) => [...l.slice(-1), { id, text, kind }]);
    setTimeout(() => setTells((l) => l.filter((x) => x.id !== id)), 2600);
  }, []);

  const hud = useCallback((h: OtaraHud) => {
    const { number: num, pointsWord: points, sheepWord: sheep } = latest.current;
    const f = figures.current;
    if (f.sheep) f.sheep.textContent = num(h.sheep);
    if (f.word) f.word.textContent = sheep(h.sheep);
    if (f.score) f.score.textContent = `${num(h.score)} ${points(h.score)}`;
    // The sun goes over its arc: the clock of the game.
    const a = Math.PI * (1 - h.day);
    sun.current?.setAttribute(
      "transform",
      `translate(${60 + Math.cos(a) * 48} ${50 - Math.sin(a) * 38})`,
    );
    const sky = sun.current?.parentElement;
    sky?.style.setProperty("--day", String(h.day));
    // In tens of seconds: for those who hear the page.
    const left = Math.ceil(((1 - h.day) * DAY) / 10) * 10;
    if (left !== told.current.left) {
      told.current.left = left;
      sky?.setAttribute("aria-label", latest.current.t.sun.replace("{n}", num(left)));
    }
    dashButton.current?.style.setProperty("--wait", String(h.dashWait / 4));
    const key = h.rank.map((r) => `${r.who}${r.n}`).join();
    if (key !== told.current.rows) {
      told.current.rows = key;
      const all = h.rank.map((r, i) => ({ ...r, place: i + 1 }));
      const me = all.find((r) => r.who === "me")!;
      setRows(me.place <= TABLE ? all.slice(0, TABLE) : [...all.slice(0, TABLE - 1), me]);
    }
    const active = `${h.kymyz > 0}${h.dog > 0}`;
    if (active !== told.current.powers) {
      told.current.powers = active;
      setPowers({ kymyz: h.kymyz > 0, dog: h.dog > 0 });
    }
  }, []);

  const tell = useCallback(
    (e: OtaraEvent, who: Who | null) => {
      const { t: x } = latest.current;
      const name = who && who !== "me" ? x.names[who] : "";
      switch (e.type) {
        case "hunted":
        case "bite":
        case "dusk":
          return say(x.tell[e.type], "bad");
        case "scared":
        case "spared":
        case "kymyz":
        case "taigan":
          return say(x.tell[e.type], "good");
        case "king":
          return say(x.tell.king, "plain");
        case "kingTaken":
          return who === "me"
            ? say(x.tell.kingMine, "good")
            : say(x.tell.kingOther.replace("{name}", name), "plain");
        case "lost":
          // Once for a meeting, not for each sheep.
          if (Date.now() - told.current.lost > 5000)
            say(x.tell.lost.replace("{name}", name), "bad");
          told.current.lost = Date.now();
          return;
        case "place":
          if (e.place === 1) say(x.tell.first, "good");
          return;
        case "over":
          say(e.why === "sunset" ? x.sunset : x.gone, e.why === "sunset" ? "good" : "bad");
      }
    },
    [say],
  );

  const shell = useStage<OtaraGame>({
    make: (canvas, paused, calm) =>
      new OtaraGame(
        canvas,
        over.current!,
        {
          hud,
          tell,
          paused,
          over(r) {
            setResult({ ...r, record: r.score > latest.current.best });
            shell.setPhase("over");
            latest.current.onOver(r);
          },
        },
        t,
        calm,
      ),
    load: (g) => g.load(...models),
    leave(g) {
      const left = g.unfinished();
      if (left) latest.current.onOver(left);
    },
  });
  const { canvas, game, phase, setPhase, count, pause } = shell;

  const start = useCallback(() => {
    setResult(null);
    setTells([]);
    const left = game.current?.unfinished();
    if (left) latest.current.onOver(left);
    latest.current.onStart();
    game.current?.start(Math.floor(Math.random() * 2 ** 31));
    setPhase("running");
  }, [game, setPhase]);

  const dash = useCallback(() => game.current?.dash(), [game]);

  // The keys: several at once make a slanting way.
  useEffect(() => {
    if (phase !== "running") return;
    const held = new Set<string>();
    const go = () => {
      let x = 0;
      let z = 0;
      for (const k of held) {
        x += KEYS[k]![0];
        z += KEYS[k]![1];
      }
      game.current?.steer(x, z);
    };
    const down = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code === "Space") {
        e.preventDefault();
        if (!e.repeat) dash();
      } else if (KEYS[e.code]) {
        e.preventDefault();
        held.add(e.code);
        go();
      }
    };
    const up = (e: KeyboardEvent) => {
      if (held.delete(e.code)) go();
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      if (held.size) game.current?.steer(0, 0);
    };
  }, [phase, game, dash]);

  // A mouse leads by where it is; a finger by how far it went from where it was put.
  useEffect(() => {
    const el = box.current;
    if (!el || phase !== "running") return;
    let from: { id: number; x: number; y: number } | null = null;
    const show = (e: PointerEvent | null) => {
      const s = stick.current;
      if (!s) return;
      s.hidden = !from || !e;
      if (!from || !e) return;
      const b = el.getBoundingClientRect();
      const dx = e.clientX - from.x;
      const dy = e.clientY - from.y;
      const k = Math.min(1, 44 / (Math.hypot(dx, dy) || 1));
      s.style.transform = `translate(${from.x - b.left}px, ${from.y - b.top}px)`;
      s.style.setProperty("--x", `${dx * k}px`);
      s.style.setProperty("--y", `${dy * k}px`);
    };
    const down = (e: PointerEvent) => {
      if ((e.target as Element).closest("button, a")) return;
      if (e.pointerType === "mouse") return void dash();
      // The second finger is «Чү!».
      if (from) return void dash();
      from = { id: e.pointerId, x: e.clientX, y: e.clientY };
      show(e);
    };
    const move = (e: PointerEvent) => {
      if (e.pointerType === "mouse") {
        const b = el.getBoundingClientRect();
        const dx = e.clientX - b.left - b.width / 2;
        const dy = e.clientY - b.top - b.height / 2;
        const far = Math.hypot(dx, dy);
        game.current?.steer(far < 24 ? 0 : dx / 90, far < 24 ? 0 : dy / 90);
        return;
      }
      if (!from || e.pointerId !== from.id) return;
      game.current?.steer((e.clientX - from.x) / 34, (e.clientY - from.y) / 34);
      show(e);
    };
    // The finger may rest: the shepherd rides on.
    const up = (e: PointerEvent) => {
      if (from?.id !== e.pointerId) return;
      from = null;
      show(null);
    };
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    return () => {
      from = null;
      show(null);
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
    };
  }, [phase, game, dash]);

  const playing = phase === "running" || phase === "paused";
  const name = (who: Who) => (who === "me" ? t.me : t.names[who as RivalKey]);

  return (
    <div
      ref={box}
      className={cn("game-box otara-box", phase === "running" && "game-box-live")}
      data-testid="otara"
      data-phase={phase}
    >
      <canvas ref={canvas} className="game-canvas" aria-hidden />
      <div ref={over} className="otara-over" aria-hidden />
      <div ref={stick} className="otara-stick" hidden aria-hidden>
        <i />
      </div>

      {playing ? (
        <>
          <div className="game-top">
            <div className="game-figures">
              <span className="otara-sheep">
                <b ref={(el) => void (figures.current.sheep = el)} data-testid="otara-sheep" />
                <span ref={(el) => void (figures.current.word = el)} />
              </span>
              <span
                className="otara-score"
                ref={(el) => void (figures.current.score = el)}
                data-testid="otara-score"
              />
              <span className="game-powers">
                {powers.kymyz ? <b className="otara-power">🥣</b> : null}
                {powers.dog ? <b className="otara-power">🐕</b> : null}
              </span>
            </div>
            <svg className="otara-sun" viewBox="0 0 120 58" role="img">
              <path d="M12 50a48 38 0 0 1 96 0" pathLength={1} />
              <path d="M12 50a48 38 0 0 1 96 0" pathLength={1} className="otara-sun-gone" />
              <path d="M2 54h116" className="otara-sun-land" />
              <g ref={sun}>
                <circle r="8" />
              </g>
            </svg>
            <div className="otara-right">
              <button
                type="button"
                className={cn("game-round", phase === "paused" && "invisible")}
                onClick={pause}
                aria-label={shared.pause}
              >
                <Pause aria-hidden />
              </button>
              <ol className="otara-table" aria-label={t.table}>
                {rows.map((r) => (
                  <li key={r.who} className={r.who === "me" ? "otara-me" : undefined}>
                    <small>{r.place}</small>
                    <span>{name(r.who)}</span>
                    <b>{number(r.n)}</b>
                  </li>
                ))}
              </ol>
            </div>
          </div>
          <div className="otara-tells" aria-live="polite">
            {tells.map((x) => (
              <p key={x.id} className={`otara-tell otara-tell-${x.kind}`}>
                {x.text}
              </p>
            ))}
          </div>
          {count ? (
            <p key={count} className="game-count" aria-live="assertive">
              {count}
            </p>
          ) : null}
          {phase === "running" ? (
            <button
              ref={dashButton}
              type="button"
              className="otara-dash"
              onPointerDown={dash}
              aria-label={t.dashName}
            >
              {t.dash}
            </button>
          ) : null}
        </>
      ) : null}

      {phase === "loading" || phase === "ready" ? (
        <section className="game-start otara-start" data-testid="otara-start">
          <h1>{t.title}</h1>
          <div className="game-start-foot">
            {best > 0 ? (
              <p className="game-best">{shared.best.replace("{n}", number(best))}</p>
            ) : null}
            <button
              type="button"
              className="game-main"
              onClick={start}
              disabled={phase === "loading"}
            >
              {phase === "loading" ? t.loading : t.play}
            </button>
            <div className="game-how otara-how">
              <p className="game-lead">{t.lead}</p>
              <ul>
                <li className="otara-how-touch">
                  <Hand aria-hidden />
                  <span>
                    <b>{t.touch}</b>: {t.how.go}
                  </span>
                </li>
                <li className="otara-how-keys">
                  <MousePointer2 aria-hidden />
                  <span>
                    <b>{t.keys}</b>: {t.how.go}
                  </span>
                </li>
                <li>
                  <i className="otara-ring otara-ring-prey" aria-hidden /> {t.how.prey}
                </li>
                <li>
                  <i className="otara-ring otara-ring-danger" aria-hidden /> {t.how.danger}
                </li>
                <li className="otara-how-touch">
                  <Zap aria-hidden /> {t.how.dash}
                </li>
                <li className="otara-how-keys">
                  <Zap aria-hidden /> {t.how.dashKeys}
                </li>
                <li>
                  <Bot aria-hidden /> {t.how.rivals}
                </li>
              </ul>
            </div>
          </div>
          <div className="game-corner">
            {exit("game-round", <span aria-hidden>×</span>)}
            {other?.("game-other")}
            <SoundButton t={shared} shell={shell} />
          </div>
        </section>
      ) : null}

      {phase === "paused" ? <PauseCard t={shared} shell={shell} again={start} exit={exit} /> : null}

      {phase === "over" && result ? (
        <section
          className="game-veil"
          role="dialog"
          aria-modal="true"
          aria-label={result.why === "sunset" ? t.sunset : t.gone}
          data-testid="otara-result"
        >
          <div className="game-card">
            <h2>
              {result.why === "sunset"
                ? `${t.sunset}: ${t.place.replace("{n}", String(result.place))}`
                : t.gone}
            </h2>
            <p className="game-total" data-testid="otara-total">
              {number(result.score)}
              <small>{result.record ? shared.newBest : pointsWord(result.score)}</small>
            </p>
            <ul className="game-facts">
              <li>
                {t.largest} <b>{number(result.best)}</b>
              </li>
              <li>
                {t.taken} <b>{number(result.taken)}</b>
              </li>
            </ul>
            {account}
            <button type="button" className="game-main" onClick={start} autoFocus>
              <RotateCcw aria-hidden /> {shared.again}
            </button>
            <div className="game-row">
              {tours?.("game-second")}
              {exit("game-second", shared.exit)}
            </div>
            {other?.("game-other")}
          </div>
        </section>
      ) : null}

      <TroubleCard t={shared} shell={shell} exit={exit} />
    </div>
  );
}

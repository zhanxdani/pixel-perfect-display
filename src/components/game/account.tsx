import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Gamepad2 } from "lucide-react";
import { useCallback, useRef, useState, type ReactNode } from "react";
import {
  count,
  formatNumberIn,
  localePath,
  pluralWord,
  routeTo,
  UNITS,
  useLang,
  useT,
} from "@/i18n";
import { track } from "@/lib/analytics";
import { useAuth } from "@/lib/auth";
import {
  browserBest,
  gameKey,
  GAME_PATHS,
  keepBrowserBest,
  refused,
  startRun,
  useMyGame,
  type GameAnswer,
  type GameId,
} from "@/lib/game";
import { useXpOn, xpKeys } from "@/lib/xp";

/** Where the points of the last run are on their way to the account. */
type Sent =
  | { state: "guest" }
  | { state: "saving" }
  | { state: "failed"; retry: (() => void) | null }
  | { state: "done"; answer: GameAnswer };

/** What a run ends with, whatever the game. */
type Score = { score: number } & Record<string, string | number | boolean | null>;

/**
 * A game and the account (docs/game.md): who plays, the record, where the points
 * went, the ways out of the game. finish() is the game's own, it must not change.
 */
export function useGameAccount<R extends Score>(
  game: GameId,
  finish: (run: string, r: R) => Promise<GameAnswer>,
) {
  const lang = useLang();
  const t = useT();
  const uid = useAuth().user?.id ?? null;
  const qc = useQueryClient();
  const my = useMyGame(game);
  const [here, setHere] = useState(() => browserBest(game));
  const best = uid ? (my.data?.best ?? here) : here;
  const [sent, setSent] = useState<Sent>({ state: "guest" });
  // The run going on: its number in the database, or null for a guest's.
  const run = useRef<Promise<string> | null>(null);
  const number = useCallback((n: number) => formatNumberIn(lang, n), [lang]);

  const onStart = useCallback(() => {
    track("game_start", { lang, game, guest: !uid });
    run.current = uid ? startRun(game) : null;
    // Its failure is told at the end of the run.
    run.current?.catch(() => {});
  }, [lang, game, uid]);

  const send = useCallback(
    async (from: Promise<string>, r: R) => {
      // An answer about an earlier run does not get into the next one's result.
      const shown = (s: Sent) => {
        if (run.current === from) setSent(s);
      };
      shown({ state: "saving" });
      const id = await from.catch(() => null);
      if (!id) return shown({ state: "failed", retry: null });
      try {
        const answer = await finish(id, r);
        qc.setQueryData(gameKey(game, uid), answer);
        void qc.invalidateQueries({ queryKey: xpKeys.my(uid) });
        shown({ state: "done", answer });
      } catch (e) {
        shown({ state: "failed", retry: refused(e) ? null : () => void send(from, r) });
      }
    },
    [qc, game, uid, finish],
  );

  const onOver = useCallback(
    (r: R) => {
      track("game_over", { lang, game, guest: !run.current, ...r });
      keepBrowserBest(game, r.score);
      setHere(browserBest(game));
      if (run.current) void send(run.current, r);
      else setSent({ state: "guest" });
    },
    [lang, game, send],
  );

  const another: GameId = game === "jailoo" ? "otara" : "jailoo";
  const { title: name } = another === "otara" ? t.otara : t.game;
  return {
    best,
    number,
    pointsWord: (n: number) => pluralWord(lang, n, UNITS.point),
    onStart,
    onOver,
    account: <Account game={game} sent={sent} number={number} />,
    exit: (className: string, children: ReactNode) => (
      <Link to={routeTo(lang, "/")} className={className} aria-label={t.game.exit}>
        {children}
      </Link>
    ),
    /** The way to the other game. */
    other: (className: string) => (
      <Link
        to={routeTo(lang, GAME_PATHS[another])}
        className={className}
        aria-label={t.game.other.replace("{name}", name)}
      >
        <Gamepad2 aria-hidden /> {name}
      </Link>
    ),
  };
}

function Account({
  game,
  sent,
  number,
}: {
  game: GameId;
  sent: Sent;
  number: (n: number) => string;
}) {
  const lang = useLang();
  const t = useT().game.account;
  // Experience is not shown anywhere until «battle» is open (docs/xp.md).
  const xpOn = useXpOn();
  const box = (children: ReactNode) => (
    <div className="game-account" data-testid="game-account" aria-live="polite">
      {children}
    </div>
  );

  if (sent.state === "guest")
    return box(
      <>
        <span>{t.signIn}</span>
        <Link
          to={routeTo(lang, "/login")}
          search={{ redirect: localePath(lang, GAME_PATHS[game]) }}
          className="game-second"
        >
          {t.signInButton}
        </Link>
      </>,
    );
  if (sent.state === "saving") return box(<span>{t.saving}</span>);
  if (sent.state === "failed")
    return box(
      <>
        <span>{t.failed}</span>
        {sent.retry ? (
          <button type="button" className="game-second" onClick={sent.retry}>
            {t.retry}
          </button>
        ) : null}
      </>,
    );

  const { xp, today_xp, today_points, day_xp, points_per_xp } = sent.answer;
  // Hidden, or switched off by the administrator (no experience a day, no price of one).
  if (!xpOn || day_xp === 0 || points_per_xp === 0) return box(<strong>{t.saved}</strong>);
  const left = points_per_xp - (today_points % points_per_xp);
  return box(
    <>
      {xp > 0 ? <strong>{t.earned.replace("{xp}", number(xp))}</strong> : null}
      <span>{t.today.replace("{xp}", number(today_xp)).replace("{max}", number(day_xp))}</span>
      <div className="game-bar" aria-hidden>
        <i style={{ width: `${Math.min(100, (today_xp / day_xp) * 100)}%` }} />
      </div>
      <small>
        {today_xp >= day_xp ? t.full : t.toNext.replace("{points}", count(lang, left, UNITS.point))}
      </small>
    </>,
  );
}

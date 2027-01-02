import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useCallback, useRef, useState, type ReactNode } from "react";
import models from "@/assets/game/jailoo.glb?url";
import { JailooRun } from "@/components/game/JailooRun";
import type { Result } from "@/components/game/engine/game";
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
  finishRun,
  gameKey,
  keepBrowserBest,
  refused,
  startRun,
  useMyGame,
  type GameAnswer,
} from "@/lib/game";
import { useXpOn, xpKeys } from "@/lib/xp";

/** Where the points of the last run are on their way to the account. */
type Sent =
  | { state: "guest" }
  | { state: "saving" }
  | { state: "failed"; retry: (() => void) | null }
  | { state: "done"; answer: GameAnswer };

/** The game with the account (docs/game.md): who plays, the record, where the points went. */
export function GameScreen() {
  const lang = useLang();
  const t = useT().game;
  const uid = useAuth().user?.id ?? null;
  const qc = useQueryClient();
  const my = useMyGame();
  const [here, setHere] = useState(browserBest);
  const best = uid ? (my.data?.best ?? here) : here;
  const [sent, setSent] = useState<Sent>({ state: "guest" });
  // The run going on: its number in the database, or null for a guest's.
  const run = useRef<Promise<string> | null>(null);
  const number = useCallback((n: number) => formatNumberIn(lang, n), [lang]);

  const onStart = useCallback(() => {
    track("game_start", { lang, guest: !uid });
    run.current = uid ? startRun() : null;
    // Its failure is told at the end of the run.
    run.current?.catch(() => {});
  }, [lang, uid]);

  const send = useCallback(
    async (from: Promise<string>, r: Result) => {
      // An answer about an earlier run does not get into the next one's result.
      const shown = (s: Sent) => {
        if (run.current === from) setSent(s);
      };
      shown({ state: "saving" });
      const id = await from.catch(() => null);
      if (!id) return shown({ state: "failed", retry: null });
      try {
        const answer = await finishRun(id, r);
        qc.setQueryData(gameKey(uid), answer);
        void qc.invalidateQueries({ queryKey: xpKeys.my(uid) });
        shown({ state: "done", answer });
      } catch (e) {
        shown({ state: "failed", retry: refused(e) ? null : () => void send(from, r) });
      }
    },
    [qc, uid],
  );

  const onOver = useCallback(
    (r: Result) => {
      track("game_over", { lang, guest: !run.current, ...r });
      keepBrowserBest(r.score);
      setHere(browserBest());
      if (run.current) void send(run.current, r);
      else setSent({ state: "guest" });
    },
    [lang, send],
  );

  return (
    <JailooRun
      t={t}
      models={models}
      number={number}
      pointsWord={(n) => pluralWord(lang, n, UNITS.point)}
      best={best}
      onStart={onStart}
      onOver={onOver}
      account={<Account sent={sent} number={number} />}
      exit={(className, children) => (
        <Link to={routeTo(lang, "/")} className={className} aria-label={t.exit}>
          {children}
        </Link>
      )}
      tours={(place, className) => (
        <Link
          to={routeTo(lang, "/tours")}
          search={{ q: t.toursTo[place] }}
          className={className}
          onClick={() => track("game_tours_click", { lang, place })}
        >
          {t.tours.replace("{place}", t.toursTo[place])}
        </Link>
      )}
    />
  );
}

function Account({ sent, number }: { sent: Sent; number: (n: number) => string }) {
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
          search={{ redirect: localePath(lang, "/game") }}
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

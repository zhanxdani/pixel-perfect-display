import { useRouterState } from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";
import { NotFoundPage } from "@/components/NotFoundPage";
import { useOwnPart } from "@/hooks/use-page-part";
import { stripLang, useT } from "@/i18n";
import type { GameId } from "@/lib/game";
import { useFlag } from "@/lib/siteFlags";

// three.js, the scene and its models come only to these pages (docs/game.md).
const SCREENS = {
  jailoo: () => import("@/components/game/GameScreen").then((m) => m.GameScreen),
  otara: () => import("@/components/game/OtaraScreen").then((m) => m.OtaraScreen),
} as const satisfies Record<GameId, () => Promise<() => ReactNode>>;

/**
 * «Галоп по джайлоо» (docs/game.md) — /game, /en/game, /ky/game: the 3D game on
 * the whole screen, behind the switch «game». The server draws the title and
 * what the game is about; the game comes in files of its own.
 */
export function GamePage() {
  return useFlag("game") ? <Game game="jailoo" /> : <NotFoundPage />;
}
/** «Отара» — /game/otara, /en/game/otara, /ky/game/otara. */
export function OtaraPage() {
  return useFlag("game") ? <Game game="otara" /> : <NotFoundPage />;
}

function Game({ game }: { game: GameId }) {
  const texts = useT();
  const t = texts.game;
  const { title, lead, loading } = game === "otara" ? texts.otara : t;
  const { Part: Screen, failed, retry } = useOwnPart(SCREENS[game], { needed: true });

  // The page under the game does not scroll along with the swipes.
  useEffect(() => {
    const { style } = document.documentElement;
    const was = [style.overflow, style.overscrollBehavior] as const;
    style.overflow = "hidden";
    style.overscrollBehavior = "none";
    return () => {
      [style.overflow, style.overscrollBehavior] = was;
    };
  }, []);

  return (
    <div className="fixed inset-0 z-[70] overflow-hidden bg-[linear-gradient(#58aee6,#d4effa_46%,#b6d873_46.5%,#8cc04d)]">
      {Screen ? (
        <Screen />
      ) : (
        <div className="flex h-full flex-col items-center justify-center gap-4 px-6 text-center text-[#123a3f]">
          <h1 className="h1-display">{title}</h1>
          <p className="max-w-md text-[17px]">{lead}</p>
          {failed ? (
            <>
              <p role="alert" className="max-w-md text-[15px] font-semibold">
                {t.failed}
              </p>
              <button
                type="button"
                onClick={retry}
                className="inline-flex h-12 items-center rounded-[14px] bg-[#123a3f] px-6 text-[16px] font-semibold text-white"
              >
                {t.retry}
              </button>
            </>
          ) : (
            <p role="status" className="text-[15px] font-semibold">
              {loading}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * The site's header, footer, tab bar and helpers: everywhere but on the pages of
 * the games, which take the whole screen. The congratulation with a new league
 * waits too, and comes once the person leaves the game.
 */
export function OutsideGame({ children }: { children: ReactNode }) {
  const path = useRouterState({ select: (s) => (s.resolvedLocation ?? s.location).pathname });
  const on = useFlag("game");
  return on && /^\/game(\/otara)?\/?$/.test(stripLang(path)) ? null : children;
}

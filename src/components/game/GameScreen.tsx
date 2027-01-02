import { Link } from "@tanstack/react-router";
import models from "@/assets/game/jailoo.glb?url";
import { JailooRun } from "@/components/game/JailooRun";
import { useGameAccount } from "@/components/game/account";
import { routeTo, useLang, useT } from "@/i18n";
import { track } from "@/lib/analytics";
import { finishRun } from "@/lib/game";

/** «Галоп по джайлоо» with the account (docs/game.md). */
export function GameScreen() {
  const lang = useLang();
  const t = useT().game;
  const game = useGameAccount("jailoo", finishRun);
  return (
    <JailooRun
      t={t}
      models={models}
      {...game}
      tours={(place, className) => (
        <Link
          to={routeTo(lang, "/tours")}
          search={{ q: t.toursTo[place] }}
          className={className}
          onClick={() => track("game_tours_click", { lang, game: "jailoo", place })}
        >
          {t.tours.replace("{place}", t.toursTo[place])}
        </Link>
      )}
    />
  );
}

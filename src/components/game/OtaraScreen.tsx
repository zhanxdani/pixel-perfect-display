import { Link } from "@tanstack/react-router";
import jailoo from "@/assets/game/jailoo.glb?url";
import otara from "@/assets/game/otara.glb?url";
import { OtaraRun } from "@/components/game/OtaraRun";
import { useGameAccount } from "@/components/game/account";
import { pluralWord, routeTo, UNITS, useLang, useT } from "@/i18n";
import { track } from "@/lib/analytics";
import { finishOtara } from "@/lib/game";

const MODELS: [string, string] = [jailoo, otara];

/** «Отара» with the account (docs/game.md). */
export function OtaraScreen() {
  const lang = useLang();
  const { game: shared, otara: t } = useT();
  const game = useGameAccount("otara", finishOtara);
  return (
    <OtaraRun
      t={t}
      shared={shared}
      models={MODELS}
      sheepWord={(n) => pluralWord(lang, n, UNITS.sheep)}
      {...game}
      tours={(className) => (
        <Link
          to={routeTo(lang, "/tours")}
          search={{ q: shared.toursTo.jailoo }}
          className={className}
          onClick={() => track("game_tours_click", { lang, game: "otara", place: "jailoo" })}
        >
          {shared.tours.replace("{place}", shared.toursTo.jailoo)}
        </Link>
      )}
    />
  );
}

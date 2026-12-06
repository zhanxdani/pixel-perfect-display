import { createFileRoute, notFound } from "@tanstack/react-router";
import { BattleMapShowcase } from "@/components/battle/BattleMapShowcase";
import { noindex } from "@/lib/seo";

// The battle map's showcase, the dev server only (docs/battle-map.md, «Витрина»):
// outside it the route is a 404 and the showcase is left out of the build.
export const Route = createFileRoute("/en/dev/battle-map")({
  beforeLoad: () => {
    if (!import.meta.env.DEV) throw notFound();
  },
  head: () => ({ meta: [{ title: "KyrgyzstanMap" }, noindex()] }),
  component: import.meta.env.DEV ? BattleMapShowcase : () => null,
});

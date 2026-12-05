import { createFileRoute, notFound } from "@tanstack/react-router";
import { BattleMapShowcase } from "@/components/battle/BattleMapShowcase";

// The battle map's showcase, the dev server only (docs/battle-map.md, «Витрина»).
export const Route = createFileRoute("/ky/dev/battle-map")({
  beforeLoad: () => {
    if (!import.meta.env.DEV) throw notFound();
  },
  head: () => ({ meta: [{ title: "KyrgyzstanMap" }, { name: "robots", content: "noindex" }] }),
  component: BattleMapShowcase,
});

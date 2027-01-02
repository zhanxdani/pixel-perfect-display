import { createFileRoute } from "@tanstack/react-router";
import { BattlePage } from "@/components/battle/BattlePage";
import { loadBattle, validateBattleSearch } from "@/lib/battle";
import { battleHead } from "@/lib/pageSeo";

// «Батл областей» (docs/battle.md).
export const Route = createFileRoute("/en/battle")({
  validateSearch: validateBattleSearch,
  loaderDeps: ({ search }) => search,
  loader: ({ deps, context }) => loadBattle(deps, context.queryClient),
  head: ({ loaderData }) => battleHead("en", loaderData),
  component: Battle,
});

function Battle() {
  return <BattlePage lang="en" search={Route.useSearch()} initial={Route.useLoaderData().battle} />;
}

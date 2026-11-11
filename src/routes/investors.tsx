import { createFileRoute } from "@tanstack/react-router";
import { InvestorsPage } from "@/components/pages/InvestorsPage";
import { loadAboutPage } from "@/lib/about";
import { staticHead } from "@/lib/pageSeo";

// «Инвесторам» (docs/investors.md): the same data as «О нас», rendered on the server.
export const Route = createFileRoute("/investors")({
  loader: ({ context }) => loadAboutPage("ru", context.queryClient),
  head: () => staticHead("ru", "investors", "/investors"),
  component: Investors,
});

function Investors() {
  return <InvestorsPage lang="ru" initial={Route.useLoaderData()} />;
}

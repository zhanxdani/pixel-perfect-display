import { createFileRoute } from "@tanstack/react-router";
import { InvestorsPage } from "@/components/pages/InvestorsPage";
import { loadAboutPage } from "@/lib/about";
import { staticHead } from "@/lib/pageSeo";

// «Инвесторам» (docs/investors.md): the same data as «О нас», rendered on the server.
export const Route = createFileRoute("/en/investors")({
  loader: ({ context }) => loadAboutPage("en", context.queryClient),
  head: () => staticHead("en", "investors", "/investors"),
  component: Investors,
});

function Investors() {
  return <InvestorsPage lang="en" initial={Route.useLoaderData()} />;
}

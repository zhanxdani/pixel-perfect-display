import { createFileRoute } from "@tanstack/react-router";
import { InvestorsPage } from "@/components/pages/InvestorsPage";
import { loadAboutPage } from "@/lib/about";
import { staticHead } from "@/lib/pageSeo";

// «Инвесторам» (docs/investors.md): the same data as «О нас», rendered on the server.
export const Route = createFileRoute("/ky/investors")({
  loader: ({ context }) => loadAboutPage("ky", context.queryClient),
  head: () => staticHead("ky", "investors", "/investors"),
  component: Investors,
});

function Investors() {
  return <InvestorsPage lang="ky" initial={Route.useLoaderData()} />;
}

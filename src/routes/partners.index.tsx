import { createFileRoute } from "@tanstack/react-router";
import { PartnersPage } from "@/components/partners/PartnersPage";
import { fetchPartners } from "@/lib/partners";
import { itemList } from "@/lib/jsonld";
import { staticHead } from "@/lib/pageSeo";

// The partners page (docs/partners.md), rendered with its cards on the server.
export const Route = createFileRoute("/partners/")({
  loader: async () => ({ partners: await fetchPartners().catch(() => null) }),
  head: ({ loaderData }) =>
    staticHead("ru", "partners", "/partners", {
      nodes: [
        itemList(
          "ru",
          (loaderData?.partners ?? []).map((p) => ({ name: p.name, path: `/partners/${p.slug}` })),
        ),
      ],
    }),
  component: Partners,
});

function Partners() {
  return <PartnersPage initial={Route.useLoaderData().partners} />;
}

import { createFileRoute } from "@tanstack/react-router";
import { PartnersPage } from "@/components/partners/PartnersPage";
import { fetchPartners } from "@/lib/partners";
import { itemList } from "@/lib/jsonld";
import { staticHead } from "@/lib/pageSeo";

// The English partners page (docs/partners.md), rendered with its cards on the server.
export const Route = createFileRoute("/en/partners/")({
  loader: async () => ({ partners: await fetchPartners().catch(() => null) }),
  head: ({ loaderData }) =>
    staticHead("en", "partners", "/partners", {
      nodes: [
        itemList(
          "en",
          (loaderData?.partners ?? []).map((p) => ({ name: p.name, path: `/partners/${p.slug}` })),
        ),
      ],
    }),
  component: Partners,
});

function Partners() {
  return <PartnersPage initial={Route.useLoaderData().partners} />;
}

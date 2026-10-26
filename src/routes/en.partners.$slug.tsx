import { createFileRoute, notFound } from "@tanstack/react-router";
import { NotFoundPage } from "@/components/NotFoundPage";
import { PartnerPage } from "@/components/partners/PartnerPage";
import { fetchPageFactsOrNull } from "@/lib/pageLangs";
import { partnerHead } from "@/lib/pageSeo";
import { fetchPartner, usePartner } from "@/lib/partners";

// A partner's English page (docs/partners.md): read on the server for search
// engines and link previews. A hidden or unknown partner: 404 (an admin still sees it).
export const Route = createFileRoute("/en/partners/$slug")({
  loader: async ({ params }) => {
    const [partner, facts] = await Promise.all([
      fetchPartner(params.slug).catch(() => undefined),
      fetchPageFactsOrNull("partner", params.slug),
    ]);
    if (partner === null) throw notFound();
    return { partner, facts };
  },
  head: ({ loaderData, params }) => partnerHead("en", params.slug, loaderData),
  component: Partner,
  notFoundComponent: PartnerNotFound,
});

function Partner() {
  const { slug } = Route.useParams();
  return <PartnerPage slug={slug} initial={Route.useLoaderData().partner} />;
}

function PartnerNotFound() {
  const { slug } = Route.useParams();
  const partner = usePartner(slug).data;
  return partner ? <PartnerPage slug={slug} initial={partner} /> : <NotFoundPage kind="partner" />;
}

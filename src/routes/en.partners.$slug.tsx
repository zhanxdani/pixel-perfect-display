import { createFileRoute } from "@tanstack/react-router";
import { PartnerPageView } from "@/components/partners/PartnerViews";
import en from "@/i18n/en";
import { fetchPartner, partnerDescription, usePartner } from "@/lib/partners";
import { alternates, seo } from "@/lib/seo";

// A partner's page: the description in the page's language, links (docs/partners.md).
export const Route = createFileRoute("/en/partners/$slug")({
  loader: async ({ params }) => {
    try {
      return { partner: await fetchPartner(params.slug) };
    } catch {
      return { partner: undefined };
    }
  },
  head: ({ loaderData, params }) => {
    const p = loaderData?.partner;
    return {
      meta: seo({
        title: p
          ? `${p.name} — ${en.partners.title} Tourricon`
          : `${en.partners.title} — Tourricon`,
        description: (p && partnerDescription(p, "en")?.slice(0, 200)) || en.partners.pageLead,
        path: `/en/partners/${params.slug}`,
        image: p?.logo_url ?? null,
        lang: "en",
      }),
      links: alternates(`/partners/${params.slug}`, "en"),
    };
  },
  component: PartnerPage,
});

function PartnerPage() {
  const { slug } = Route.useParams();
  return <PartnerPageView partner={usePartner(slug, Route.useLoaderData().partner)} />;
}

import { createFileRoute } from "@tanstack/react-router";
import { PartnerPageView } from "@/components/partners/PartnerViews";
import ky from "@/i18n/ky";
import { fetchPartner, partnerDescription, usePartner } from "@/lib/partners";
import { alternates, seo } from "@/lib/seo";

// A partner's page: the description in the page's language, links (docs/partners.md).
export const Route = createFileRoute("/ky/partners/$slug")({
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
          ? `${p.name} — ${ky.partners.title} Tourricon`
          : `${ky.partners.title} — Tourricon`,
        description: (p && partnerDescription(p, "ky")?.slice(0, 200)) || ky.partners.pageLead,
        path: `/ky/partners/${params.slug}`,
        image: p?.logo_url ?? null,
        lang: "ky",
      }),
      links: alternates(`/partners/${params.slug}`, "ky"),
    };
  },
  component: PartnerPage,
});

function PartnerPage() {
  const { slug } = Route.useParams();
  return <PartnerPageView partner={usePartner(slug, Route.useLoaderData().partner)} />;
}

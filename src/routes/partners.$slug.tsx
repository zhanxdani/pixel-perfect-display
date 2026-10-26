import { createFileRoute } from "@tanstack/react-router";
import { PartnerPageView } from "@/components/partners/PartnerViews";
import ru from "@/i18n/ru";
import { fetchPartner, partnerDescription, usePartner } from "@/lib/partners";
import { alternates, seo } from "@/lib/seo";

// A partner's page: the description in the page's language, links (docs/partners.md).
export const Route = createFileRoute("/partners/$slug")({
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
          ? `${p.name} — ${ru.partners.title} Tourricon`
          : `${ru.partners.title} — Tourricon`,
        description: (p && partnerDescription(p, "ru")?.slice(0, 200)) || ru.partners.pageLead,
        path: `/partners/${params.slug}`,
        image: p?.logo_url ?? null,
      }),
      links: alternates(`/partners/${params.slug}`, "ru"),
    };
  },
  component: PartnerPage,
});

function PartnerPage() {
  const { slug } = Route.useParams();
  return <PartnerPageView partner={usePartner(slug, Route.useLoaderData().partner)} />;
}

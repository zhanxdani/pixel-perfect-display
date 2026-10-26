import { createFileRoute } from "@tanstack/react-router";
import { PartnerPage } from "@/components/partners/PartnerPage";
import en from "@/i18n/en";
import { fetchPartner, partnerDescription } from "@/lib/partners";
import { alternates, seo } from "@/lib/seo";

// A partner's English page (docs/partners.md): read on the server for link previews.
export const Route = createFileRoute("/en/partners/$slug")({
  loader: async ({ params }) => ({
    partner: await fetchPartner(params.slug).catch(() => undefined),
  }),
  head: ({ loaderData, params }) => {
    const p = loaderData?.partner;
    return {
      meta: [
        ...seo({
          title: p ? `${p.name} — Tourricon` : `${en.partners.notFound} — Tourricon`,
          description:
            (p && partnerDescription(p, "en")?.slice(0, 200)) || en.partners.metaDescription,
          path: `/en/partners/${params.slug}`,
          image: p?.logo_url ?? null,
          lang: "en",
        }),
        ...(p === null ? [{ name: "robots", content: "noindex" }] : []),
      ],
      links: alternates(`/partners/${params.slug}`, "en"),
    };
  },
  component: Partner,
});

function Partner() {
  const { slug } = Route.useParams();
  return <PartnerPage slug={slug} initial={Route.useLoaderData().partner} />;
}

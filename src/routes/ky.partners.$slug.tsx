import { createFileRoute } from "@tanstack/react-router";
import { PartnerPage } from "@/components/partners/PartnerPage";
import ky from "@/i18n/ky";
import { fetchPartner, partnerDescription } from "@/lib/partners";
import { alternates, seo } from "@/lib/seo";

// A partner's Kyrgyz page (docs/partners.md): read on the server for link previews.
export const Route = createFileRoute("/ky/partners/$slug")({
  loader: async ({ params }) => ({
    partner: await fetchPartner(params.slug).catch(() => undefined),
  }),
  head: ({ loaderData, params }) => {
    const p = loaderData?.partner;
    return {
      meta: [
        ...seo({
          title: p ? `${p.name} — Tourricon` : `${ky.partners.notFound} — Tourricon`,
          description:
            (p && partnerDescription(p, "ky")?.slice(0, 200)) || ky.partners.metaDescription,
          path: `/ky/partners/${params.slug}`,
          image: p?.logo_url ?? null,
          lang: "ky",
        }),
        ...(p === null ? [{ name: "robots", content: "noindex" }] : []),
      ],
      links: alternates(`/partners/${params.slug}`, "ky"),
    };
  },
  component: Partner,
});

function Partner() {
  const { slug } = Route.useParams();
  return <PartnerPage slug={slug} initial={Route.useLoaderData().partner} />;
}

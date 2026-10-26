import { createFileRoute } from "@tanstack/react-router";
import { PartnerPage } from "@/components/partners/PartnerPage";
import ru from "@/i18n/ru";
import { fetchPartner, partnerDescription } from "@/lib/partners";
import { alternates, seo } from "@/lib/seo";

// A partner's page (docs/partners.md): read on the server for link previews.
export const Route = createFileRoute("/partners/$slug")({
  loader: async ({ params }) => ({
    partner: await fetchPartner(params.slug).catch(() => undefined),
  }),
  head: ({ loaderData, params }) => {
    const p = loaderData?.partner;
    return {
      meta: [
        ...seo({
          title: p ? `${p.name} — Tourricon` : `${ru.partners.notFound} — Tourricon`,
          description:
            (p && partnerDescription(p, "ru")?.slice(0, 200)) || ru.partners.metaDescription,
          path: `/partners/${params.slug}`,
          image: p?.logo_url ?? null,
        }),
        ...(p === null ? [{ name: "robots", content: "noindex" }] : []),
      ],
      links: alternates(`/partners/${params.slug}`, "ru"),
    };
  },
  component: Partner,
});

function Partner() {
  const { slug } = Route.useParams();
  return <PartnerPage slug={slug} initial={Route.useLoaderData().partner} />;
}

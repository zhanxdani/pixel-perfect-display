import { createFileRoute } from "@tanstack/react-router";
import { OrganizerPageView } from "@/components/organizer/OrganizerPageView";
import { fetchOrganizerPage, useOrganizerPage } from "@/lib/organizer";
import { alternates, seo } from "@/lib/seo";

// The English organizer page: the description in English when the organizer
// has written one, tours as English cards (docs/i18n.md).
export const Route = createFileRoute("/en/organizers/$slug")({
  loader: async ({ params }) => {
    try {
      return { page: await fetchOrganizerPage(params.slug, "en") };
    } catch {
      return { page: null };
    }
  },
  head: ({ loaderData, params }) => {
    const o = loaderData?.page?.organizer;
    return {
      meta: seo({
        title: o ? `${o.display_name} — tours on Tourricon` : "Tour operator — Tourricon",
        description:
          o?.description?.slice(0, 200) ||
          "A local guide or tour company and their tours in Kyrgyzstan.",
        path: `/en/organizers/${params.slug}`,
        image: o?.logo_url ?? null,
        lang: "en",
      }),
      links: alternates(`/organizers/${params.slug}`, "en"),
    };
  },
  component: EnglishOrganizerPage,
});

function EnglishOrganizerPage() {
  const { slug } = Route.useParams();
  return <OrganizerPageView page={useOrganizerPage(slug, "en", Route.useLoaderData().page)} />;
}

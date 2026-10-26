import { createFileRoute } from "@tanstack/react-router";
import { OrganizerPageView } from "@/components/organizer/OrganizerPageView";
import ky from "@/i18n/ky";
import { fetchOrganizerPage, useOrganizerPage } from "@/lib/organizer";
import { alternates, seo } from "@/lib/seo";

// The Kyrgyz organizer page: the description in Kyrgyz when the organizer
// has written one, tours as Kyrgyz cards (docs/i18n.md).
export const Route = createFileRoute("/ky/organizers/$slug")({
  loader: async ({ params }) => {
    try {
      return { page: await fetchOrganizerPage(params.slug, "ky") };
    } catch {
      return { page: null };
    }
  },
  head: ({ loaderData, params }) => {
    const o = loaderData?.page?.organizer;
    return {
      meta: seo({
        title: o ? `${o.display_name} — Tourricon'догу турлар` : "Уюштуруучу — Tourricon",
        description: o?.description?.slice(0, 200) || ky.pages.organizer.description,
        path: `/ky/organizers/${params.slug}`,
        image: o?.logo_url ?? null,
        lang: "ky",
      }),
      links: alternates(`/organizers/${params.slug}`, "ky"),
    };
  },
  component: KyrgyzOrganizerPage,
});

function KyrgyzOrganizerPage() {
  const { slug } = Route.useParams();
  return <OrganizerPageView page={useOrganizerPage(slug, "ky", Route.useLoaderData().page)} />;
}

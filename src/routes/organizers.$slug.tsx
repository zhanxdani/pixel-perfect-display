import { createFileRoute } from "@tanstack/react-router";
import { OrganizerPageView } from "@/components/organizer/OrganizerPageView";
import ru from "@/i18n/ru";
import { fetchOrganizerPage, useOrganizerPage } from "@/lib/organizer";
import { alternates, seo } from "@/lib/seo";

// The public organizer page (get_organizer_page, docs/i18n.md).
export const Route = createFileRoute("/organizers/$slug")({
  loader: async ({ params }) => {
    try {
      return { page: await fetchOrganizerPage(params.slug, "ru") };
    } catch {
      return { page: null };
    }
  },
  head: ({ loaderData, params }) => {
    const o = loaderData?.page?.organizer;
    return {
      meta: seo({
        title: o ? `${o.display_name} — туры на Tourricon` : "Организатор туров — Tourricon",
        description: o?.description?.slice(0, 200) || ru.pages.organizer.description,
        path: `/organizers/${params.slug}`,
        image: o?.logo_url ?? null,
      }),
      links: alternates(`/organizers/${params.slug}`, "ru"),
    };
  },
  component: OrganizerPage,
});

function OrganizerPage() {
  const { slug } = Route.useParams();
  return <OrganizerPageView page={useOrganizerPage(slug, "ru", Route.useLoaderData().page)} />;
}

import { createFileRoute, notFound } from "@tanstack/react-router";
import { NotFoundPage } from "@/components/NotFoundPage";
import { OrganizerPageView } from "@/components/organizer/OrganizerPageView";
import { fetchOrganizerPage, useOrganizerPage } from "@/lib/organizer";
import { fetchPageFactsOrNull } from "@/lib/pageLangs";
import { organizerHead } from "@/lib/pageSeo";

// The English organizer page (get_organizer_page, docs/i18n.md, docs/seo.md).
// No such organizer for a guest: 404; an admin still sees a blocked one in the browser.
export const Route = createFileRoute("/en/organizers/$slug")({
  loader: async ({ params }) => {
    const [page, facts] = await Promise.all([
      fetchOrganizerPage(params.slug, "en").catch(() => undefined),
      fetchPageFactsOrNull("organizer", params.slug),
    ]);
    if (page === null || (page && !page.organizer.is_public && typeof window === "undefined"))
      throw notFound();
    return { page: page ?? null, facts };
  },
  head: ({ loaderData, params }) => organizerHead("en", params.slug, loaderData),
  component: Organizer,
  notFoundComponent: OrganizerNotFound,
});

function Organizer() {
  const { slug } = Route.useParams();
  return <OrganizerPageView page={useOrganizerPage(slug, "en", Route.useLoaderData().page)} />;
}

function OrganizerNotFound() {
  const { slug } = Route.useParams();
  const page = useOrganizerPage(slug, "en");
  return page.data ? <OrganizerPageView page={page} /> : <NotFoundPage kind="organizer" />;
}

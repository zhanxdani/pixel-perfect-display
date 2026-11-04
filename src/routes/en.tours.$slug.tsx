import { createFileRoute, notFound } from "@tanstack/react-router";
import { NotFoundPage } from "@/components/NotFoundPage";
import { TourPageView } from "@/components/tours/TourPage";
import { fetchTourPage, useTourPage } from "@/lib/booking";
import { fetchPageFactsOrNull } from "@/lib/pageLangs";
import { fetchTourReviewsBySlug, tourPageReviews } from "@/lib/reviews";
import { tourHead } from "@/lib/pageSeo";

// The English tour page: get_tour_page in English (texts from the translation
// when there is one, otherwise the original — then noindex, docs/seo.md).
// No such public tour: 404; the organizer still sees their draft.
export const Route = createFileRoute("/en/tours/$slug")({
  loader: async ({ params }) => {
    // The tour, its languages and its reviews at once (docs/seo.md, «Ответ сервера»).
    const [tour, facts, reviewsBySlug] = await Promise.all([
      fetchTourPage(params.slug, "en").catch(() => undefined),
      fetchPageFactsOrNull("tour", params.slug),
      fetchTourReviewsBySlug(params.slug).catch(() => undefined),
    ]);
    if (tour === null || (tour && tour.status !== "published" && typeof window === "undefined"))
      throw notFound();
    // Reviews for the HTML and the structured data (rating, up to 5 reviews).
    const reviews = tour ? await tourPageReviews(reviewsBySlug, tour.id) : undefined;
    // tour undefined: the read failed — the page renders and reads again in the browser.
    return { tour: tour ?? null, facts, reviews };
  },
  head: ({ loaderData, params }) => tourHead("en", params.slug, loaderData),
  component: Tour,
  notFoundComponent: TourNotFound,
});

function Tour() {
  const { slug } = Route.useParams();
  // The loader's copy renders the page on the server, so the gallery photo is in the HTML.
  const data = Route.useLoaderData();
  return <TourPageView tour={useTourPage(slug, "en", data.tour)} reviews={data.reviews} />;
}

/** 404 from the server; in the browser the organizer's own draft still opens. */
function TourNotFound() {
  const { slug } = Route.useParams();
  const tour = useTourPage(slug, "en");
  return tour.data ? <TourPageView tour={tour} /> : <NotFoundPage kind="tour" />;
}

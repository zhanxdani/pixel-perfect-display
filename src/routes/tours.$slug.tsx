import { createFileRoute, notFound } from "@tanstack/react-router";
import { NotFoundPage } from "@/components/NotFoundPage";
import { TourPageView } from "@/components/tours/TourPage";
import { fetchPublicTour, usePublicTour } from "@/lib/booking";
import { fetchPageFactsOrNull } from "@/lib/pageLangs";
import { fetchTourReviewsBySlug, tourPageReviews } from "@/lib/reviews";
import { tourHead } from "@/lib/pageSeo";

// The tour page (docs/seo.md). Loaded on the server too, so search engines
// and link previews (WhatsApp, Telegram) get the tour. No such public tour:
// 404; the organizer still sees their draft — NotFound reads it again in
// the browser with their session.
export const Route = createFileRoute("/tours/$slug")({
  loader: async ({ params }) => {
    // The tour, its languages and its reviews at once (docs/seo.md, «Ответ сервера»).
    const [tour, facts, reviewsBySlug] = await Promise.all([
      fetchPublicTour({ slug: params.slug }).catch(() => undefined),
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
  head: ({ loaderData, params }) => tourHead("ru", params.slug, loaderData),
  component: Tour,
  notFoundComponent: TourNotFound,
});

function Tour() {
  const { slug } = Route.useParams();
  // The loader's copy renders the page on the server, so the gallery photo is in the HTML.
  const data = Route.useLoaderData();
  return <TourPageView tour={usePublicTour(slug, data.tour)} reviews={data.reviews} />;
}

/** 404 from the server; in the browser the organizer's own draft still opens. */
function TourNotFound() {
  const { slug } = Route.useParams();
  const tour = usePublicTour(slug);
  return tour.data ? <TourPageView tour={tour} /> : <NotFoundPage kind="tour" />;
}

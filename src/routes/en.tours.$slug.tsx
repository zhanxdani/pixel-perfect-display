import { createFileRoute } from "@tanstack/react-router";
import { TourPageView } from "@/components/tours/TourPage";
import en from "@/i18n/en";
import { formatDurationIn, formatNumberIn } from "@/i18n";
import { fetchTourPage, useTourPage, type PublicTour } from "@/lib/booking";
import { alternates, seo } from "@/lib/seo";

// The English tour page: get_tour_page in English (texts from the translation
// when there is one, otherwise the original), the same page as /tours/:slug.
export const Route = createFileRoute("/en/tours/$slug")({
  loader: async ({ params }) => {
    try {
      return { tour: await fetchTourPage(params.slug, "en") };
    } catch {
      return { tour: null };
    }
  },
  head: ({ loaderData, params }) => ({
    meta: tourMeta(loaderData?.tour ?? null, params.slug),
    links: alternates(`/tours/${params.slug}`, "en"),
  }),
  component: EnglishTour,
});

/** "18,500 som per person · 3 days · Son-Kul. Short description" */
function tourMeta(t: PublicTour | null, slug: string) {
  if (!t || t.status !== "published") {
    return seo({
      title: "Tour — Tourricon",
      description: "Tour itinerary, prices, reviews and booking request.",
      path: `/en/tours/${slug}`,
      lang: "en",
    });
  }
  const price = formatNumberIn("en", t.price_kgs);
  const facts = [
    `${price} som ${en.catalog.perPerson}`,
    t.duration_hours ? formatDurationIn("en", t.duration_hours) : null,
    t.locations.slice(0, 3).join(", ") || null,
  ].filter(Boolean);
  const description = [facts.join(" · "), t.short_description].filter(Boolean).join(". ");
  return seo({
    title: `${t.title} — ${price} som | Tourricon`,
    description,
    path: `/en/tours/${t.slug}`,
    image: t.cover_url,
    imageAlt: t.title,
    type: "article",
    lang: "en",
  });
}

function EnglishTour() {
  const { slug } = Route.useParams();
  return <TourPageView tour={useTourPage(slug, "en", Route.useLoaderData().tour)} />;
}

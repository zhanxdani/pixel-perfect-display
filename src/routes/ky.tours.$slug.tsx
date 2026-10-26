import { createFileRoute } from "@tanstack/react-router";
import { TourPageView } from "@/components/tours/TourPage";
import ky from "@/i18n/ky";
import { formatDurationIn, formatNumberIn } from "@/i18n";
import { fetchTourPage, useTourPage, type PublicTour } from "@/lib/booking";
import { alternates, seo } from "@/lib/seo";

// The Kyrgyz tour page: get_tour_page in Kyrgyz (texts from the translation
// when there is one, otherwise the original), the same page as /tours/:slug.
export const Route = createFileRoute("/ky/tours/$slug")({
  loader: async ({ params }) => {
    try {
      return { tour: await fetchTourPage(params.slug, "ky") };
    } catch {
      return { tour: null };
    }
  },
  head: ({ loaderData, params }) => ({
    meta: tourMeta(loaderData?.tour ?? null, params.slug),
    links: alternates(`/tours/${params.slug}`, "ky"),
  }),
  component: KyrgyzTour,
});

/** «18 500 сом бир кишиге · 3 күн · Соң-Көл. Кыска сүрөттөмө» */
function tourMeta(t: PublicTour | null, slug: string) {
  if (!t || t.status !== "published") {
    return seo({
      title: "Тур — Tourricon",
      description: ky.pages.tourDetail.description,
      path: `/ky/tours/${slug}`,
      lang: "ky",
    });
  }
  const price = formatNumberIn("ky", t.price_kgs);
  const facts = [
    `${price} сом ${ky.catalog.perPerson}`,
    t.duration_hours ? formatDurationIn("ky", t.duration_hours) : null,
    t.locations.slice(0, 3).join(", ") || null,
  ].filter(Boolean);
  const description = [facts.join(" · "), t.short_description].filter(Boolean).join(". ");
  return seo({
    title: `${t.title} — ${price} сом | Tourricon`,
    description,
    path: `/ky/tours/${t.slug}`,
    image: t.cover_url,
    imageAlt: t.title,
    type: "article",
    lang: "ky",
  });
}

function KyrgyzTour() {
  const { slug } = Route.useParams();
  return <TourPageView tour={useTourPage(slug, "ky", Route.useLoaderData().tour)} />;
}

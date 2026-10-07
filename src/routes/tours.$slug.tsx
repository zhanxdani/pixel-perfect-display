import { createFileRoute } from "@tanstack/react-router";
import { TourPageView } from "@/components/tours/TourPage";
import ru from "@/i18n/ru";
import { fetchPublicTour, usePublicTour, type PublicTour } from "@/lib/booking";
import { formatPrice } from "@/lib/organizer";
import { alternates, seo } from "@/lib/seo";
import { formatDuration } from "@/lib/tours";

export const Route = createFileRoute("/tours/$slug")({
  // Loaded on the server too, so link previews (WhatsApp, Telegram) get the
  // tour's photo, title and price. The page itself reads the query below,
  // which also covers organizers previewing their own drafts.
  loader: async ({ params }) => {
    try {
      return { tour: await fetchPublicTour({ slug: params.slug }) };
    } catch {
      return { tour: null };
    }
  },
  head: ({ loaderData, params }) => ({
    meta: tourMeta(loaderData?.tour ?? null, params.slug),
    links: alternates(`/tours/${params.slug}`, "ru"),
  }),
  component: TourDetail,
});

/** «18 500 сом за человека · 3 дня · Сон-Куль. Краткое описание» */
function tourMeta(t: PublicTour | null, slug: string) {
  if (!t || t.status !== "published") {
    return seo({
      title: "Тур — Tourricon",
      description: ru.pages.tourDetail.description,
      path: `/tours/${slug}`,
    });
  }
  const facts = [
    `${formatPrice(t.price_kgs)} сом ${ru.catalog.perPerson}`,
    t.duration_hours ? formatDuration(t.duration_hours) : null,
    t.locations.slice(0, 3).join(", ") || null,
  ].filter(Boolean);
  const description = [facts.join(" · "), t.short_description].filter(Boolean).join(". ");
  return seo({
    title: `${t.title} — ${formatPrice(t.price_kgs)} сом | Tourricon`,
    description,
    path: `/tours/${t.slug}`,
    image: t.cover_url,
    imageAlt: t.title,
    type: "article",
  });
}

function TourDetail() {
  const { slug } = Route.useParams();
  // The loader's copy (public tours only) renders the page on the server, so
  // the gallery photo is in the HTML; drafts still load in the browser.
  return <TourPageView tour={usePublicTour(slug, Route.useLoaderData().tour)} />;
}

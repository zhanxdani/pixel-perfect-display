import { createFileRoute } from "@tanstack/react-router";
import { dictionary } from "@/i18n";
import { MyReviewsPage } from "@/components/account/pages/MyReviewsPage";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/en/account/reviews")({
  head: () => ({
    meta: [{ title: `${dictionary("en").cabinet.account.reviews.title} — Tourricon` }, noindex()],
  }),
  component: MyReviewsPage,
});

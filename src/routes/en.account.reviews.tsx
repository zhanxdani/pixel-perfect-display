import { createFileRoute } from "@tanstack/react-router";
import { MyReviewsPage } from "@/components/account/pages/MyReviewsPage";
import en from "@/i18n/en";

export const Route = createFileRoute("/en/account/reviews")({
  head: () => ({
    meta: [
      { title: `${en.cabinet.account.reviews.title} — Tourricon` },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: MyReviewsPage,
});

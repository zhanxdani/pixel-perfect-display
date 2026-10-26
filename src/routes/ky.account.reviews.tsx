import { createFileRoute } from "@tanstack/react-router";
import { MyReviewsPage } from "@/components/account/pages/MyReviewsPage";
import ky from "@/i18n/ky";

export const Route = createFileRoute("/ky/account/reviews")({
  head: () => ({
    meta: [
      { title: `${ky.cabinet.account.reviews.title} — Tourricon` },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: MyReviewsPage,
});

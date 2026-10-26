import { createFileRoute } from "@tanstack/react-router";
import { MyReviewsPage } from "@/components/account/pages/MyReviewsPage";
import ru from "@/i18n/ru";

export const Route = createFileRoute("/account/reviews")({
  head: () => ({
    meta: [
      { title: `${ru.cabinet.account.reviews.title} — Tourricon` },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: MyReviewsPage,
});

import { createFileRoute, redirect } from "@tanstack/react-router";

// The English tour page comes in the next step (get_tour_page, docs/i18n.md).
// Until then English links open the Russian page of the tour.
export const Route = createFileRoute("/en/tours/$slug")({
  beforeLoad: ({ params }) => {
    throw redirect({ to: "/tours/$slug", params: { slug: params.slug }, statusCode: 302 });
  },
});

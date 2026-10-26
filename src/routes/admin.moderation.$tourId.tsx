import { createFileRoute } from "@tanstack/react-router";
import { AdminTourScreen } from "@/components/admin/AdminTourScreen";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/admin/moderation/$tourId")({
  head: () => ({ meta: [noindex()] }),
  component: ModerationTourPage,
});

function ModerationTourPage() {
  const { tourId } = Route.useParams();
  // A new tour ("next in queue") starts with a clean state.
  return <AdminTourScreen key={tourId} tourId={tourId} fromQueue />;
}

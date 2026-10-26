import { createFileRoute } from "@tanstack/react-router";
import { AdminTourScreen } from "@/components/admin/AdminTourScreen";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/admin/tours/$tourId")({
  head: () => ({ meta: [noindex()] }),
  component: AdminTourPage,
});

function AdminTourPage() {
  const { tourId } = Route.useParams();
  return <AdminTourScreen key={tourId} tourId={tourId} fromQueue={false} />;
}

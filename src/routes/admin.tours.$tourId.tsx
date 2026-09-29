import { createFileRoute } from "@tanstack/react-router";
import { AdminTourScreen } from "@/components/admin/AdminTourScreen";

export const Route = createFileRoute("/admin/tours/$tourId")({
  component: AdminTourPage,
});

function AdminTourPage() {
  const { tourId } = Route.useParams();
  return <AdminTourScreen key={tourId} tourId={tourId} fromQueue={false} />;
}

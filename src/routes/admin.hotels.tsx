import { createFileRoute } from "@tanstack/react-router";
import { HotelsAdminPage } from "@/components/admin/hotels/HotelsAdminPage";
import { validateHotelsAdminSearch } from "@/components/admin/hotels/search";
import ru from "@/i18n/ru";
import { noindex } from "@/lib/seo";

/** «Отели» for the team (docs/hotels-plan.md, О4). */
export const Route = createFileRoute("/admin/hotels")({
  head: () => ({ meta: [{ title: `${ru.admin.hotels.title} — Tourricon` }, noindex()] }),
  validateSearch: validateHotelsAdminSearch,
  component: HotelsAdmin,
});

function HotelsAdmin() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <HotelsAdminPage
      search={search}
      go={(next, replace = false) => void navigate({ search: next, replace })}
    />
  );
}

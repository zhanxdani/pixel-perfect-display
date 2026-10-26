import { createFileRoute, Outlet } from "@tanstack/react-router";
import { RequireRole } from "@/components/auth/RequireRole";
import ru from "@/i18n/ru";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/organizer")({
  head: () => ({
    meta: [{ title: `${ru.cabinet.organizer.title} — Tourricon` }, noindex()],
  }),
  component: () => (
    <RequireRole need="user">
      <Outlet />
    </RequireRole>
  ),
});

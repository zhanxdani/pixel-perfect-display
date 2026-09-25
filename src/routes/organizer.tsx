import { createFileRoute, Outlet } from "@tanstack/react-router";
import { RequireRole } from "@/components/auth/RequireRole";
import ru from "@/i18n/ru";

export const Route = createFileRoute("/organizer")({
  head: () => ({
    meta: [
      { title: `${ru.cabinet.organizer.title} — Tourricon` },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: () => (
    <RequireRole role="organizer">
      <Outlet />
    </RequireRole>
  ),
});

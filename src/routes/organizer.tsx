import { createFileRoute, Outlet } from "@tanstack/react-router";
import { RequireRole } from "@/components/auth/RequireRole";
import { staffHead } from "@/lib/seo";

export const Route = createFileRoute("/organizer")({
  head: staffHead((s) => `${s.organizer.title} — Tourricon`),
  component: () => (
    <RequireRole need="user">
      <Outlet />
    </RequireRole>
  ),
});

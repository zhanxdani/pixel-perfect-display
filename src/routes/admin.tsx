import { createFileRoute } from "@tanstack/react-router";
import { PlaceholderPage } from "@/components/PlaceholderPage";
import { RequireRole } from "@/components/auth/RequireRole";
import ru from "@/i18n/ru";

export const Route = createFileRoute("/admin")({
  head: () => ({
    meta: [
      { title: `${ru.cabinet.admin.title} — Tourricon` },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: () => (
    <RequireRole role="admin">
      <PlaceholderPage title={ru.cabinet.admin.title} description={ru.cabinet.admin.description} />
    </RequireRole>
  ),
});

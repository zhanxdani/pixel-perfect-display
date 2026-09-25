import { createFileRoute } from "@tanstack/react-router";
import { PlaceholderPage } from "@/components/PlaceholderPage";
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
      <PlaceholderPage
        title={ru.cabinet.organizer.title}
        description={ru.cabinet.organizer.description}
      />
    </RequireRole>
  ),
});

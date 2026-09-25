import { createFileRoute } from "@tanstack/react-router";
import { PlaceholderPage } from "@/components/PlaceholderPage";
import { RequireRole } from "@/components/auth/RequireRole";
import ru from "@/i18n/ru";

export const Route = createFileRoute("/account")({
  head: () => ({
    meta: [
      { title: `${ru.cabinet.account.title} — Tourricon` },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: () => (
    <RequireRole role="tourist">
      <PlaceholderPage
        title={ru.cabinet.account.title}
        description={ru.cabinet.account.description}
      />
    </RequireRole>
  ),
});

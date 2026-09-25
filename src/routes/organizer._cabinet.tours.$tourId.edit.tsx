import { createFileRoute } from "@tanstack/react-router";
import ru from "@/i18n/ru";

const t = ru.cabinet.organizer.tours;

export const Route = createFileRoute("/organizer/_cabinet/tours/$tourId/edit")({
  head: () => ({
    meta: [{ title: `${t.editTitle} — Tourricon` }, { name: "robots", content: "noindex" }],
  }),
  component: () => (
    <div>
      <h1 className="h2-display text-foreground">{t.editTitle}</h1>
      <p className="mt-6 inline-flex rounded-[12px] border border-border bg-card px-4 py-3 text-[15px] font-medium text-muted-foreground">
        {ru.common.inDevelopment}
      </p>
    </div>
  ),
});

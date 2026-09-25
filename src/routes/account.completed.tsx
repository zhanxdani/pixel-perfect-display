import { createFileRoute } from "@tanstack/react-router";
import { CalendarCheck } from "lucide-react";
import { EmptyState, SectionTitle } from "@/components/account/EmptyState";
import ru from "@/i18n/ru";

const t = ru.cabinet.account.completed;

export const Route = createFileRoute("/account/completed")({
  head: () => ({
    meta: [{ title: `${t.title} — Tourricon` }, { name: "robots", content: "noindex" }],
  }),
  component: () => (
    <div>
      <SectionTitle>{t.title}</SectionTitle>
      <div className="mt-8">
        <EmptyState icon={CalendarCheck} title={t.emptyTitle} text={t.emptyText} />
      </div>
    </div>
  ),
});

import { createFileRoute } from "@tanstack/react-router";
import { MessageSquareText } from "lucide-react";
import { EmptyState, SectionTitle } from "@/components/account/EmptyState";
import ru from "@/i18n/ru";

const t = ru.cabinet.account.reviews;

export const Route = createFileRoute("/account/reviews")({
  head: () => ({
    meta: [{ title: `${t.title} — Tourricon` }, { name: "robots", content: "noindex" }],
  }),
  component: () => (
    <div>
      <SectionTitle>{t.title}</SectionTitle>
      <div className="mt-8">
        <EmptyState icon={MessageSquareText} title={t.emptyTitle} text={t.emptyText} />
      </div>
    </div>
  ),
});

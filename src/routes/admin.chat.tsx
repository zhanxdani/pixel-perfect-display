import { createFileRoute } from "@tanstack/react-router";
import { AdminPageHeader, Tabs } from "@/components/admin/AdminUi";
import { ChatFilterTerms } from "@/components/admin/ChatFilterTerms";
import { ChatReports } from "@/components/admin/ChatReports";
import { ChatSignals } from "@/components/admin/ChatSignals";
import { useStaffChatReports, useStaffChatSignals } from "@/lib/chatReports";
import { noindex } from "@/lib/seo";

/*
 * «Переписка» (docs/chat-safety.md): for administrators and moderators.
 * «Жалобы» — chats their participants reported, with the attached messages;
 * «Сигналы» — what the automatic filter noticed, without any text;
 * «Список слов» — what the filter looks for.
 */

type Tab = "reports" | "signals" | "terms";
type Search = { tab?: Tab };

export const Route = createFileRoute("/admin/chat")({
  head: () => ({ meta: [noindex()] }),
  validateSearch: (s: Record<string, unknown>): Search =>
    s["tab"] === "signals" || s["tab"] === "terms" || s["tab"] === "reports"
      ? { tab: s["tab"] }
      : {},
  component: ChatSafetyPage,
});

function ChatSafetyPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const tab: Tab = search.tab ?? "reports";
  const reports = useStaffChatReports("new").data?.length;
  const signals = useStaffChatSignals("new").data?.length;
  return (
    <div>
      <AdminPageHeader title="Переписка" />
      <Tabs
        value={tab}
        onChange={(next) => void navigate({ search: { tab: next }, replace: true })}
        items={[
          { value: "reports", label: "Жалобы", count: reports },
          { value: "signals", label: "Сигналы", count: signals },
          { value: "terms", label: "Список слов" },
        ]}
      />
      {tab === "reports" ? (
        <ChatReports />
      ) : tab === "signals" ? (
        <ChatSignals />
      ) : (
        <ChatFilterTerms />
      )}
    </div>
  );
}

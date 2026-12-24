import { createFileRoute } from "@tanstack/react-router";
import { AdminPageHeader } from "@/components/admin/AdminUi";
import { SegmentedTabs } from "@/components/SegmentedTabs";
import { ChatFilterTerms } from "@/components/admin/ChatFilterTerms";
import { ChatReports } from "@/components/admin/ChatReports";
import { ChatSignals } from "@/components/admin/ChatSignals";
import { TeamChats } from "@/components/admin/TeamChats";
import { useStaffChatReports, useStaffChatSignals } from "@/lib/chatReports";
import { useStaffTeamUnread } from "@/lib/teamChat";
import { noindex } from "@/lib/seo";

/*
 * «Переписка» (docs/chat-safety.md): for administrators and moderators.
 * «Чаты» — people's chats with the Tourricon team (docs/team-chat.md),
 * ?with=<id> opens one;
 * «Жалобы» — chats their participants reported, with the attached messages;
 * «Сигналы» — what the automatic filter noticed, without any text;
 * «Список слов» — what the filter looks for.
 */

type Tab = "chats" | "reports" | "signals" | "terms";
type Search = { tab?: Tab; with?: string };

const TABS: readonly Tab[] = ["chats", "reports", "signals", "terms"];

export const Route = createFileRoute("/admin/chat")({
  head: () => ({ meta: [noindex()] }),
  validateSearch: (s: Record<string, unknown>): Search => ({
    ...(TABS.includes(s["tab"] as Tab) ? { tab: s["tab"] as Tab } : {}),
    ...(typeof s["with"] === "string" && /^[0-9a-f-]{36}$/i.test(s["with"])
      ? { with: s["with"] }
      : {}),
  }),
  component: ChatSafetyPage,
});

function ChatSafetyPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const tab: Tab = search.tab ?? "chats";
  const waiting = useStaffTeamUnread().data;
  const reports = useStaffChatReports("new").data?.length;
  const signals = useStaffChatSignals("new").data?.length;
  return (
    <div>
      <AdminPageHeader title="Переписка" />
      <SegmentedTabs
        value={tab}
        onChange={(next) => void navigate({ search: { tab: next }, replace: true })}
        items={[
          { value: "chats", label: "Чаты", count: waiting },
          { value: "reports", label: "Жалобы", count: reports },
          { value: "signals", label: "Сигналы", count: signals },
          { value: "terms", label: "Список слов" },
        ]}
      />
      {tab === "chats" ? (
        <TeamChats
          open={search.with ?? null}
          onOpen={(user) =>
            void navigate({ search: user ? { tab, with: user } : { tab }, replace: !!search.with })
          }
        />
      ) : tab === "reports" ? (
        <ChatReports />
      ) : tab === "signals" ? (
        <ChatSignals />
      ) : (
        <ChatFilterTerms />
      )}
    </div>
  );
}

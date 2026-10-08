import { createFileRoute } from "@tanstack/react-router";
import {
  CONTEST_TABS,
  ContestAdminScreen,
  type ContestTab,
} from "@/components/admin/contests/ContestAdminScreen";

type Search = { tab?: ContestTab };

export const Route = createFileRoute("/admin/contests/$contestId/")({
  validateSearch: (s: Record<string, unknown>): Search =>
    CONTEST_TABS.includes(s["tab"] as ContestTab) && s["tab"] !== "moderation"
      ? { tab: s["tab"] as ContestTab }
      : {},
  component: ContestPage,
});

function ContestPage() {
  const { contestId } = Route.useParams();
  const { tab } = Route.useSearch();
  return <ContestAdminScreen id={contestId} tab={tab ?? "moderation"} />;
}

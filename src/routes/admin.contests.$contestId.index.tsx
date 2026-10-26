import { createFileRoute } from "@tanstack/react-router";
import { ContestAdminScreen } from "@/components/admin/contests/ContestAdminScreen";
import { CONTEST_ADMIN_TABS, type ContestAdminTab } from "@/lib/contestSearch";
import { noindex } from "@/lib/seo";

type Search = { tab?: ContestAdminTab };

export const Route = createFileRoute("/admin/contests/$contestId/")({
  head: () => ({ meta: [noindex()] }),
  validateSearch: (s: Record<string, unknown>): Search =>
    CONTEST_ADMIN_TABS.includes(s["tab"] as ContestAdminTab) && s["tab"] !== "moderation"
      ? { tab: s["tab"] as ContestAdminTab }
      : {},
  component: ContestPage,
});

function ContestPage() {
  const { contestId } = Route.useParams();
  const { tab } = Route.useSearch();
  return <ContestAdminScreen id={contestId} tab={tab ?? "moderation"} />;
}

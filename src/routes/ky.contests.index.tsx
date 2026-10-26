import { createFileRoute } from "@tanstack/react-router";
import { ContestsListPage } from "@/components/contests/ContestsListPage";
import { parseContestTab } from "@/lib/contestSearch";
import { staticHead } from "@/lib/pageSeo";

export const Route = createFileRoute("/ky/contests/")({
  validateSearch: parseContestTab,
  head: () => staticHead("ky", "contests", "/contests"),
  component: Contests,
});

function Contests() {
  const { tab } = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <ContestsListPage
      tab={tab ?? "active"}
      onTab={(next) =>
        void navigate({ search: next === "active" ? {} : { tab: next }, replace: true })
      }
    />
  );
}

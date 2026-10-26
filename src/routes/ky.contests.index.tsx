import { createFileRoute } from "@tanstack/react-router";
import { ContestsListPage } from "@/components/contests/ContestsListPage";
import { parseContestTab } from "@/lib/contestSearch";
import ky from "@/i18n/ky";
import { alternates, seo } from "@/lib/seo";

export const Route = createFileRoute("/ky/contests/")({
  validateSearch: parseContestTab,
  head: () => ({
    meta: seo({
      title: `${ky.contests.title}`,
      description: ky.contests.metaDescription,
      path: "/ky/contests",
      lang: "ky",
    }),
    links: alternates("/contests", "ky"),
  }),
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

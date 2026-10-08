import { createFileRoute } from "@tanstack/react-router";
import { ContestsListPage } from "@/components/contests/ContestsListPage";
import { parseContestTab } from "@/lib/contestSearch";
import en from "@/i18n/en";
import { alternates, seo } from "@/lib/seo";

export const Route = createFileRoute("/en/contests/")({
  validateSearch: parseContestTab,
  head: () => ({
    meta: seo({
      title: `${en.contests.title}`,
      description: en.contests.metaDescription,
      path: "/en/contests",
      lang: "en",
    }),
    links: alternates("/contests", "en"),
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

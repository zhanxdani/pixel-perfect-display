import { createFileRoute } from "@tanstack/react-router";
import { ContestsListPage } from "@/components/contests/ContestsListPage";
import { parseContestTab } from "@/lib/contestSearch";
import ru from "@/i18n/ru";
import { alternates, seo } from "@/lib/seo";

export const Route = createFileRoute("/contests/")({
  validateSearch: parseContestTab,
  head: () => ({
    meta: seo({
      title: `${ru.contests.title}`,
      description: ru.contests.metaDescription,
      path: "/contests",
    }),
    links: alternates("/contests", "ru"),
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

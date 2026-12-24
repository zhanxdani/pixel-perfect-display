import { createFileRoute, notFound } from "@tanstack/react-router";
import { AchievementPageView } from "@/components/xp/AchievementPageView";
import { parseInviteSearch } from "@/lib/invite";
import { achievementHead } from "@/lib/socialSeo";
import { loadAchievementPage } from "@/lib/xpSocial";

// An achievement of a traveller (docs/xp.md, «Страница достижения»): read on
// the server as a guest. Only an unlocked achievement in a section open to
// everyone; anything else is the same 404, without saying why (Review Focus 3).
// A signed-in visitor's page asks again with their session (staff while the
// battle is open to staff only; a block turns it into the 404).
export const Route = createFileRoute("/ky/u/$username_/a/$code")({
  // ?ref=1 — the owner's invitation link (src/lib/invite.ts).
  validateSearch: parseInviteSearch,
  loader: async ({ params }) => {
    const page = await loadAchievementPage(params.username, params.code, "ky");
    if (page === null) throw notFound();
    return { page };
  },
  head: ({ loaderData }) => achievementHead("ky", loaderData?.page),
  component: Achievement,
  notFoundComponent: AchievementNotFound,
});

function Achievement() {
  const { username, code } = Route.useParams();
  return (
    <AchievementPageView
      username={username}
      code={code}
      initial={Route.useLoaderData().page}
      invite={Route.useSearch().ref === 1}
    />
  );
}

function AchievementNotFound() {
  const { username, code } = Route.useParams();
  return <AchievementPageView username={username} code={code} initial={null} />;
}

import { createFileRoute } from "@tanstack/react-router";
import { TravellerProfilePage } from "@/components/social/TravellerProfilePage";
import { parseInviteSearch } from "@/lib/invite";
import { fetchTravellerProfile } from "@/lib/social";
import { profileHead } from "@/lib/socialSeo";

// A traveller profile (docs/social.md): read on the server as a guest sees
// it; the page reads it again for a signed-in visitor. ?add=1 — the invite
// link: a confirm, never a request sent by itself. ?ref=1 — the invitation
// link (docs/xp.md): the same confirm, and the nick is remembered for the
// sign-up (src/lib/invite.ts).
export const Route = createFileRoute("/ky/u/$username")({
  validateSearch: (search: Record<string, unknown>): { add?: 1; ref?: 1 } => ({
    ...(search["add"] === 1 || search["add"] === "1" ? { add: 1 as const } : {}),
    ...parseInviteSearch(search),
  }),
  loader: async ({ params }) => ({
    profile: await fetchTravellerProfile(params.username, "ky").catch(() => null),
  }),
  head: ({ loaderData, params }) => profileHead("ky", params.username, loaderData?.profile),
  component: Profile,
});

function Profile() {
  const { username } = Route.useParams();
  const { add, ref } = Route.useSearch();
  return (
    <TravellerProfilePage
      username={username}
      initial={Route.useLoaderData().profile}
      askAdd={add === 1 || ref === 1}
      invite={ref === 1}
    />
  );
}

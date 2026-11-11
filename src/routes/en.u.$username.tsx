import { createFileRoute } from "@tanstack/react-router";
import { TravellerProfilePage } from "@/components/social/TravellerProfilePage";
import { fetchTravellerProfile } from "@/lib/social";
import { profileHead } from "@/lib/socialSeo";

// A traveller profile (docs/social.md): read on the server as a guest sees
// it; the page reads it again for a signed-in visitor. ?add=1 — the invite
// link: a confirm, never a request sent by itself.
export const Route = createFileRoute("/en/u/$username")({
  validateSearch: (search: Record<string, unknown>): { add?: 1 } =>
    search["add"] === 1 || search["add"] === "1" ? { add: 1 } : {},
  loader: async ({ params }) => ({
    profile: await fetchTravellerProfile(params.username, "en").catch(() => null),
  }),
  head: ({ loaderData, params }) => profileHead("en", params.username, loaderData?.profile),
  component: Profile,
});

function Profile() {
  const { username } = Route.useParams();
  const { add } = Route.useSearch();
  return (
    <TravellerProfilePage
      username={username}
      initial={Route.useLoaderData().profile}
      askAdd={add === 1}
    />
  );
}

import { createFileRoute } from "@tanstack/react-router";
import { GroupTripPage } from "@/components/social/GroupTripPage";
import { fetchGroupTrip } from "@/lib/social";
import { tripHead } from "@/lib/socialSeo";

// A group trip by its link (docs/social.md): the server reads what a guest
// sees (the tour and the host's first name); members read the rest. noindex.
export const Route = createFileRoute("/en/trips/$code")({
  loader: async ({ params }) => ({
    trip: await fetchGroupTrip(params.code, "en").catch(() => null),
  }),
  head: ({ loaderData }) => tripHead("en", loaderData?.trip),
  component: Trip,
});

function Trip() {
  const { code } = Route.useParams();
  return <GroupTripPage code={code} initial={Route.useLoaderData().trip} />;
}

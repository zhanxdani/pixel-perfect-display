import { createFileRoute } from "@tanstack/react-router";
import { GuidesPage } from "@/components/guides/GuidesPage";
import { guidesHead, loadGuidesPage } from "@/lib/hikeGuidesPage";

// «В походе» (docs/hike-guides.md): the hike guide articles, behind the flag «hike_guides».
export const Route = createFileRoute("/en/guides")({
  loader: ({ context }) => loadGuidesPage("en", context.queryClient),
  head: ({ loaderData }) => guidesHead("en", loaderData),
  component: Guides,
});

function Guides() {
  return <GuidesPage lang="en" initial={Route.useLoaderData().guides} />;
}

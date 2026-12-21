import { createFileRoute } from "@tanstack/react-router";
import { GuidesPage } from "@/components/guides/GuidesPage";
import { guidesHead, loadGuidesPage } from "@/lib/hikeGuidesPage";

// «В походе» (docs/hike-guides.md): the hike guide articles, behind the flag «hike_guides».
export const Route = createFileRoute("/guides")({
  loader: ({ context }) => loadGuidesPage("ru", context.queryClient),
  head: ({ loaderData }) => guidesHead("ru", loaderData),
  component: Guides,
});

function Guides() {
  return <GuidesPage lang="ru" initial={Route.useLoaderData().guides} />;
}

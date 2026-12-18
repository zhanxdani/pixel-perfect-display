import { createFileRoute } from "@tanstack/react-router";
import { GuidesPage } from "@/components/guides/GuidesPage";
import { guidesHead, loadGuidesPage } from "@/lib/hikeGuidesPage";

// «В походе» (docs/hike-guides.md): the hike guide articles, behind the flag «hike_guides».
export const Route = createFileRoute("/ky/guides")({
  loader: ({ context }) => loadGuidesPage("ky", context.queryClient),
  head: ({ loaderData }) => guidesHead("ky", loaderData),
  component: Guides,
});

function Guides() {
  return <GuidesPage lang="ky" initial={Route.useLoaderData().guides} />;
}

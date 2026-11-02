import { createFileRoute } from "@tanstack/react-router";
import { TutorialsPage } from "@/components/tutorials/TutorialsPage";
import { tutorialNodes } from "@/lib/jsonld";
import { staticHead } from "@/lib/pageSeo";
import { loadTutorials } from "@/lib/tutorials";

// «Как пользоваться Tourricon» (docs/tutorials.md), rendered with its cards on the server.
export const Route = createFileRoute("/en/tutorials")({
  loader: ({ context }) => loadTutorials(context.queryClient),
  head: ({ loaderData }) =>
    staticHead("en", "tutorials", "/tutorials", { nodes: tutorialNodes("en", loaderData) }),
  component: Tutorials,
});

function Tutorials() {
  return <TutorialsPage lang="en" initial={Route.useLoaderData()} />;
}

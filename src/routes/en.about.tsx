import { createFileRoute } from "@tanstack/react-router";
import { AboutPage } from "@/components/pages/AboutPage";
import { loadAboutPage } from "@/lib/about";
import { aboutNodes } from "@/lib/jsonld";
import { staticHead } from "@/lib/pageSeo";

export const Route = createFileRoute("/en/about")({
  loader: ({ context }) => loadAboutPage("en", context.queryClient),
  head: ({ loaderData }) =>
    staticHead("en", "about", "/about", { nodes: aboutNodes("en", loaderData) }),
  component: About,
});

function About() {
  return <AboutPage lang="en" initial={Route.useLoaderData()} />;
}

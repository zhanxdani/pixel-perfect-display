import { createFileRoute } from "@tanstack/react-router";
import { AboutPage } from "@/components/pages/AboutPage";
import { staticHead } from "@/lib/pageSeo";

export const Route = createFileRoute("/en/about")({
  head: () => staticHead("en", "about", "/about"),
  component: AboutPage,
});

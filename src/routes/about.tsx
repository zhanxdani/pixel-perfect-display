import { createFileRoute } from "@tanstack/react-router";
import { AboutPage } from "@/components/pages/AboutPage";
import { staticHead } from "@/lib/pageSeo";

export const Route = createFileRoute("/about")({
  head: () => staticHead("ru", "about", "/about"),
  component: AboutPage,
});

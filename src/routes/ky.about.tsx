import { createFileRoute } from "@tanstack/react-router";
import { AboutPage } from "@/components/pages/AboutPage";
import { staticHead } from "@/lib/pageSeo";

export const Route = createFileRoute("/ky/about")({
  head: () => staticHead("ky", "about", "/about"),
  component: AboutPage,
});

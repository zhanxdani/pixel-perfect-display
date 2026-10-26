import { createFileRoute } from "@tanstack/react-router";
import { AboutPage } from "@/components/pages/AboutPage";
import ru from "@/i18n/ru";
import { alternates, seo } from "@/lib/seo";

export const Route = createFileRoute("/about")({
  head: () => ({
    meta: seo({ title: "О Tourricon", description: ru.about.lead, path: "/about" }),
    links: alternates("/about", "ru"),
  }),
  component: AboutPage,
});

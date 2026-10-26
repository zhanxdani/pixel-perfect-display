import { createFileRoute } from "@tanstack/react-router";
import { ForOrganizersPage } from "@/components/pages/ForOrganizersPage";
import ru from "@/i18n/ru";
import { alternates, seo } from "@/lib/seo";

export const Route = createFileRoute("/for-organizers")({
  head: () => ({
    meta: seo({
      title: "Организаторам — Tourricon",
      description: `${ru.forOrganizers.title}. ${ru.forOrganizers.subtitle}.`,
      path: "/for-organizers",
    }),
    links: alternates("/for-organizers", "ru"),
  }),
  component: ForOrganizersPage,
});

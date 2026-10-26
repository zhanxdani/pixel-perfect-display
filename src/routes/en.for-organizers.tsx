import { createFileRoute } from "@tanstack/react-router";
import { ForOrganizersPage } from "@/components/pages/ForOrganizersPage";
import en from "@/i18n/en";
import { alternates, seo } from "@/lib/seo";

export const Route = createFileRoute("/en/for-organizers")({
  head: () => ({
    meta: seo({
      title: "For tour operators — Tourricon",
      description: `${en.forOrganizers.title}. ${en.forOrganizers.subtitle}.`,
      path: "/en/for-organizers",
      lang: "en",
    }),
    links: alternates("/for-organizers", "en"),
  }),
  component: ForOrganizersPage,
});

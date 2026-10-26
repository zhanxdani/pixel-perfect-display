import { createFileRoute } from "@tanstack/react-router";
import { ForOrganizersPage } from "@/components/pages/ForOrganizersPage";
import ky from "@/i18n/ky";
import { alternates, seo } from "@/lib/seo";

export const Route = createFileRoute("/ky/for-organizers")({
  head: () => ({
    meta: seo({
      title: "Уюштуруучуларга — Tourricon",
      description: `${ky.forOrganizers.title}. ${ky.forOrganizers.subtitle}.`,
      path: "/ky/for-organizers",
      lang: "ky",
    }),
    links: alternates("/for-organizers", "ky"),
  }),
  component: ForOrganizersPage,
});

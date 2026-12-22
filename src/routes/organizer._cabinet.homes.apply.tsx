import { createFileRoute } from "@tanstack/react-router";
import { HostApplicationPage } from "@/components/homes/host/HostApplicationPage";
import ru from "@/i18n/ru";
import { noindex } from "@/lib/seo";

// «Сдавать дом кочевника» (docs/nomad-homes.md, «Заявка хозяина»).
export const Route = createFileRoute("/organizer/_cabinet/homes/apply")({
  head: () => ({ meta: [{ title: `${ru.hostHomes.apply.seoTitle} — Tourricon` }, noindex()] }),
  component: HostApplicationPage,
});

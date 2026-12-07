import { createFileRoute } from "@tanstack/react-router";
import { HostHomesPage } from "@/components/homes/host/HostHomesPage";
import ru from "@/i18n/ru";
import { noindex } from "@/lib/seo";

// «Дома кочевника» of the host (docs/nomad-homes.md, «Кабинет хозяина»).
export const Route = createFileRoute("/organizer/_cabinet/homes/")({
  head: () => ({ meta: [{ title: `${ru.hostHomes.list.title} — Tourricon` }, noindex()] }),
  component: HostHomesPage,
});

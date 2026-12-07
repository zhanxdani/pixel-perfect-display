import { createFileRoute } from "@tanstack/react-router";
import { HomeForm } from "@/components/homes/host/HomeForm";
import { HostOnly } from "@/components/homes/host/HostHomesGate";
import ru from "@/i18n/ru";
import { noindex } from "@/lib/seo";

// A new home (docs/nomad-homes.md, «Дома»): saved as a draft.
export const Route = createFileRoute("/organizer/_cabinet/homes/new")({
  head: () => ({ meta: [{ title: `${ru.hostHomes.form.newTitle} — Tourricon` }, noindex()] }),
  component: () => (
    <HostOnly>
      <HomeForm home={null} />
    </HostOnly>
  ),
});

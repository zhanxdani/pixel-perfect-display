import { createFileRoute } from "@tanstack/react-router";
import { HomeForm } from "@/components/homes/host/HomeForm";
import { HostHome } from "@/components/homes/host/HostHome";
import { HostOnly } from "@/components/homes/host/HostHomesGate";
import ru from "@/i18n/ru";
import { noindex } from "@/lib/seo";

// The form of one of the host's homes (docs/nomad-homes.md, «Дома»).
export const Route = createFileRoute("/organizer/_cabinet/homes/$homeId/edit")({
  head: () => ({ meta: [{ title: `${ru.hostHomes.form.editTitle} — Tourricon` }, noindex()] }),
  component: EditHome,
});

function EditHome() {
  const { homeId } = Route.useParams();
  return (
    <HostOnly>
      <HostHome id={homeId}>{(home) => <HomeForm key={home.id} home={home} />}</HostHome>
    </HostOnly>
  );
}

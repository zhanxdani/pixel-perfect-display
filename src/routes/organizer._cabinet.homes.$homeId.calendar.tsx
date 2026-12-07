import { createFileRoute } from "@tanstack/react-router";
import { HomeCalendar } from "@/components/homes/host/HomeCalendar";
import { HostHome } from "@/components/homes/host/HostHome";
import { HostOnly } from "@/components/homes/host/HostHomesGate";
import ru from "@/i18n/ru";
import { noindex } from "@/lib/seo";

// The busy nights of a home (docs/nomad-homes.md, «Дома»).
export const Route = createFileRoute("/organizer/_cabinet/homes/$homeId/calendar")({
  head: () => ({ meta: [{ title: `${ru.hostHomes.calendar.title} — Tourricon` }, noindex()] }),
  component: HomeCalendarPage,
});

function HomeCalendarPage() {
  const { homeId } = Route.useParams();
  return (
    <HostOnly>
      <HostHome id={homeId}>{(home) => <HomeCalendar home={home} />}</HostHome>
    </HostOnly>
  );
}

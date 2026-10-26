import { PlaceholderPage } from "@/components/PlaceholderPage";
import { useT } from "@/i18n";

/*
 * eSIM Travel and Buy Tickets (docs/extra.md): pages that say the service is
 * coming. Their head — extraHead in src/lib/pageSeo.ts.
 */

export function EsimPage() {
  const t = useT().extra.esimPage;
  return <PlaceholderPage title={t.title} description={t.lead} />;
}

export function TicketsPage() {
  const t = useT().extra.ticketsPage;
  return <PlaceholderPage title={t.title} description={t.lead} />;
}

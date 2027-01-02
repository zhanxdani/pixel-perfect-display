import type { ComponentProps } from "react";
import { ErrorBlock } from "@/components/LoadingBlock";
import { PlaceholderPage } from "@/components/PlaceholderPage";
import { useOwnPart } from "@/hooks/use-page-part";
import { useT } from "@/i18n";
import { useEsimDestinations } from "@/lib/esim";

/*
 * eSIM Travel and Buy Tickets (docs/extra.md). /esim is the eSIM catalogue
 * once an admin opens sales (esim_settings.sales_enabled), and «в
 * разработке» until then; /tickets is coming. Their head — extraHead in
 * src/lib/pageSeo.ts.
 */

const loadEsimShop = () => import("@/components/esim/EsimShop").then((m) => m.EsimShop);

function Shop(props: ComponentProps<Awaited<ReturnType<typeof loadEsimShop>>>) {
  const { Part: EsimShop, failed, retry } = useOwnPart(loadEsimShop, { needed: true });
  if (EsimShop) return <EsimShop {...props} />;
  if (!failed) return <EsimSkeleton />;
  return (
    <div className="container-page section-y">
      <ErrorBlock onRetry={retry} />
    </div>
  );
}

function EsimSkeleton() {
  return (
    <div className="container-page section-y" aria-busy="true">
      <div className="h-12 w-64 animate-pulse rounded-[12px] bg-secondary" />
      <div className="mt-6 h-6 w-full max-w-xl animate-pulse rounded-[8px] bg-secondary" />
    </div>
  );
}

export function EsimPage() {
  const t = useT().extra.esimPage;
  const destinations = useEsimDestinations();
  if (destinations.isPending) return <EsimSkeleton />;
  if (!destinations.data?.enabled) return <PlaceholderPage title={t.title} description={t.lead} />;
  return (
    <Shop destinations={destinations.data.destinations} videoUrl={destinations.data.video_url} />
  );
}

export function TicketsPage() {
  const t = useT().extra.ticketsPage;
  return <PlaceholderPage title={t.title} description={t.lead} />;
}

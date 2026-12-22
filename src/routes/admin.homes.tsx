import { createFileRoute } from "@tanstack/react-router";
import { ExternalLink } from "lucide-react";
import { AdminPageHeader, Tabs } from "@/components/admin/AdminUi";
import {
  HomeApplicationsTab,
  HomeRequestsTab,
  HomeReviewReportsTab,
  HomesTab,
} from "@/components/admin/homes/HomesModeration";
import ru from "@/i18n/ru";
import { useStaffHomeCounts } from "@/lib/homesStaff";
import { noindex } from "@/lib/seo";
import { useFlagRollouts } from "@/lib/siteFlags";

/*
 * /admin/homes (docs/nomad-homes.md, «Модерация»): «Дом кочевника» for the
 * staff — administrators and moderators alike. The tab is in the address;
 * each tab keeps its own filter.
 */

const t = ru.admin.nomadHomes;

const TABS = ["applications", "homes", "requests", "reviews"] as const;
type Tab = (typeof TABS)[number];
type Search = { tab?: Exclude<Tab, "applications"> };

export const Route = createFileRoute("/admin/homes")({
  head: () => ({ meta: [{ title: `${t.title} — Tourricon` }, noindex()] }),
  validateSearch: (s: Record<string, unknown>): Search =>
    TABS.includes(s["tab"] as Tab) && s["tab"] !== "applications"
      ? { tab: s["tab"] as Exclude<Tab, "applications"> }
      : {},
  component: HomesAdminPage,
});

function HomesAdminPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const tab: Tab = search.tab ?? "applications";
  const counts = useStaffHomeCounts(true).data;
  // The flag as the database has it: off — closed to guests; staff — the team checks it.
  const audience = useFlagRollouts().nomad_homes?.audience ?? "off";

  return (
    <div>
      <AdminPageHeader title={t.title}>
        <a
          href="/nomad-homes"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex h-11 items-center gap-2 rounded-[10px] border border-border bg-card px-4 text-[14px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary lg:h-10"
        >
          <ExternalLink className="h-4 w-4" />
          {t.openSite}
        </a>
      </AdminPageHeader>
      <p className="mb-4 max-w-3xl text-[14px] text-muted-foreground">{t.hint}</p>
      {audience === "off" || audience === "staff" ? (
        <p
          className="mb-4 max-w-3xl rounded-[12px] border border-warning/30 bg-warning/10 px-4 py-3 text-[14px] text-foreground"
          data-testid="admin-homes-flag-note"
        >
          {audience === "off" ? t.offNote : t.staffNote}
        </p>
      ) : null}

      <Tabs<Tab>
        value={tab}
        onChange={(v) =>
          void navigate({ search: v === "applications" ? {} : { tab: v }, replace: true })
        }
        items={[
          { value: "applications", label: t.tabs.applications, count: counts?.applications },
          { value: "homes", label: t.tabs.homes, count: counts?.homes },
          { value: "requests", label: t.tabs.requests },
          { value: "reviews", label: t.tabs.reviews, count: counts?.reports },
        ]}
      />

      {tab === "applications" ? (
        <HomeApplicationsTab />
      ) : tab === "homes" ? (
        <HomesTab />
      ) : tab === "requests" ? (
        <HomeRequestsTab />
      ) : (
        <HomeReviewReportsTab />
      )}
    </div>
  );
}

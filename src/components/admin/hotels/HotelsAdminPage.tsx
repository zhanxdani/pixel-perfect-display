import { AdminPageHeader } from "@/components/admin/AdminUi";
import { SegmentedTabs } from "@/components/SegmentedTabs";
import { HotelApplicationsTab } from "@/components/admin/hotels/HotelApplicationsTab";
import { HotelHostsTab } from "@/components/admin/hotels/HotelHosts";
import { HotelItemsTab } from "@/components/admin/hotels/HotelItemsTab";
import { HotelOwnerPage } from "@/components/admin/hotels/HotelOwnerPage";
import { HotelReportsTab } from "@/components/admin/hotels/HotelReportsTab";
import { HotelRequestsTab } from "@/components/admin/hotels/HotelRequestsTab";
import {
  HOTELS_ADMIN_TABS,
  statusOf,
  type GoToAdmin,
  type HotelsAdminSearch,
  type HotelsAdminTab,
} from "@/components/admin/hotels/search";
import staffTexts from "@/i18n/staffTexts";
import { useStaffHotelCounts } from "@/lib/hotelsStaff";
import { useFlagRollouts } from "@/lib/siteFlags";

/*
 * /admin/hotels (docs/hotels-plan.md, О4): «Отели» for the team,
 * administrators and moderators alike. Five queues and lists, and the page of
 * one owner, where the team fills in a property with the owner's own form. It
 * works whatever the flag says: owners are entered before the section opens.
 */

const t = staffTexts.admin.hotels;

export function HotelsAdminPage({ search, go }: { search: HotelsAdminSearch; go: GoToAdmin }) {
  if (search.host) return <HotelOwnerPage id={search.host} search={search} go={go} />;
  return <Queues search={search} go={go} />;
}

function Queues({ search, go }: { search: HotelsAdminSearch; go: GoToAdmin }) {
  const tab: HotelsAdminTab = search.tab && search.tab !== "calendar" ? search.tab : "applications";
  const counts = useStaffHotelCounts().data;
  // The flag as the database has it: off — closed to guests; staff — the team checks it.
  const audience = useFlagRollouts().hotels?.audience ?? "off";
  const waiting: Partial<Record<HotelsAdminTab, number | undefined>> = {
    applications: counts?.applications,
    items: counts?.hotels,
    requests: counts?.requests,
    reports: counts?.reports,
  };
  const open = (next: HotelsAdminTab) => go(next === "applications" ? {} : { tab: next }, true);
  const filter = (status: NonNullable<HotelsAdminSearch["status"]>) =>
    go({ ...(tab === "applications" ? {} : { tab }), status }, true);

  return (
    <div>
      <AdminPageHeader title={t.title} />
      <p className="mb-4 max-w-3xl text-[14px] text-muted-foreground">{t.hint}</p>
      {audience === "off" || audience === "staff" ? (
        <p
          className="mb-4 max-w-3xl rounded-[12px] border border-warning/30 bg-warning/10 px-4 py-3 text-[14px] text-foreground"
          data-testid="admin-hotels-flag-note"
        >
          {audience === "off" ? t.offNote : t.staffNote}
        </p>
      ) : null}

      <SegmentedTabs<HotelsAdminTab>
        value={tab}
        onChange={open}
        items={HOTELS_ADMIN_TABS.map((value) => ({
          value,
          label: t.tabs[value],
          count: waiting[value],
        }))}
      />

      {tab === "applications" ? (
        <HotelApplicationsTab status={statusOf(tab, search.status)} onStatus={filter} />
      ) : tab === "items" ? (
        <HotelItemsTab status={statusOf(tab, search.status)} onStatus={filter} />
      ) : tab === "requests" ? (
        <HotelRequestsTab status={statusOf(tab, search.status)} onStatus={filter} />
      ) : tab === "reports" ? (
        <HotelReportsTab status={statusOf(tab, search.status)} onStatus={filter} />
      ) : (
        <HotelHostsTab onOpen={(host) => go({ host })} />
      )}
    </div>
  );
}

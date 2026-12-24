import { Link } from "@tanstack/react-router";
import { ArrowLeft, ClipboardCheck, Pencil } from "lucide-react";
import { useState } from "react";
import { AdminPageHeader } from "@/components/admin/AdminUi";
import { HostDialog, HostFacts, HostTags } from "@/components/admin/hotels/HotelHosts";
import type { GoToAdmin, HotelsAdminSearch } from "@/components/admin/hotels/search";
import { card, empty, neutral, primary } from "@/components/admin/moderation";
import { HotelCalendarTab } from "@/components/hotels/cabinet/HotelCalendar";
import { HotelEditor } from "@/components/hotels/cabinet/HotelEditor";
import { HotelList } from "@/components/hotels/cabinet/HotelList";
import type { GoTo } from "@/components/hotels/cabinet/search";
import { ErrorBlock, LoadingBlock } from "@/components/LoadingBlock";
import staffTexts from "@/i18n/staffTexts";
import { useHostHotels } from "@/lib/hotelCabinet";
import { useStaffHotelHost, type StaffHotelHost } from "@/lib/hotelsStaff";

const t = staffTexts.admin.hotels;
const o = t.owner;

/**
 * One owner (docs/hotels-plan.md, О4, «Завести за владельца»): who they are,
 * their properties, the owner's own form and calendar in the team's hands.
 */
export function HotelOwnerPage({
  id,
  search,
  go,
}: {
  id: string;
  search: HotelsAdminSearch;
  go: GoToAdmin;
}) {
  const host = useStaffHotelHost(id);
  const toHosts = () => go({ tab: "hosts" });
  /** The cabinet's parts name their own address; the owner stays in it. */
  const goTo: GoTo = ({ tab, hotel, step, unit }, replace) =>
    go(
      {
        host: id,
        ...(tab === "calendar" ? { tab } : {}),
        ...(hotel ? { hotel } : {}),
        ...(step ? { step } : {}),
        ...(unit ? { unit } : {}),
      },
      replace,
    );

  if (host.isPending) return <LoadingBlock />;
  if (host.data === undefined) return <ErrorBlock onRetry={() => void host.refetch()} />;
  if (host.data === null) {
    return (
      <div>
        <Back onClick={toHosts} label={o.back} />
        <p className={empty}>{o.missing}</p>
      </div>
    );
  }
  if (search.tab !== "calendar" && search.hotel) {
    return (
      <div>
        <p className="mb-4 text-[14px] text-muted-foreground [overflow-wrap:anywhere]">
          {o.workingFor.replace("{name}", host.data.name)}
        </p>
        <HotelEditor
          key={id}
          id={search.hotel}
          step={search.step ?? "what"}
          regionId={host.data.region_id ?? ""}
          host={id}
          missing={
            <>
              <Back onClick={() => goTo({}, true)} label={o.backToItems} />
              <p className={empty}>{o.missingHotel}</p>
            </>
          }
          go={goTo}
        />
      </div>
    );
  }
  if (search.tab === "calendar") {
    return (
      <div>
        <Back onClick={() => goTo({})} label={o.backToItems} />
        <AdminPageHeader title={host.data.name} />
        <HotelCalendarTab
          canEdit
          hotelId={search.hotel ?? null}
          unitId={search.unit ?? null}
          host={id}
          go={goTo}
        />
      </div>
    );
  }
  return <Owner host={host.data} onBack={toHosts} go={goTo} />;
}

function Owner({ host, onBack, go }: { host: StaffHotelHost; onBack: () => void; go: GoTo }) {
  const [editing, setEditing] = useState(false);
  const hotels = useHostHotels(true, host.id).data ?? [];
  const waiting = hotels.some((h) => h.status === "pending" || h.edited_after_review);
  return (
    <div>
      <Back onClick={onBack} label={o.back} />
      <AdminPageHeader title={host.name}>
        <button type="button" onClick={() => setEditing(true)} className={neutral}>
          <Pencil className="h-4 w-4" />
          {o.edit}
        </button>
      </AdminPageHeader>
      <div data-testid="admin-hotel-owner" className={`mb-6 ${card}`}>
        <HostTags host={host} />
        <HostFacts host={host} />
      </div>
      {waiting ? (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-[12px] border border-warning/30 bg-warning/10 px-4 py-3 text-[14px] text-foreground">
          <span className="min-w-0 flex-1 basis-60">{o.waiting}</span>
          <Link to="/admin/hotels" search={{ tab: "items" }} className={primary}>
            <ClipboardCheck className="h-4 w-4" />
            {o.review}
          </Link>
        </div>
      ) : null}
      <HotelList canEdit host={host.id} go={go} />
      <HostDialog value={editing ? host : null} onClose={() => setEditing(false)} />
    </div>
  );
}

function Back({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="mb-3 inline-flex h-11 items-center gap-1.5 text-[14px] font-semibold text-primary hover:underline lg:h-10"
    >
      <ArrowLeft className="h-4 w-4" aria-hidden />
      {label}
    </button>
  );
}

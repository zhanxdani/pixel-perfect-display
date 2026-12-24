import { Tag } from "@/components/admin/AdminUi";
import { OwnerLink } from "@/components/admin/hotels/parts";
import { HOTEL_REQUEST_STAFF_FILTERS } from "@/components/admin/hotels/search";
import { empty } from "@/components/admin/moderation";
import { Filters, WhatsApp } from "@/components/admin/ModerationUi";
import { HotelRequestCards } from "@/components/hotels/cabinet/HotelRequests";
import { ErrorBlock } from "@/components/LoadingBlock";
import { TableSkeleton } from "@/components/Skeletons";
import staffTexts from "@/i18n/staffTexts";
import { formatDateTime } from "@/lib/admin";
import type { HotelRequestStatus } from "@/lib/hotelCabinet";
import { useStaffHotelRequests, type StaffHotelRequest } from "@/lib/hotelsStaff";

const t = staffTexts.admin.hotels;
const r = t.requests;

/**
 * «Заявки гостей»: the owner answers them in the cabinet; those an owner will
 * not see (neither Telegram nor letters, a blocked account, a cabinet switched off) wait for the
 * team, so they come first.
 */
export function HotelRequestsTab({
  status,
  onStatus,
}: {
  status: HotelRequestStatus | "all";
  onStatus: (status: HotelRequestStatus | "all") => void;
}) {
  const list = useStaffHotelRequests(status);
  const ours = (x: StaffHotelRequest) => (x.status === "new" && x.host.needs_staff ? 0 : 1);
  return (
    <div>
      <p className="mb-4 max-w-3xl text-[14px] text-muted-foreground">{r.hint}</p>
      <Filters
        label={staffTexts.hotelCabinet.requests.filterLabel}
        value={status}
        options={HOTEL_REQUEST_STAFF_FILTERS}
        labels={staffTexts.hotelCabinet.requests.filter}
        onChange={onStatus}
      />
      {list.isPending ? (
        <TableSkeleton />
      ) : !list.data ? (
        <ErrorBlock onRetry={() => void list.refetch()} />
      ) : (
        <HotelRequestCards
          key={status}
          requests={[...list.data].sort((a, b) => ours(a) - ours(b))}
          canAccept
          words={r.words}
          about={(x) => <Owner request={x} />}
          empty={<p className={empty}>{status === "new" ? r.emptyNew : r.empty}</p>}
        />
      )}
    </div>
  );
}

function Owner({ request: x }: { request: StaffHotelRequest }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-[10px] bg-muted/60 px-3 py-2 text-[14px]">
      <span className="min-w-0 break-words">
        {r.owner}: <OwnerLink id={x.host.id} name={x.host.name} />
      </span>
      {x.host.whatsapp ? <WhatsApp digits={x.host.whatsapp} /> : null}
      {x.status === "new" ? (
        <Tag tone={x.host.needs_staff ? "warning" : "muted"}>
          {x.host.needs_staff ? r.teamAnswers : r.ownerAnswers}
        </Tag>
      ) : null}
      <span className="text-[13px] text-muted-foreground">
        {t.sentAt.replace("{date}", formatDateTime(x.created_at))}
      </span>
    </div>
  );
}

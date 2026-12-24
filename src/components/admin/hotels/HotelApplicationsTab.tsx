import { Check, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Tag } from "@/components/admin/AdminUi";
import { OwnerLink, Reason, Reviewed } from "@/components/admin/hotels/parts";
import { card, danger, empty, primary, useLast } from "@/components/admin/moderation";
import { DecisionDialog, Fact, Filters, Photos, WhatsApp } from "@/components/admin/ModerationUi";
import { ErrorBlock } from "@/components/LoadingBlock";
import { TableSkeleton } from "@/components/Skeletons";
import ru from "@/i18n/ru";
import staffTexts from "@/i18n/staffTexts";
import { hotelErrorMessage } from "@/lib/hotelCabinet";
import { formatDateTime } from "@/lib/admin";
import {
  HOTEL_APPLICATION_FILTERS,
  useReviewHotelApplication,
  useStaffHotelApplications,
  type HotelApplicationFilter,
  type StaffHotelApplication,
} from "@/lib/hotelsStaff";

const t = staffTexts.admin.hotels;
const a = t.applications;
const tone = { new: "warning", approved: "success", rejected: "destructive" } as const;

/** «Анкеты»: who asks for the cabinet «Отельный бизнес». */
export function HotelApplicationsTab({
  status,
  onStatus,
}: {
  status: HotelApplicationFilter;
  onStatus: (status: HotelApplicationFilter) => void;
}) {
  const list = useStaffHotelApplications(status);
  const review = useReviewHotelApplication();
  const [deciding, setDeciding] = useState<{
    row: StaffHotelApplication;
    approve: boolean;
  } | null>(null);
  const shown = useLast(deciding);
  const [error, setError] = useState<string | null>(null);

  const confirm = (reason: string) => {
    if (!deciding) return;
    setError(null);
    const { row, approve } = deciding;
    review.mutate(
      { id: row.id, approve, reason },
      {
        onSuccess: () => {
          toast.success((approve ? a.approved : a.rejected).replace("{name}", row.name));
          setDeciding(null);
        },
        onError: (e) => setError(hotelErrorMessage(e)),
      },
    );
  };

  return (
    <div>
      <Filters
        label={a.filtersLabel}
        value={status}
        options={HOTEL_APPLICATION_FILTERS}
        labels={a.filters}
        onChange={onStatus}
      />
      {list.isPending ? (
        <TableSkeleton />
      ) : !list.data ? (
        <ErrorBlock onRetry={() => void list.refetch()} />
      ) : list.data.length === 0 ? (
        <p className={empty}>{status === "new" ? a.emptyNew : a.empty}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {list.data.map((x) => (
            <li key={x.id}>
              <ApplicationCard
                row={x}
                onDecide={(approve) => {
                  setError(null);
                  setDeciding({ row: x, approve });
                }}
              />
            </li>
          ))}
        </ul>
      )}
      <DecisionDialog
        open={!!deciding}
        approve={shown?.approve ?? true}
        title={(shown?.approve ? a.approveTitle : a.rejectTitle).replace(
          "{name}",
          shown?.row.name ?? "",
        )}
        text={shown?.approve ? a.approveText : a.rejectText}
        hint={a.reasonHint}
        pending={review.isPending}
        error={error}
        onConfirm={confirm}
        onClose={() => setDeciding(null)}
      />
    </div>
  );
}

function ApplicationCard({
  row: x,
  onDecide,
}: {
  row: StaffHotelApplication;
  onDecide: (approve: boolean) => void;
}) {
  return (
    <article data-testid="admin-hotel-application" className={card}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="break-words text-[16px] font-semibold text-foreground">{x.name}</h2>
          <p className="mt-0.5 break-words text-[14px] text-muted-foreground">
            {[ru.hotels.kinds[x.kind], x.place, x.region].filter(Boolean).join(" · ")}
          </p>
        </div>
        <Tag tone={tone[x.status]}>{a.status[x.status]}</Tag>
      </div>
      <dl className="mt-3 grid gap-x-6 gap-y-2 text-[14px] sm:grid-cols-2">
        <Fact label={a.applicant}>
          {[x.applicant_name, x.account].filter(Boolean).join(" · ") || "—"}
        </Fact>
        <Fact label="WhatsApp">
          <WhatsApp digits={x.whatsapp} />
        </Fact>
        <Fact label={a.language}>{ru.langNames[x.lang]}</Fact>
        {x.host_id ? (
          <Fact label={a.cabinet}>
            <OwnerLink id={x.host_id} name={a.openCabinet} />
          </Fact>
        ) : null}
      </dl>
      <p className="mt-3 whitespace-pre-line break-words rounded-[10px] bg-muted/60 px-3 py-2 text-[14px] text-foreground">
        {x.about}
      </p>
      <div className="mt-3">
        <p className="mb-1.5 text-[13px] text-muted-foreground">{a.photos}</p>
        <Photos urls={x.photos} />
      </div>
      <p className="mt-3 text-[13px] text-muted-foreground">
        {t.sentAt.replace("{date}", formatDateTime(x.created_at))}
      </p>
      {x.status === "rejected" && x.reject_reason ? <Reason text={x.reject_reason} /> : null}
      {x.status === "new" ? (
        <div className="mt-3 flex flex-wrap gap-2 border-t border-border pt-3">
          <button type="button" onClick={() => onDecide(true)} className={primary}>
            <Check className="h-4 w-4" />
            {staffTexts.admin.shop.decision.approve}
          </button>
          <button type="button" onClick={() => onDecide(false)} className={danger}>
            <X className="h-4 w-4" />
            {staffTexts.admin.shop.decision.reject}
          </button>
        </div>
      ) : (
        <Reviewed name={x.reviewer} at={x.reviewed_at} />
      )}
    </article>
  );
}

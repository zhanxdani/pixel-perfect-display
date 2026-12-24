import { Eye, EyeOff } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Tag } from "@/components/admin/AdminUi";
import { card, danger, empty, neutral, primary, useLast } from "@/components/admin/moderation";
import { Filters, HideReviewDialog } from "@/components/admin/ModerationUi";
import { ErrorBlock } from "@/components/LoadingBlock";
import { Stars } from "@/components/reviews/Stars";
import { TableSkeleton } from "@/components/Skeletons";
import staffTexts from "@/i18n/staffTexts";
import { hotelErrorMessage } from "@/lib/hotelCabinet";
import { formatDateTime } from "@/lib/admin";
import {
  HOTEL_REPORT_FILTERS,
  useDismissHotelReport,
  useSetHotelReviewHidden,
  useStaffHotelReports,
  type HotelReportFilter,
  type StaffHotelReport,
} from "@/lib/hotelsStaff";

const r = staffTexts.admin.hotels.reports;
const tone = { new: "warning", resolved: "destructive", dismissed: "muted" } as const;

/** «Жалобы»: on the guests' reviews. A hidden review can be shown again. */
export function HotelReportsTab({
  status,
  onStatus,
}: {
  status: HotelReportFilter;
  onStatus: (status: HotelReportFilter) => void;
}) {
  const list = useStaffHotelReports(status);
  const hide = useSetHotelReviewHidden();
  const dismiss = useDismissHotelReport();
  const [hiding, setHiding] = useState<StaffHotelReport | null>(null);
  const shown = useLast(hiding);
  const [error, setError] = useState<string | null>(null);
  const busy = hide.isPending || dismiss.isPending;
  // Promises, not callbacks: the card may leave the list before they are called.
  const done = (work: Promise<unknown>, text: string) =>
    void work.then(
      () => toast.success(text),
      (e: unknown) => toast.error(hotelErrorMessage(e)),
    );

  const confirmHide = (comment: string) => {
    if (!hiding) return;
    setError(null);
    hide.mutate(
      { id: hiding.review.id, hidden: true, comment },
      {
        onSuccess: () => {
          toast.success(r.hiddenNow);
          setHiding(null);
        },
        onError: (e) => setError(hotelErrorMessage(e)),
      },
    );
  };

  return (
    <div>
      <p className="mb-4 max-w-3xl text-[14px] text-muted-foreground">{r.hint}</p>
      <Filters
        label={r.filtersLabel}
        value={status}
        options={HOTEL_REPORT_FILTERS}
        labels={r.filters}
        onChange={onStatus}
      />
      {list.isPending ? (
        <TableSkeleton />
      ) : !list.data ? (
        <ErrorBlock onRetry={() => void list.refetch()} />
      ) : list.data.length === 0 ? (
        <p className={empty}>{status === "new" ? r.emptyNew : r.empty}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {list.data.map((x) => (
            <li key={x.id}>
              <article data-testid="admin-hotel-report" className={card}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="text-[16px] font-semibold text-foreground">
                      {r.reasons[x.reason]}
                    </h2>
                    <p className="mt-0.5 break-words text-[14px] text-muted-foreground">
                      {r.reporter.replace("{name}", x.reporter ?? "—")} ·{" "}
                      {formatDateTime(x.created_at)}
                    </p>
                  </div>
                  <Tag tone={tone[x.status]}>{r.status[x.status]}</Tag>
                </div>
                {x.comment ? (
                  <p className="mt-2 whitespace-pre-line break-words text-[14px] text-foreground">
                    {x.comment}
                  </p>
                ) : null}

                <div className="mt-3 rounded-[10px] bg-muted/60 px-3 py-2 text-[14px]">
                  <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <Stars value={x.review.rating} />
                    <span className="font-semibold text-foreground">{x.review.author ?? "—"}</span>
                    <span className="text-muted-foreground">
                      {formatDateTime(x.review.created_at)}
                    </span>
                    {x.review.status === "hidden" ? (
                      <Tag tone="destructive">{r.reviewHidden}</Tag>
                    ) : null}
                  </p>
                  <p className="mt-1 break-words text-[13px] text-muted-foreground">
                    {x.hotel.title}
                  </p>
                  {x.review.text ? (
                    <p className="mt-2 whitespace-pre-line break-words text-foreground">
                      {x.review.text}
                    </p>
                  ) : null}
                  {x.review.reply ? (
                    <p className="mt-2 break-words text-foreground">
                      <span className="font-semibold">{r.reply}:</span> {x.review.reply}
                    </p>
                  ) : null}
                </div>

                <div className="mt-3 flex flex-wrap gap-2 border-t border-border pt-3">
                  {x.review.status === "hidden" ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        done(hide.mutateAsync({ id: x.review.id, hidden: false }), r.shownNow)
                      }
                      className={primary}
                    >
                      <Eye className="h-4 w-4" />
                      {r.show}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setError(null);
                        setHiding(x);
                      }}
                      className={danger}
                    >
                      <EyeOff className="h-4 w-4" />
                      {r.hide}
                    </button>
                  )}
                  {x.status === "new" ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => done(dismiss.mutateAsync(x.id), r.dismissedNow)}
                      className={neutral}
                    >
                      {r.dismiss}
                    </button>
                  ) : null}
                </div>
              </article>
            </li>
          ))}
        </ul>
      )}
      <HideReviewDialog
        open={!!hiding}
        text={shown?.review.text ?? null}
        words={{
          title: r.hideTitle,
          text: r.hideText,
          comment: r.hideComment,
          confirm: r.hideConfirm,
        }}
        pending={hide.isPending}
        error={error}
        onConfirm={confirmHide}
        onClose={() => setHiding(null)}
      />
    </div>
  );
}

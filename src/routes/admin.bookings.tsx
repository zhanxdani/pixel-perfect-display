import { createFileRoute, Link } from "@tanstack/react-router";
import { Loader2, RefreshCw } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import {
  AdminPageHeader,
  DateField,
  dialogButton,
  dialogField,
  FilterBar,
  Pager,
  rowButton,
  SearchField,
  SelectField,
  TableMessage,
  table,
} from "@/components/admin/AdminUi";
import { FormAlert } from "@/components/auth/AuthForm";
import { BookingStatusBadge } from "@/components/booking/BookingStatusBadge";
import { ErrorBlock } from "@/components/LoadingBlock";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import ru from "@/i18n/ru";
import staffTexts from "@/i18n/staffTexts";
import {
  adminErrorMessage,
  formatDate,
  formatDateTime,
  formatDay,
  PAGE_SIZE,
  useAdminBookings,
  useAdminTourOptions,
  useChangeBookingStatus,
  type AdminBooking,
} from "@/lib/admin";
import { BOOKING_STATUSES, type BookingStatus } from "@/lib/booking";
import { useStaffBookingLeagueDiscounts } from "@/lib/leagueRewards";
import { LeagueDiscountNote } from "@/components/xp/LeagueDiscountNote";
import { cn } from "@/lib/utils";
import { TableSkeleton } from "@/components/Skeletons";
import { noindex } from "@/lib/seo";
import { UNANSWERED_HOURS, type UnansweredHours } from "@/lib/adminLists";

type Search = {
  status?: BookingStatus;
  tour?: string;
  from?: string;
  to?: string;
  q?: string;
  page?: number;
  /** «Без ответа > 24 ч» / «> 48 ч»: still «new», the oldest first. */
  unanswered?: UnansweredHours;
};

const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

export const Route = createFileRoute("/admin/bookings")({
  head: () => ({ meta: [noindex()] }),
  validateSearch: (s: Record<string, unknown>): Search => ({
    ...(BOOKING_STATUSES.includes(s["status"] as BookingStatus)
      ? { status: s["status"] as BookingStatus }
      : {}),
    ...(typeof s["tour"] === "string" && s["tour"] ? { tour: s["tour"] } : {}),
    ...(isDay(s["from"]) ? { from: s["from"] } : {}),
    ...(isDay(s["to"]) ? { to: s["to"] } : {}),
    ...(typeof s["q"] === "string" && s["q"] ? { q: s["q"] } : {}),
    ...(typeof s["page"] === "number" && s["page"] > 1 ? { page: Math.floor(s["page"]) } : {}),
    ...(UNANSWERED_HOURS.includes(Number(s["unanswered"]) as UnansweredHours)
      ? { unanswered: Number(s["unanswered"]) as UnansweredHours }
      : {}),
  }),
  component: BookingsPage,
});

const t = staffTexts.admin.bookings;
const cols = t.columns;
const statusLabel = ru.booking.status;
const HOUR = 60 * 60 * 1000;

function BookingsPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const page = search.page ?? 1;
  const bookings = useAdminBookings(search);
  // The league discounts fixed in the bookings (docs/xp.md, «Награды»).
  const discounts = useStaffBookingLeagueDiscounts(
    (bookings.data?.rows ?? []).map((b) => b.id),
  ).data;
  const tours = useAdminTourOptions();
  const [editing, setEditing] = useState<AdminBooking | null>(null);

  const set = (patch: Partial<Record<keyof Search, string | number | undefined>>) =>
    void navigate({
      search: (prev) => {
        const merged = { ...prev, page: undefined, ...patch };
        const next: Search = {};
        if (merged.status) next.status = merged.status as BookingStatus;
        if (merged.tour) next.tour = String(merged.tour);
        if (merged.from) next.from = String(merged.from);
        if (merged.to) next.to = String(merged.to);
        if (merged.q) next.q = String(merged.q);
        if (typeof merged.page === "number" && merged.page > 1) next.page = merged.page;
        if (merged.unanswered) next.unanswered = Number(merged.unanswered) as UnansweredHours;
        return next;
      },
      replace: true,
    });

  const filtered = !!(
    search.status ||
    search.tour ||
    search.from ||
    search.to ||
    search.q ||
    search.unanswered
  );
  // Rendered once per list: how long a «new» request has waited.
  const now = Date.now();

  return (
    <div>
      <AdminPageHeader title={t.title} count={bookings.data?.total} />

      <FilterBar>
        <SearchField
          value={search.q ?? ""}
          onChange={(q) => set({ q })}
          placeholder={t.search}
          className="w-full sm:w-60"
        />
        <SelectField
          label={cols.status}
          value={search.status}
          onChange={(status) => set({ status })}
          allLabel={t.allStatuses}
          options={BOOKING_STATUSES.map((s) => ({ value: s, label: statusLabel[s] }))}
          className="w-[calc(50%-4px)] sm:w-52"
        />
        <SelectField
          label={cols.tour}
          value={search.tour}
          onChange={(tour) => set({ tour })}
          allLabel={t.allTours}
          options={(tours.data ?? []).map((o) => ({ value: o.id, label: o.title }))}
          className="w-[calc(50%-4px)] sm:w-60"
        />
        <SelectField
          label={t.unanswered}
          value={search.unanswered ? String(search.unanswered) : undefined}
          onChange={(unanswered) =>
            set({ unanswered: unanswered ? Number(unanswered) : undefined })
          }
          allLabel={t.unansweredAny}
          options={UNANSWERED_HOURS.map((h) => ({
            value: String(h),
            label: t.unansweredOver.replace("{hours}", String(h)),
          }))}
          className="w-[calc(50%-4px)] sm:w-52"
        />
        <DateField label={t.dateFrom} value={search.from} onChange={(from) => set({ from })} />
        <DateField label={t.dateTo} value={search.to} onChange={(to) => set({ to })} />
        {filtered ? (
          <button
            type="button"
            onClick={() => void navigate({ search: {}, replace: true })}
            className="h-11 lg:h-10 px-2 text-[14px] font-semibold text-primary hover:underline"
          >
            {staffTexts.admin.table.reset}
          </button>
        ) : null}
      </FilterBar>

      {bookings.isPending ? (
        <TableSkeleton />
      ) : bookings.isError ? (
        <ErrorBlock onRetry={() => void bookings.refetch()} />
      ) : (
        <>
          <div className={cn(table.wrap, bookings.isPlaceholderData && "opacity-60")}>
            <table className={table.table}>
              <thead>
                <tr>
                  <th className={table.th}>{cols.tourist}</th>
                  <th className={table.th}>{cols.tour}</th>
                  <th className={table.th}>{cols.date}</th>
                  <th className={cn(table.th, "hidden text-right md:table-cell")}>{cols.people}</th>
                  <th className={table.th}>{cols.status}</th>
                  <th className={cn(table.th, "hidden lg:table-cell")}>{cols.created}</th>
                  <th className={cn(table.th, "text-right")}>
                    <span className="sr-only">{cols.actions}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {bookings.data.rows.length === 0 ? (
                  <TableMessage colSpan={7}>{staffTexts.admin.table.empty}</TableMessage>
                ) : (
                  bookings.data.rows.map((b) => (
                    <tr key={b.id} className={table.row}>
                      <td className={table.td}>
                        <div className="min-w-[180px]">
                          <p className="font-semibold text-foreground">{b.contact_name}</p>
                          <p className="text-[13px] text-muted-foreground">
                            {b.contact_phone}
                            {b.contact_email ? ` · ${b.contact_email}` : ""}
                          </p>
                          {b.comment ? (
                            <p className="mt-0.5 line-clamp-2 text-[13px] text-muted-foreground">
                              «{b.comment}»
                            </p>
                          ) : null}
                        </div>
                      </td>
                      <td className={table.td}>
                        <div className="min-w-[180px]">
                          <Link
                            to="/admin/tours/$tourId"
                            params={{ tourId: b.tour_id }}
                            className="line-clamp-2 font-semibold text-foreground hover:text-primary"
                          >
                            {b.tour_title}
                          </Link>
                          <p className="text-[13px] text-muted-foreground">{b.organizer_name}</p>
                        </div>
                      </td>
                      <td className={cn(table.td, "whitespace-nowrap")}>
                        {formatDay(b.desired_date)}
                      </td>
                      <td
                        className={cn(
                          table.td,
                          "hidden whitespace-nowrap text-right tabular-nums md:table-cell",
                        )}
                      >
                        {t.people.replace("{count}", String(b.participants_count))}
                        {discounts?.[b.id] ? (
                          <span className="mt-1 block whitespace-normal text-left">
                            <LeagueDiscountNote snapshot={discounts[b.id]!} compact />
                          </span>
                        ) : null}
                      </td>
                      <td className={table.td}>
                        <BookingStatusBadge
                          status={b.status as BookingStatus}
                          className="whitespace-nowrap px-2 py-0.5 text-[12px]"
                        />
                        <Waiting booking={b} now={now} />
                        {b.cancel_reason &&
                        (b.status === "rejected" || b.status === "cancelled") ? (
                          <p className="mt-1 max-w-[220px] text-[13px] text-muted-foreground">
                            {t.reason.replace("{reason}", b.cancel_reason)}
                          </p>
                        ) : null}
                      </td>
                      <td
                        className={cn(
                          table.td,
                          "hidden whitespace-nowrap text-muted-foreground lg:table-cell",
                        )}
                        title={formatDateTime(b.created_at)}
                      >
                        {formatDate(b.created_at)}
                      </td>
                      <td className={cn(table.td, "text-right")}>
                        <button
                          type="button"
                          onClick={() => setEditing(b)}
                          className={cn(rowButton, "text-primary hover:bg-secondary")}
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          {t.changeStatus}
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <Pager
            page={page}
            total={bookings.data.total}
            pageSize={PAGE_SIZE}
            rows={bookings.data.rows.length}
            onPage={(p) => set({ page: p })}
          />
        </>
      )}

      <StatusDialog booking={editing} onClose={() => setEditing(null)} />
    </div>
  );
}

/** «Ждёт ответа 30 ч» under a request nobody answered for more than a day. */
function Waiting({ booking: b, now }: { booking: AdminBooking; now: number }) {
  if (b.status !== "new") return null;
  const hours = Math.floor((now - new Date(b.created_at).getTime()) / HOUR);
  if (hours < 24) return null;
  return (
    <p className="mt-1 whitespace-nowrap text-[13px] font-semibold text-warning">
      {t.waiting.replace("{hours}", String(hours))}
    </p>
  );
}

function StatusDialog({
  booking: open,
  onClose,
}: {
  booking: AdminBooking | null;
  onClose: () => void;
}) {
  const change = useChangeBookingStatus();
  // Keep the text while the dialog animates closed.
  const [last, setLast] = useState(open);
  const [status, setStatus] = useState<BookingStatus | null>(null);
  const [comment, setComment] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setLast(open);
      setStatus(null);
      setComment("");
      setError(null);
    }
  }, [open]);
  const b = open ?? last;
  const current = (b?.status ?? "new") as BookingStatus;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!b) return;
    if (!status) return setError(t.chooseStatus);
    if (!comment.trim()) return setError(t.commentRequired);
    setError(null);
    change.mutate(
      { id: b.id, status, comment: comment.trim() },
      { onSuccess: onClose, onError: (err) => setError(adminErrorMessage(err)) },
    );
  };

  return (
    <Dialog open={!!open} onOpenChange={(v) => !v && !change.isPending && onClose()}>
      <DialogContent className="max-w-[480px] rounded-[16px]">
        <DialogHeader>
          <DialogTitle className="text-[20px]">{t.dialogTitle}</DialogTitle>
          <DialogDescription className="text-[15px]">
            {t.dialogText
              .replace("{name}", b?.contact_name ?? "")
              .replace("{tour}", b?.tour_title ?? "")
              .replace("{status}", statusLabel[current])}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="flex flex-col gap-4">
          {error ? <FormAlert>{error}</FormAlert> : null}
          <fieldset>
            <legend className="mb-2 text-[14px] font-semibold text-foreground">
              {t.newStatus}
            </legend>
            <div role="radiogroup" className="grid grid-cols-2 gap-2">
              {BOOKING_STATUSES.filter((s) => s !== current).map((s) => (
                <button
                  key={s}
                  type="button"
                  role="radio"
                  aria-checked={status === s}
                  onClick={() => setStatus(s)}
                  className={cn(
                    "flex min-h-10 items-center rounded-[10px] border px-3 py-1.5 text-left text-[14px] transition-colors duration-150",
                    status === s
                      ? "border-primary bg-secondary font-semibold text-foreground"
                      : "border-border bg-card text-foreground hover:bg-secondary/50",
                  )}
                >
                  {statusLabel[s]}
                </button>
              ))}
            </div>
          </fieldset>
          <label className="flex flex-col gap-1.5">
            <span className="text-[14px] font-semibold text-foreground">{t.comment}</span>
            <textarea
              rows={3}
              maxLength={500}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              className={cn(dialogField, "resize-y")}
            />
            <span className="text-[13px] text-muted-foreground">{t.commentHint}</span>
          </label>
          <DialogFooter className="gap-2 sm:gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={change.isPending}
              className={cn(
                dialogButton,
                "border border-border bg-card text-foreground hover:bg-secondary",
              )}
            >
              {t.cancel}
            </button>
            <button
              type="submit"
              disabled={change.isPending}
              className={cn(dialogButton, "bg-primary text-primary-foreground hover:bg-primary/90")}
            >
              {change.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {t.confirm}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

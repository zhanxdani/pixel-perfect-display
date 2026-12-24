import { createFileRoute, Link } from "@tanstack/react-router";
import { Eye, EyeOff, Loader2, Star, X } from "lucide-react";
import { useEffect, useState } from "react";
import {
  AdminPageHeader,
  dialogButton,
  dialogField,
  FilterBar,
  Pager,
  rowButton,
  SearchField,
  SelectField,
  TableMessage,
  Tag,
  table,
} from "@/components/admin/AdminUi";
import { SegmentedTabs } from "@/components/SegmentedTabs";
import { FormAlert } from "@/components/auth/AuthForm";
import { ErrorBlock } from "@/components/LoadingBlock";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import ru from "@/i18n/ru";
import staffTexts from "@/i18n/staffTexts";
import {
  adminErrorMessage,
  formatDate,
  formatDateTime,
  PAGE_SIZE,
  useAdminReports,
  useAdminReviews,
  useStaffQueue,
  useDismissReport,
  useSetReviewHidden,
  type ReportStatus,
  type ReviewStatus,
} from "@/lib/admin";
import { cn } from "@/lib/utils";
import { TableSkeleton } from "@/components/Skeletons";
import { noindex } from "@/lib/seo";

type Tab = "reports" | "all";
type Search = {
  tab?: "all";
  report?: ReportStatus;
  status?: ReviewStatus;
  q?: string;
  page?: number;
};

const REPORT_STATUSES: ReportStatus[] = ["new", "resolved", "dismissed"];
const REVIEW_STATUSES: ReviewStatus[] = ["published", "hidden"];

export const Route = createFileRoute("/admin/reviews")({
  head: () => ({ meta: [noindex()] }),
  validateSearch: (s: Record<string, unknown>): Search => ({
    ...(s["tab"] === "all" ? { tab: "all" as const } : {}),
    ...(REPORT_STATUSES.includes(s["report"] as ReportStatus)
      ? { report: s["report"] as ReportStatus }
      : {}),
    ...(REVIEW_STATUSES.includes(s["status"] as ReviewStatus)
      ? { status: s["status"] as ReviewStatus }
      : {}),
    ...(typeof s["q"] === "string" && s["q"] ? { q: s["q"] } : {}),
    ...(typeof s["page"] === "number" && s["page"] > 1 ? { page: Math.floor(s["page"]) } : {}),
  }),
  component: ReviewsPage,
});

const t = staffTexts.admin.reviews;
const cols = t.columns;
const reasons: Record<string, string> = ru.reviews.reportReasons;

function ReviewsPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const stats = useStaffQueue().data;
  const tab: Tab = search.tab ?? "reports";
  const [toHide, setToHide] = useState<{ id: string; text: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const show = useSetReviewHidden();
  const dismiss = useDismissReport();

  const set = (patch: Partial<Record<keyof Search, string | number | undefined>>) =>
    void navigate({
      search: (prev) => {
        const merged = { ...prev, page: undefined, ...patch };
        const next: Search = {};
        if (merged.tab === "all") next.tab = "all";
        if (merged.report) next.report = merged.report as ReportStatus;
        if (merged.status) next.status = merged.status as ReviewStatus;
        if (merged.q) next.q = String(merged.q);
        if (typeof merged.page === "number" && merged.page > 1) next.page = merged.page;
        return next;
      },
      replace: true,
    });

  const actions = {
    busyId:
      (show.isPending && show.variables?.id) || (dismiss.isPending && dismiss.variables) || null,
    hide: (id: string, text: string) => {
      setError(null);
      setToHide({ id, text });
    },
    show: (id: string) => {
      setError(null);
      show.mutate({ id, hidden: false }, { onError: (e) => setError(adminErrorMessage(e)) });
    },
    dismiss: (id: string) => {
      setError(null);
      dismiss.mutate(id, { onError: (e) => setError(adminErrorMessage(e)) });
    },
  };

  return (
    <div>
      <AdminPageHeader title={t.title} />
      <SegmentedTabs
        value={tab}
        onChange={(v) =>
          void navigate({ search: v === "all" ? { tab: "all" } : {}, replace: true })
        }
        items={[
          { value: "reports", label: t.tabReports, count: stats?.reports_new },
          { value: "all", label: t.tabAll },
        ]}
      />
      {error ? (
        <p role="alert" className="mb-3 text-[14px] text-destructive">
          {error}
        </p>
      ) : null}
      {tab === "reports" ? (
        <ReportsTab search={search} set={set} actions={actions} />
      ) : (
        <AllTab search={search} set={set} actions={actions} />
      )}
      <HideDialog review={toHide} onClose={() => setToHide(null)} />
    </div>
  );
}

type Actions = {
  busyId: string | null;
  hide: (id: string, text: string) => void;
  show: (id: string) => void;
  dismiss: (id: string) => void;
};
type TabProps = {
  search: Search;
  set: (patch: Partial<Record<keyof Search, string | number | undefined>>) => void;
  actions: Actions;
};

function ReportsTab({ search, set, actions }: TabProps) {
  const page = search.page ?? 1;
  const reports = useAdminReports({
    ...(search.report ? { status: search.report } : {}),
    page,
  });

  return (
    <>
      <FilterBar>
        <SelectField
          label={cols.status}
          value={search.report}
          onChange={(report) => set({ report })}
          allLabel={t.allReports}
          options={REPORT_STATUSES.map((s) => ({ value: s, label: t.reportStatuses[s] }))}
          className="w-full sm:w-52"
        />
      </FilterBar>
      {reports.isPending ? (
        <TableSkeleton />
      ) : reports.isError ? (
        <ErrorBlock onRetry={() => void reports.refetch()} />
      ) : (
        <>
          <div className={cn(table.wrap, reports.isPlaceholderData && "opacity-60")}>
            <table className={table.table}>
              <thead>
                <tr>
                  <th className={table.th}>{cols.review}</th>
                  <th className={table.th}>{cols.reason}</th>
                  <th className={table.th}>{cols.status}</th>
                  <th className={cn(table.th, "text-right")}>{cols.actions}</th>
                </tr>
              </thead>
              <tbody>
                {reports.data.rows.length === 0 ? (
                  <TableMessage colSpan={4}>
                    {search.report === "new" || !search.report
                      ? t.emptyReports
                      : staffTexts.admin.table.empty}
                  </TableMessage>
                ) : (
                  reports.data.rows.map((r) => (
                    <tr key={r.id} className={cn(table.row, r.status !== "new" && "opacity-70")}>
                      <td className={table.td}>
                        <ReviewCell
                          rating={r.review_rating}
                          text={r.review_text}
                          author={r.author_name}
                          tourId={r.tour_id}
                          tour={r.tour_title}
                          date={r.review_created_at}
                          hidden={r.review_status === "hidden"}
                        />
                      </td>
                      <td className={table.td}>
                        <div className="min-w-[180px] max-w-[280px]">
                          <p className="font-semibold text-foreground">
                            {reasons[r.reason] ?? r.reason}
                          </p>
                          {r.comment ? (
                            <p className="text-[13px] text-foreground">«{r.comment}»</p>
                          ) : null}
                          <p
                            className="text-[13px] text-muted-foreground"
                            title={formatDateTime(r.created_at)}
                          >
                            {t.reporter.replace(
                              "{name}",
                              r.reporter_name || r.reporter_email || "—",
                            )}
                            {" · "}
                            {formatDate(r.created_at)}
                          </p>
                        </div>
                      </td>
                      <td className={table.td}>
                        <Tag tone={r.status === "new" ? "warning" : "muted"}>
                          {t.reportStatuses[r.status as ReportStatus] ?? r.status}
                        </Tag>
                      </td>
                      <td className={cn(table.td, "text-right")}>
                        <div className="inline-flex flex-col items-end gap-0.5">
                          <HideOrShow
                            id={r.review_id}
                            text={r.review_text ?? ""}
                            hidden={r.review_status === "hidden"}
                            actions={actions}
                          />
                          {r.status === "new" ? (
                            <button
                              type="button"
                              onClick={() => actions.dismiss(r.id)}
                              disabled={actions.busyId === r.id}
                              className={cn(
                                rowButton,
                                "text-muted-foreground hover:bg-secondary hover:text-foreground",
                              )}
                            >
                              {actions.busyId === r.id ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <X className="h-3.5 w-3.5" />
                              )}
                              {t.dismiss}
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <Pager
            page={page}
            total={reports.data.total}
            pageSize={PAGE_SIZE}
            rows={reports.data.rows.length}
            onPage={(p) => set({ page: p })}
          />
        </>
      )}
    </>
  );
}

function AllTab({ search, set, actions }: TabProps) {
  const page = search.page ?? 1;
  const reviews = useAdminReviews({
    ...(search.status ? { status: search.status } : {}),
    ...(search.q ? { q: search.q } : {}),
    page,
  });

  return (
    <>
      <FilterBar>
        <SearchField
          value={search.q ?? ""}
          onChange={(q) => set({ q })}
          placeholder={t.search}
          className="w-full sm:w-72"
        />
        <SelectField
          label={cols.status}
          value={search.status}
          onChange={(status) => set({ status })}
          allLabel={t.allStatuses}
          options={REVIEW_STATUSES.map((s) => ({ value: s, label: t.reviewStatuses[s] }))}
          className="w-full sm:w-48"
        />
      </FilterBar>
      {reviews.isPending ? (
        <TableSkeleton />
      ) : reviews.isError ? (
        <ErrorBlock onRetry={() => void reviews.refetch()} />
      ) : (
        <>
          <div className={cn(table.wrap, reviews.isPlaceholderData && "opacity-60")}>
            <table className={table.table}>
              <thead>
                <tr>
                  <th className={table.th}>{cols.review}</th>
                  <th className={table.th}>{cols.status}</th>
                  <th className={cn(table.th, "text-right")}>{cols.actions}</th>
                </tr>
              </thead>
              <tbody>
                {reviews.data.rows.length === 0 ? (
                  <TableMessage colSpan={3}>{staffTexts.admin.table.empty}</TableMessage>
                ) : (
                  reviews.data.rows.map((r) => (
                    <tr key={r.id} className={table.row}>
                      <td className={table.td}>
                        <ReviewCell
                          rating={r.rating}
                          text={r.text}
                          author={r.author_name ?? r.author_email}
                          tourId={r.tour_id}
                          tour={r.tour_title}
                          date={r.created_at}
                          hidden={false}
                        />
                      </td>
                      <td className={table.td}>
                        <div className="flex flex-col items-start gap-1">
                          <Tag tone={r.status === "hidden" ? "destructive" : "muted"}>
                            {t.reviewStatuses[r.status as ReviewStatus] ?? r.status}
                          </Tag>
                          {r.reports_new > 0 ? (
                            <Tag tone="warning">
                              {t.reportsCount.replace("{count}", String(r.reports_new))}
                            </Tag>
                          ) : null}
                        </div>
                      </td>
                      <td className={cn(table.td, "text-right")}>
                        <HideOrShow
                          id={r.id}
                          text={r.text ?? ""}
                          hidden={r.status === "hidden"}
                          actions={actions}
                        />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <Pager
            page={page}
            total={reviews.data.total}
            pageSize={PAGE_SIZE}
            rows={reviews.data.rows.length}
            onPage={(p) => set({ page: p })}
          />
        </>
      )}
    </>
  );
}

function ReviewCell({
  rating,
  text,
  author,
  tourId,
  tour,
  date,
  hidden,
}: {
  rating: number;
  text: string | null;
  author: string | null;
  tourId: string;
  tour: string;
  date: string;
  hidden: boolean;
}) {
  return (
    <div className="min-w-[260px] max-w-[560px]">
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-0.5" aria-label={`${rating} / 5`}>
          {[1, 2, 3, 4, 5].map((n) => (
            <Star
              key={n}
              className={cn("h-3.5 w-3.5", n <= rating ? "fill-rating text-rating" : "text-border")}
            />
          ))}
        </span>
        <span className="text-[13px] text-muted-foreground">{formatDate(date)}</span>
        {hidden ? <Tag tone="destructive">{t.reviewHidden}</Tag> : null}
      </div>
      {text ? <p className="mt-1 line-clamp-3 text-foreground">{text}</p> : null}
      <p className="mt-0.5 text-[13px] text-muted-foreground">
        {author || t.anonymous}
        {" · "}
        <Link
          to="/admin/tours/$tourId"
          params={{ tourId }}
          className="hover:text-primary hover:underline"
        >
          {tour}
        </Link>
      </p>
    </div>
  );
}

function HideOrShow({
  id,
  text,
  hidden,
  actions,
}: {
  id: string;
  text: string;
  hidden: boolean;
  actions: Actions;
}) {
  return hidden ? (
    <button
      type="button"
      onClick={() => actions.show(id)}
      disabled={actions.busyId === id}
      className={cn(rowButton, "text-primary hover:bg-secondary")}
    >
      {actions.busyId === id ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
      ) : (
        <Eye className="h-3.5 w-3.5" />
      )}
      {t.show}
    </button>
  ) : (
    <button
      type="button"
      onClick={() => actions.hide(id, text)}
      className={cn(rowButton, "text-destructive hover:bg-destructive/5")}
    >
      <EyeOff className="h-3.5 w-3.5" />
      {t.hide}
    </button>
  );
}

function HideDialog({
  review: open,
  onClose,
}: {
  review: { id: string; text: string } | null;
  onClose: () => void;
}) {
  const hide = useSetReviewHidden();
  const [comment, setComment] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [last, setLast] = useState(open);
  useEffect(() => {
    if (open) {
      setLast(open);
      setComment("");
      setError(null);
    }
  }, [open]);
  const review = open ?? last;

  const confirm = () => {
    if (!review) return;
    setError(null);
    hide.mutate(
      { id: review.id, hidden: true, ...(comment.trim() ? { comment: comment.trim() } : {}) },
      { onSuccess: onClose, onError: (e) => setError(adminErrorMessage(e)) },
    );
  };

  return (
    <AlertDialog open={!!open} onOpenChange={(v) => !v && !hide.isPending && onClose()}>
      <AlertDialogContent className="max-w-[480px] rounded-[16px]">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-[20px]">{t.hideTitle}</AlertDialogTitle>
          <AlertDialogDescription className="text-[15px]">{t.hideText}</AlertDialogDescription>
        </AlertDialogHeader>
        {review?.text ? (
          <p className="line-clamp-4 rounded-[10px] bg-muted px-3 py-2 text-[14px] text-foreground">
            {review.text}
          </p>
        ) : null}
        {error ? <FormAlert>{error}</FormAlert> : null}
        <label className="flex flex-col gap-1.5">
          <span className="text-[14px] font-semibold text-foreground">{t.hideComment}</span>
          <textarea
            rows={2}
            maxLength={500}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            className={cn(dialogField, "resize-y")}
          />
          <span className="text-[13px] text-muted-foreground">{t.hideCommentHint}</span>
        </label>
        <AlertDialogFooter className="gap-2 sm:gap-2">
          <AlertDialogCancel
            disabled={hide.isPending}
            className="h-10 rounded-[10px] px-4 text-[14px] font-semibold"
          >
            {t.cancel}
          </AlertDialogCancel>
          <button
            type="button"
            onClick={confirm}
            disabled={hide.isPending}
            className={cn(
              dialogButton,
              "bg-destructive text-destructive-foreground hover:bg-destructive/90",
            )}
          >
            {hide.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {t.hideConfirm}
          </button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

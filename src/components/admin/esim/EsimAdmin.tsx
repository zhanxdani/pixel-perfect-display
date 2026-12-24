import { AlertTriangle, ExternalLink, Loader2, RefreshCw, Upload, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import {
  AdminPageHeader,
  FilterBar,
  SearchField,
  rowButton,
  table,
  TableMessage,
} from "@/components/admin/AdminUi";
import { ErrorBlock } from "@/components/LoadingBlock";
import { TableSkeleton } from "@/components/Skeletons";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { formatDate } from "@/i18n";
import ru from "@/i18n/ru";
import staffTexts from "@/i18n/staffTexts";
import { errorText } from "@/lib/errors";
import {
  destinationName,
  esimCustomerPrice,
  esimDecimalInput,
  formatUsd,
  kickEsimWorker,
  uploadEsimQr,
  uploadEsimVideo,
  useAdminEsimOrders,
  useAdminEsimOverview,
  useCancelEsim,
  useMarkEsimPaid,
  useMarkEsimRefunded,
  useRefreshEsim,
  useResendEsim,
  useResumeEsim,
  useSaveEsimSettings,
  type AdminEsimFilter,
  type AdminEsimOrder,
  type AdminEsimOverview,
} from "@/lib/esim";
import {
  useAdminEsimLeagueSettings,
  useAdminEsimOrderDiscounts,
  useSetAdminEsimLeagueDiscount,
} from "@/lib/leagueRewards";
import { cn } from "@/lib/utils";

const t = staffTexts.admin.esim;
const ld = staffTexts.leagueDiscounts;
const errorMessage = (e: unknown) => errorText(e) || ru.auth.errors.generic;
const when = (iso: string | null) =>
  iso
    ? formatDate("ru", new Date(iso), {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Asia/Bishkek",
      })
    : "—";

const primary =
  "inline-flex h-11 lg:h-10 items-center justify-center gap-2 rounded-[10px] bg-primary px-4 text-[14px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90 disabled:opacity-60";
const secondary =
  "inline-flex h-11 lg:h-10 items-center justify-center gap-2 rounded-[10px] border border-border bg-card px-4 text-[14px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary disabled:opacity-60";
const field =
  "w-full rounded-[10px] border border-input bg-card px-3 text-[14px] text-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20";

/** /admin/esim (docs/extra.md): payments, orders on hold, refunds, TransitPay's state, settings. */
export function EsimAdminPage() {
  const overview = useAdminEsimOverview();
  // No schedule: while this page is open, the worker runs every 30 s.
  useEffect(() => {
    kickEsimWorker();
    const id = setInterval(kickEsimWorker, 30_000);
    return () => clearInterval(id);
  }, []);
  return (
    <div>
      <AdminPageHeader title={t.title}>
        <a href="/esim" target="_blank" rel="noopener noreferrer" className={secondary}>
          <ExternalLink className="h-4 w-4" />
          {t.openSite}
        </a>
      </AdminPageHeader>
      <p className="mb-5 max-w-3xl text-[14px] text-muted-foreground">{t.hint}</p>
      {overview.isPending ? (
        <TableSkeleton />
      ) : overview.isError ? (
        <ErrorBlock onRetry={() => void overview.refetch()} />
      ) : (
        <div className="flex flex-col gap-6">
          <StatePanel o={overview.data} />
          <Orders />
          <Settings o={overview.data} />
        </div>
      )}
    </div>
  );
}

function Card({
  title,
  children,
  className,
}: {
  title: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "rounded-[12px] border border-border bg-card p-4 shadow-[var(--shadow-card)] md:p-5",
        className,
      )}
    >
      <h2 className="mb-3 text-[16px] font-bold text-foreground">{title}</h2>
      {children}
    </section>
  );
}

function StatePanel({ o }: { o: AdminEsimOverview }) {
  const resume = useResumeEsim();
  const refresh = useRefreshEsim();
  const reasons = t.pausedReasons as Record<string, string>;
  const kinds = t.operationKinds as Record<string, string>;
  return (
    <div className="flex flex-col gap-4">
      {o.paused_reason ? (
        <div
          role="alert"
          className="flex flex-wrap items-start gap-3 rounded-[12px] border border-destructive/40 bg-destructive/10 p-4"
        >
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-destructive" />
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-semibold text-foreground">{t.paused}</p>
            <p className="mt-1 text-[14px] text-foreground">
              {reasons[o.paused_reason] ?? o.paused_reason}
            </p>
            <p className="mt-1 text-[13px] text-muted-foreground">{t.pausedHint}</p>
          </div>
          <button
            type="button"
            className={primary}
            disabled={resume.isPending}
            onClick={() =>
              resume.mutate(undefined, { onError: (e) => toast.error(errorMessage(e)) })
            }
          >
            {t.resume}
          </button>
        </div>
      ) : null}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Card title={t.balance}>
          {o.balance_checked_at ? (
            <>
              <dl className="grid grid-cols-3 gap-3">
                <Amount label={t.available} value={o.available_usd} strong />
                <Amount label={t.reserved} value={o.reserved_usd} />
                <Amount label={t.total} value={o.balance_usd} />
              </dl>
              <p className="mt-3 text-[13px] text-muted-foreground">
                {t.checkedAt.replace("{date}", when(o.balance_checked_at))}
              </p>
            </>
          ) : (
            <p className="text-[14px] text-muted-foreground">{t.notChecked}</p>
          )}
          {o.balance_operations.length ? (
            <details className="mt-3">
              <summary className="cursor-pointer text-[14px] font-semibold text-primary">
                {t.operations}
              </summary>
              <ul className="mt-2 flex flex-col gap-1 text-[13px]">
                {o.balance_operations.map((op) => (
                  <li key={op.id} className="flex justify-between gap-3">
                    <span>{kinds[op.kind] ?? op.kind}</span>
                    <span className="tabular-nums">{formatUsd(op.amount)}</span>
                    <span className="text-muted-foreground">{when(op.created_at)}</span>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </Card>
        <Card title={t.catalog}>
          <p className="text-[14px] text-foreground">
            {t.catalogCount
              .replace("{available}", String(o.packages_available))
              .replace("{listed}", String(o.packages_listed))}
          </p>
          <p className="mt-1 text-[13px] text-muted-foreground">
            {t.syncedAt.replace("{date}", when(o.catalog_synced_at))}
          </p>
          <p className="mt-3 text-[13px] text-foreground">
            {o.last_run_at ? t.lastRun.replace("{date}", when(o.last_run_at)) : t.lastRunNever}
          </p>
          <p className="mt-1 text-[12px] text-muted-foreground">{t.backgroundHint}</p>
          <button
            type="button"
            className={cn(secondary, "mt-4")}
            disabled={refresh.isPending}
            onClick={() =>
              refresh.mutate(undefined, {
                onSuccess: () => toast.success(t.refreshed),
                onError: (e) => toast.error(errorMessage(e)),
              })
            }
          >
            <RefreshCw className="h-4 w-4" />
            {t.refresh}
          </button>
        </Card>
      </div>
    </div>
  );
}

function Amount({
  label,
  value,
  strong,
}: {
  label: string;
  value: number | null;
  strong?: boolean;
}) {
  return (
    <div>
      <dt className="text-[12px] uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd
        className={cn(
          "tabular-nums text-foreground",
          strong ? "text-[22px] font-bold" : "text-[16px] font-semibold",
        )}
      >
        {value === null ? "—" : formatUsd(value)}
      </dd>
    </div>
  );
}

const FILTERS: AdminEsimFilter[] = ["action", "active", "done", "all"];

type Pending = { kind: "paid" | "refunded" | "cancel"; order: AdminEsimOrder } | null;

function Orders() {
  const [filter, setFilter] = useState<AdminEsimFilter>("action");
  const [search, setSearch] = useState("");
  const orders = useAdminEsimOrders(filter, search);
  // «−5% · Золото» of the league (docs/xp.md, «Награды»).
  const discounts = useAdminEsimOrderDiscounts((orders.data?.orders ?? []).map((o) => o.id)).data;
  const resend = useResendEsim();
  const [pending, setPending] = useState<Pending>(null);

  return (
    <section>
      <FilterBar>
        <div
          role="tablist"
          aria-label={t.title}
          className="flex flex-wrap gap-1 rounded-[10px] border border-border bg-card p-1"
        >
          {FILTERS.map((f) => (
            <button
              key={f}
              type="button"
              role="tab"
              aria-selected={filter === f}
              onClick={() => setFilter(f)}
              className={cn(
                "h-8 rounded-[8px] px-3 text-[13px] font-semibold transition-colors duration-150",
                filter === f
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:bg-secondary",
              )}
            >
              {t.filters[f]}
            </button>
          ))}
        </div>
        <SearchField
          value={search}
          onChange={setSearch}
          placeholder={t.search}
          className="w-full sm:w-72"
        />
      </FilterBar>
      {orders.isPending ? (
        <TableSkeleton />
      ) : orders.isError ? (
        <ErrorBlock onRetry={() => void orders.refetch()} />
      ) : (
        <div className={table.wrap}>
          <table className={table.table}>
            <thead>
              <tr>
                <th className={table.th}>{t.columns.number}</th>
                <th className={cn(table.th, "hidden md:table-cell")}>{t.columns.date}</th>
                <th className={table.th}>{t.columns.buyer}</th>
                <th className={table.th}>{t.columns.package}</th>
                <th className={table.th}>{t.columns.price}</th>
                <th className={table.th}>{t.columns.status}</th>
                <th className={table.th}>
                  <span className="sr-only">{t.columns.actions}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {orders.data.orders.length === 0 ? (
                <TableMessage colSpan={7}>{t.empty}</TableMessage>
              ) : (
                orders.data.orders.map((o) => (
                  <tr key={o.id} className={table.row}>
                    <td className={cn(table.td, "font-semibold tabular-nums")}>{o.number}</td>
                    <td className={cn(table.td, "hidden whitespace-nowrap md:table-cell")}>
                      {when(o.created_at)}
                    </td>
                    <td className={cn(table.td, "max-w-[220px] truncate")}>{o.email ?? "—"}</td>
                    <td className={table.td}>
                      {destinationName("ru", o.package.destination_code)}
                      <span className="block text-[12px] text-muted-foreground">
                        {o.package.name}
                      </span>
                    </td>
                    <td className={cn(table.td, "whitespace-nowrap tabular-nums")}>
                      {formatUsd(o.price_usd)}
                      {discounts?.[o.id] ? (
                        <span
                          data-testid="esim-order-league"
                          className="block text-[12px] font-semibold text-primary"
                          title={`${ld.esimSwitch}: ${formatUsd(discounts[o.id]!.price_list_usd)} → ${formatUsd(o.price_usd)}`}
                        >
                          {ru.xp.rewards.esimDiscount
                            .replace("{percent}", String(discounts[o.id]!.percent))
                            .replace("{league}", ru.xp.leagues[discounts[o.id]!.league])}
                        </span>
                      ) : null}
                      <span className="block text-[12px] text-muted-foreground">
                        {formatUsd(o.cost_usd)}
                      </span>
                    </td>
                    <td className={cn(table.td, "min-w-[200px]")}>
                      <StatusCell o={o} />
                    </td>
                    <td className={cn(table.td, "whitespace-nowrap")}>
                      <div className="flex flex-wrap gap-1">
                        {o.status === "awaiting_payment" ? (
                          <>
                            <button
                              type="button"
                              className={cn(rowButton, "bg-primary text-primary-foreground")}
                              onClick={() => setPending({ kind: "paid", order: o })}
                            >
                              {t.markPaid}
                            </button>
                            <button
                              type="button"
                              className={cn(rowButton, "hover:bg-secondary")}
                              onClick={() => setPending({ kind: "cancel", order: o })}
                            >
                              {t.cancel}
                            </button>
                          </>
                        ) : null}
                        {o.status === "on_hold" ? (
                          <>
                            <button
                              type="button"
                              className={cn(rowButton, "bg-primary text-primary-foreground")}
                              disabled={resend.isPending}
                              onClick={() =>
                                resend.mutate(o.id, {
                                  onError: (e) => toast.error(errorMessage(e)),
                                })
                              }
                            >
                              {t.resend}
                            </button>
                            {o.hold_reason !== "idempotency_conflict" ? (
                              <button
                                type="button"
                                className={cn(rowButton, "hover:bg-secondary")}
                                onClick={() => setPending({ kind: "cancel", order: o })}
                              >
                                {t.cancelRefund}
                              </button>
                            ) : null}
                          </>
                        ) : null}
                        {o.status === "paid" && o.send_attempts === 0 && !o.uncertain ? (
                          <button
                            type="button"
                            className={cn(rowButton, "hover:bg-secondary")}
                            onClick={() => setPending({ kind: "cancel", order: o })}
                          >
                            {t.cancelRefund}
                          </button>
                        ) : null}
                        {o.status === "failed" ? (
                          <button
                            type="button"
                            className={cn(rowButton, "bg-primary text-primary-foreground")}
                            onClick={() => setPending({ kind: "refunded", order: o })}
                          >
                            {t.markRefunded}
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
      )}
      <ActionDialog pending={pending} onClose={() => setPending(null)} />
    </section>
  );
}

function StatusCell({ o }: { o: AdminEsimOrder }) {
  const holds = t.holdReasons as Record<string, string>;
  const failures = t.failureReasons as Record<string, string>;
  const note =
    o.status === "on_hold"
      ? (holds[o.hold_reason ?? ""] ?? o.hold_reason)
      : o.status === "failed" || o.status === "refunded"
        ? (failures[o.failure_reason ?? ""] ?? o.failure_reason)
        : o.status === "sent" && o.tp_status === "NeedsReview"
          ? t.review
          : o.status === "paid" && o.uncertain
            ? t.uncertain
            : null;
  const tone =
    o.status === "awaiting_payment" || o.status === "on_hold" || o.status === "failed"
      ? "bg-warning/15 text-warning"
      : o.status === "issued"
        ? "bg-primary/10 text-primary"
        : "bg-secondary text-muted-foreground";
  const memo = o.status === "failed" || o.status === "refunded" ? o.refund_note : o.payment_note;
  return (
    <div>
      <span
        className={cn("inline-flex rounded-full px-2.5 py-0.5 text-[12px] font-semibold", tone)}
      >
        {t.statuses[o.status]}
      </span>
      {note ? <p className="mt-1 text-[12px] text-foreground">{note}</p> : null}
      {o.last_error && o.status !== "on_hold" ? (
        <p className="mt-1 text-[12px] text-muted-foreground">{o.last_error}</p>
      ) : null}
      {memo ? (
        <p className="mt-1 text-[12px] text-muted-foreground">{t.note.replace("{text}", memo)}</p>
      ) : null}
    </div>
  );
}

function ActionDialog({ pending, onClose }: { pending: Pending; onClose: () => void }) {
  const markPaid = useMarkEsimPaid();
  const cancel = useCancelEsim();
  const refunded = useMarkEsimRefunded();
  const [note, setNote] = useState("");
  useEffect(() => setNote(""), [pending]);
  if (!pending) return null;
  const n = String(pending.order.number);
  const title =
    pending.kind === "paid"
      ? t.markPaidTitle.replace("{n}", n)
      : pending.kind === "refunded"
        ? t.refundTitle.replace("{n}", n)
        : `${pending.order.status === "awaiting_payment" ? t.cancel : t.cancelRefund} №${n}`;
  const mutation =
    pending.kind === "paid" ? markPaid : pending.kind === "refunded" ? refunded : cancel;
  const submit = () =>
    mutation.mutate(
      { id: pending.order.id, note },
      { onSuccess: onClose, onError: (e) => toast.error(errorMessage(e)) },
    );

  return (
    <Dialog open onOpenChange={(open) => (open ? null : onClose())}>
      <DialogContent className="max-w-[440px] rounded-[16px]">
        <DialogHeader>
          <DialogTitle className="text-[18px]">{title}</DialogTitle>
          <DialogDescription className="text-[14px]">
            {pending.order.email} · {pending.order.package.name} ·{" "}
            {formatUsd(pending.order.price_usd)}
          </DialogDescription>
        </DialogHeader>
        {pending.kind === "paid" ? (
          <p className="text-[14px] text-foreground">{t.markPaidText}</p>
        ) : null}
        <label className="block">
          <span className="text-[13px] font-semibold text-foreground">
            {pending.kind === "paid" ? t.paymentNote : t.refundNote}
          </span>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={500}
            rows={2}
            className={cn(field, "mt-1 py-2")}
          />
        </label>
        <div className="flex justify-end gap-2">
          <button type="button" className={secondary} onClick={onClose}>
            {t.close}
          </button>
          <button type="button" className={primary} disabled={mutation.isPending} onClick={submit}>
            {mutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {t.confirm}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Settings({ o }: { o: AdminEsimOverview }) {
  const save = useSaveEsimSettings();
  const initial = () => ({
    sales_enabled: o.sales_enabled,
    markup_percent: String(o.markup_percent),
    low_balance_usd: String(o.low_balance_usd),
    alert_emails: o.alert_emails.join(", "),
    payment_instructions_ru: o.payment_instructions_ru ?? "",
    payment_instructions_en: o.payment_instructions_en ?? "",
    payment_instructions_ky: o.payment_instructions_ky ?? "",
    payment_qr_url: o.payment_qr_url ?? "",
    install_video_url: o.install_video_url ?? "",
  });
  const [form, setForm] = useState(initial);
  const [uploading, setUploading] = useState(false);
  const [videoProgress, setVideoProgress] = useState<number | null>(null);
  const set = <K extends keyof ReturnType<typeof initial>>(
    k: K,
    v: ReturnType<typeof initial>[K],
  ) => setForm((f) => ({ ...f, [k]: v }));

  const onQr = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      set("payment_qr_url", await uploadEsimQr(file));
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setUploading(false);
    }
  };

  const onVideo = async (file: File | undefined) => {
    if (!file) return;
    if (file.type !== "video/mp4" || file.size > 15 * 1024 * 1024) {
      toast.error(t.videoFileError);
      return;
    }
    setVideoProgress(0);
    try {
      set("install_video_url", await uploadEsimVideo(file, setVideoProgress));
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setVideoProgress(null);
    }
  };

  const submit = () =>
    save.mutate(
      {
        ...form,
        alert_emails: form.alert_emails
          .split(/[,\s;]+/)
          .map((e) => e.trim())
          .filter(Boolean),
      },
      { onSuccess: () => toast.success(t.saved), onError: (e) => toast.error(errorMessage(e)) },
    );

  return (
    <Card title={t.settings}>
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="flex flex-col gap-4">
          <label className="flex items-start gap-3">
            <Switch
              checked={form.sales_enabled}
              onCheckedChange={(v) => set("sales_enabled", v)}
              aria-label={t.salesEnabled}
            />
            <span>
              <span className="block text-[14px] font-semibold text-foreground">
                {t.salesEnabled}
              </span>
              <span className="block text-[13px] text-muted-foreground">{t.salesHint}</span>
            </span>
          </label>
          <LeagueDiscountSwitch />
          <label className="block">
            <span className="text-[13px] font-semibold text-foreground">{t.markup}</span>
            <input
              inputMode="decimal"
              value={form.markup_percent}
              onChange={(e) => set("markup_percent", e.target.value)}
              className={cn(field, "mt-1 h-10")}
            />
            <span className="mt-1 block text-[12px] text-muted-foreground">{t.markupHint}</span>
            <MarkupExample markup={form.markup_percent} />
          </label>
          <label className="block">
            <span className="text-[13px] font-semibold text-foreground">{t.lowBalance}</span>
            <input
              inputMode="decimal"
              value={form.low_balance_usd}
              onChange={(e) => set("low_balance_usd", e.target.value)}
              className={cn(field, "mt-1 h-10")}
            />
            <span className="mt-1 block text-[12px] text-muted-foreground">{t.lowBalanceHint}</span>
          </label>
          <label className="block">
            <span className="text-[13px] font-semibold text-foreground">{t.alertEmails}</span>
            <input
              value={form.alert_emails}
              onChange={(e) => set("alert_emails", e.target.value)}
              className={cn(field, "mt-1 h-10")}
            />
            <span className="mt-1 block text-[12px] text-muted-foreground">
              {t.alertEmailsHint.replace("{list}", o.admin_emails.join(", ") || "—")}
            </span>
          </label>
        </div>
        <div className="flex flex-col gap-4">
          {(
            [
              ["payment_instructions_ru", t.payRu],
              ["payment_instructions_en", t.payEn],
              ["payment_instructions_ky", t.payKy],
            ] as const
          ).map(([k, label]) => (
            <label key={k} className="block">
              <span className="text-[13px] font-semibold text-foreground">{label}</span>
              <textarea
                value={form[k]}
                onChange={(e) => set(k, e.target.value)}
                maxLength={2000}
                rows={3}
                className={cn(field, "mt-1 py-2")}
              />
            </label>
          ))}
          <p className="-mt-2 text-[12px] text-muted-foreground">{t.payHint}</p>
          <div>
            <span className="text-[13px] font-semibold text-foreground">{t.qr}</span>
            <div className="mt-2 flex items-center gap-3">
              {form.payment_qr_url ? (
                <img
                  src={form.payment_qr_url}
                  alt={t.qr}
                  className="h-24 w-24 rounded-[8px] border border-border bg-white object-contain p-1"
                />
              ) : null}
              <label className={cn(secondary, "cursor-pointer")}>
                {uploading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Upload className="h-4 w-4" />
                )}
                {t.qrUpload}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="sr-only"
                  onChange={(e) => void onQr(e.target.files?.[0])}
                />
              </label>
              {form.payment_qr_url ? (
                <button
                  type="button"
                  className={secondary}
                  onClick={() => set("payment_qr_url", "")}
                >
                  <X className="h-4 w-4" />
                  {t.qrRemove}
                </button>
              ) : null}
            </div>
          </div>
          <div>
            <label className="block">
              <span className="text-[13px] font-semibold text-foreground">{t.video}</span>
              <input
                value={form.install_video_url}
                onChange={(e) => set("install_video_url", e.target.value)}
                placeholder="https://youtu.be/…"
                className={cn(field, "mt-1 h-10")}
              />
            </label>
            <span className="mt-1 block text-[12px] text-muted-foreground">{t.videoHint}</span>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <label className={cn(secondary, "cursor-pointer")}>
                {videoProgress !== null ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Upload className="h-4 w-4" />
                )}
                {videoProgress !== null ? `${videoProgress}%` : t.videoUpload}
                <input
                  type="file"
                  accept="video/mp4"
                  className="sr-only"
                  disabled={videoProgress !== null}
                  onChange={(e) => void onVideo(e.target.files?.[0])}
                />
              </label>
              {form.install_video_url ? (
                <button
                  type="button"
                  className={secondary}
                  onClick={() => set("install_video_url", "")}
                >
                  <X className="h-4 w-4" />
                  {t.qrRemove}
                </button>
              ) : null}
            </div>
          </div>
        </div>
      </div>
      <div className="mt-5 flex justify-end">
        <button
          type="button"
          className={primary}
          disabled={save.isPending || uploading || videoProgress !== null}
          onClick={submit}
        >
          {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          {t.save}
        </button>
      </div>
    </Card>
  );
}

/** «Например: $10.00 у TransitPay → $14.00 на сайте» for the markup typed in the form. */
/** The eSIM discount of the league (docs/xp.md, «Награды»): saved at once, on its own. */
function LeagueDiscountSwitch() {
  const settings = useAdminEsimLeagueSettings();
  const set = useSetAdminEsimLeagueDiscount();
  if (!settings.data) return null;
  const list = settings.data.leagues
    .filter((l) => l.percent > 0)
    .map((l) => `${l.names["ru"] ?? ru.xp.leagues[l.code]} −${l.percent}%`)
    .join(", ");
  return (
    <label className="flex items-start gap-3">
      <Switch
        data-testid="esim-league-switch"
        checked={settings.data.enabled}
        disabled={set.isPending}
        onCheckedChange={(v) =>
          set.mutate(v, {
            onSuccess: () => toast.success(v ? ld.esimOn : ld.esimOff),
            onError: (e) => toast.error(errorMessage(e)),
          })
        }
        aria-label={ld.esimSwitch}
      />
      <span>
        <span className="block text-[14px] font-semibold text-foreground">{ld.esimSwitch}</span>
        <span className="block text-[13px] text-muted-foreground">
          {ld.esimSwitchHint.replace("{list}", list)}
        </span>
      </span>
    </label>
  );
}

function MarkupExample({ markup }: { markup: string }) {
  const percent = Number(esimDecimalInput(markup));
  if (!markup.trim() || !Number.isFinite(percent) || percent < 0 || percent > 500) return null;
  const cost = 10;
  return (
    <span
      data-testid="esim-markup-example"
      className="mt-1 block text-[12px] font-semibold text-foreground tabular-nums"
    >
      {t.markupExample
        .replace("{cost}", formatUsd(cost))
        .replace("{price}", formatUsd(esimCustomerPrice(cost, percent)))}
    </span>
  );
}

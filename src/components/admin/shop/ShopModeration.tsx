import { Link } from "@tanstack/react-router";
import { ArrowRight, Check, Eye, EyeOff, FileText, Loader2, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { dialogButton, dialogField, Tag } from "@/components/admin/AdminUi";
import { WhatsAppLogo } from "@/components/auth/WhatsAppSignIn";
import { ErrorBlock } from "@/components/LoadingBlock";
import { Stars } from "@/components/organizer/ReviewCard";
import { TableSkeleton } from "@/components/Skeletons";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import ru from "@/i18n/ru";
import { formatDateTime } from "@/lib/admin";
import { formatWa, waLink } from "@/lib/contactLinks";
import { errorText } from "@/lib/errors";
import {
  removeShopDocuments,
  shopDocumentLink,
  useDismissShopReviewReport,
  useReviewShopApplication,
  useReviewShopItem,
  useSetShopReviewHidden,
  useStaffShopApplications,
  useStaffShopModeration,
  useStaffShopReviewReports,
  type AdminShopItem,
  type ShopApplicationStatus,
  type ShopItemEdit,
  type ShopReportStatus,
  type StaffShopApplication,
  type StaffShopModerationItem,
  type StaffShopReviewReport,
} from "@/lib/shop";
import { cn } from "@/lib/utils";

/*
 * /admin/shop, the shop mode (docs/shop.md, «Режим магазина»): «Продавцы:
 * заявки» — who wants to sell, with the document (a signed link; a rejected
 * application loses its file) — and «Модерация товаров»: new things of shops
 * and the changes of published ones, «было / стало». Administrators and
 * moderators do the same here.
 */

const t = ru.admin.shop;
const message = (e: unknown) => errorText(e) || ru.auth.errors.generic;
const n = (v: number) => new Intl.NumberFormat("ru-RU").format(v);

export const pill =
  "h-9 rounded-full border px-3.5 text-[14px] font-semibold transition-colors duration-150";
export const empty =
  "rounded-[12px] border border-dashed border-border bg-card px-5 py-10 text-center text-[14px] text-muted-foreground";
export const card = "rounded-[12px] border border-border bg-card p-4 shadow-[var(--shadow-card)]";
export const primary = `${dialogButton} bg-primary text-primary-foreground hover:bg-primary/90`;
export const danger = `${dialogButton} border border-border bg-card text-destructive hover:bg-destructive/10`;

/** Where a thing stands: for the lists of the staff and of «Мой магазин». */
export function ItemStatusTag({
  item,
  className,
}: {
  item: Pick<AdminShopItem, "status" | "edit_status" | "is_active">;
  className?: string;
}) {
  const s = t.itemStatus;
  const status = item.status ?? "published";
  const tags: ReactNode[] = [];
  if (status === "draft") tags.push(<Tag key="s">{s.draft}</Tag>);
  else if (status === "pending")
    tags.push(
      <Tag key="s" tone="warning">
        {s.pending}
      </Tag>,
    );
  else if (status === "rejected")
    tags.push(
      <Tag key="s" tone="destructive">
        {s.rejected}
      </Tag>,
    );
  else if (!item.is_active) tags.push(<Tag key="s">{s.hidden}</Tag>);
  if (item.edit_status === "pending")
    tags.push(
      <Tag key="e" tone="warning">
        {s.editPending}
      </Tag>,
    );
  if (item.edit_status === "rejected")
    tags.push(
      <Tag key="e" tone="destructive">
        {s.editRejected}
      </Tag>,
    );
  if (tags.length === 0) return null;
  return (
    <span data-testid="shop-item-status" className={cn("flex flex-wrap gap-1.5", className)}>
      {tags}
    </span>
  );
}

/** «Одобрить» or «Отклонить» with a reason (needed for a rejection). */
export function DecisionDialog({
  open,
  approve,
  title,
  text,
  hint,
  pending,
  error,
  onConfirm,
  onClose,
}: {
  open: boolean;
  approve: boolean;
  title: string;
  text: string;
  /** Who sees the reason (the shop's seller unless said). */
  hint?: string;
  pending: boolean;
  error: string | null;
  onConfirm: (reason: string) => void;
  onClose: () => void;
}) {
  const d = t.decision;
  const [reason, setReason] = useState("");
  const [missing, setMissing] = useState(false);
  const wasOpen = useRef(false);
  if (open && !wasOpen.current) {
    wasOpen.current = true;
    if (reason) setReason("");
    if (missing) setMissing(false);
  }
  if (!open && wasOpen.current) wasOpen.current = false;

  const confirm = () => {
    if (!approve && !reason.trim()) {
      setMissing(true);
      return;
    }
    onConfirm(reason.trim());
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && !pending && onClose()}>
      <DialogContent className="max-w-[480px] rounded-[16px]">
        <DialogHeader>
          <DialogTitle className="text-[20px]">{title}</DialogTitle>
          <DialogDescription className="text-[14px]">{text}</DialogDescription>
        </DialogHeader>
        {approve ? null : (
          <div className="flex flex-col gap-1.5">
            <label htmlFor="shop-reason" className="text-[14px] font-semibold text-foreground">
              {d.reason}
            </label>
            <textarea
              id="shop-reason"
              rows={3}
              maxLength={500}
              value={reason}
              placeholder={d.reasonPlaceholder}
              aria-invalid={missing}
              onChange={(e) => {
                setReason(e.target.value);
                setMissing(false);
              }}
              className={cn(dialogField, "resize-y")}
            />
            <p className="text-[13px] text-muted-foreground">{hint ?? d.reasonHint}</p>
          </div>
        )}
        {missing || error ? (
          <p role="alert" className="text-[13px] text-destructive">
            {missing ? d.reasonRequired : error}
          </p>
        ) : null}
        <DialogFooter className="gap-2 sm:gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={pending}
            className={cn(
              dialogButton,
              "border border-border bg-card text-foreground hover:bg-secondary",
            )}
          >
            {t.cancel}
          </button>
          <button
            type="button"
            onClick={confirm}
            disabled={pending}
            className={cn(
              dialogButton,
              approve
                ? "bg-primary text-primary-foreground hover:bg-primary/90"
                : "bg-destructive text-destructive-foreground hover:bg-destructive/90",
            )}
          >
            {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {approve ? d.approve : d.reject}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ---------------- Sellers' applications ---------------- */

type ApplicationFilter = ShopApplicationStatus | "all";

export function ApplicationsTab({
  status,
  onStatus,
}: {
  status: ApplicationFilter;
  onStatus: (status: ApplicationFilter) => void;
}) {
  const a = t.applications;
  const list = useStaffShopApplications(status);
  const review = useReviewShopApplication();
  const [deciding, setDeciding] = useState<{ row: StaffShopApplication; approve: boolean } | null>(
    null,
  );
  const [last, setLast] = useState(deciding);
  if (deciding && deciding !== last) setLast(deciding);
  const shown = deciding ?? last;
  const [error, setError] = useState<string | null>(null);

  // A rejected application's document must not stay: a removal that failed
  // (the network, a closed tab) is finished whenever the list is opened.
  const swept = useRef(new Set<string>());
  const refetch = list.refetch;
  useEffect(() => {
    const left = (list.data ?? []).filter(
      (x) =>
        x.status === "rejected" && x.document_exists && x.document_path && !swept.current.has(x.id),
    );
    if (left.length === 0) return;
    for (const x of left) swept.current.add(x.id);
    void removeShopDocuments(left.map((x) => x.document_path)).then(() => refetch());
  }, [list.data, refetch]);

  const confirm = (reason: string) => {
    if (!deciding) return;
    setError(null);
    const { row, approve } = deciding;
    review.mutate(
      { id: row.id, approve, ...(reason ? { reason } : {}) },
      {
        onSuccess: () => {
          toast.success((approve ? a.approved : a.rejected).replace("{name}", row.name));
          setDeciding(null);
        },
        onError: (e) => setError(message(e)),
      },
    );
  };

  return (
    <div>
      <div role="group" aria-label={a.filtersLabel} className="mb-4 flex flex-wrap gap-1.5">
        {(["new", "approved", "rejected", "all"] as const).map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={status === s}
            onClick={() => onStatus(s)}
            className={cn(
              pill,
              status === s
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card text-foreground hover:bg-secondary",
            )}
          >
            {a.filters[s]}
          </button>
        ))}
      </div>

      {list.isPending ? (
        <TableSkeleton />
      ) : list.isError ? (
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
  row: StaffShopApplication;
  onDecide: (approve: boolean) => void;
}) {
  const a = t.applications;
  return (
    <article data-testid="admin-shop-application" className={card}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[16px] font-semibold text-foreground">{x.name}</h2>
          <p className="mt-0.5 text-[14px] text-muted-foreground">
            {ru.shop.sellers.kind[x.kind]} · {x.city}
          </p>
        </div>
        <Tag
          tone={
            x.status === "new" ? "warning" : x.status === "approved" ? "success" : "destructive"
          }
        >
          {a.status[x.status]}
        </Tag>
      </div>

      <dl className="mt-3 grid gap-x-6 gap-y-2 text-[14px] sm:grid-cols-2">
        <Fact label={a.applicant}>
          {x.applicant_name ?? "—"}
          {x.username ? (
            <>
              {" · "}
              <Link
                to="/u/$username"
                params={{ username: x.username }}
                target="_blank"
                className="font-medium text-primary hover:underline"
              >
                @{x.username}
              </Link>
            </>
          ) : x.account ? (
            ` · ${x.account}`
          ) : null}
        </Fact>
        <Fact label="WhatsApp">
          <a
            href={waLink(x.whatsapp)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 font-medium text-primary hover:underline"
          >
            <WhatsAppLogo className="h-4 w-4" />
            {formatWa(x.whatsapp)}
          </a>
        </Fact>
        <Fact label={a.address}>{x.address}</Fact>
        <Fact label={a.hours}>{x.hours}</Fact>
      </dl>
      <p className="mt-3 whitespace-pre-line rounded-[10px] bg-muted/60 px-3 py-2 text-[14px] text-foreground">
        {x.about}
      </p>

      <div className="mt-3 flex flex-wrap items-center gap-3">
        {x.document_path && x.document_exists ? (
          <DocumentButton path={x.document_path} />
        ) : (
          <span className="text-[13px] text-muted-foreground">{a.noDocument}</span>
        )}
        <span className="text-[13px] text-muted-foreground">
          {a.sentAt.replace("{date}", formatDateTime(x.created_at))}
        </span>
      </div>

      {x.status === "rejected" && x.reject_reason ? (
        <p className="mt-2 text-[14px] text-foreground">
          <span className="font-semibold">{a.reason}:</span> {x.reject_reason}
        </p>
      ) : null}
      {x.status !== "new" ? (
        <p className="mt-2 text-[13px] text-muted-foreground">
          {a.reviewedBy
            .replace("{name}", x.reviewer ?? "—")
            .replace("{date}", x.reviewed_at ? formatDateTime(x.reviewed_at) : "—")}
          {x.status === "approved" && x.seller_slug ? (
            <>
              {" · "}
              <a
                href={`/shop/sellers/${x.seller_slug}`}
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-primary hover:underline"
              >
                {a.openShop}
              </a>
            </>
          ) : null}
        </p>
      ) : (
        <div className="mt-3 flex flex-wrap gap-2 border-t border-border pt-3">
          <button type="button" onClick={() => onDecide(true)} className={primary}>
            <Check className="h-4 w-4" />
            {t.decision.approve}
          </button>
          <button type="button" onClick={() => onDecide(false)} className={danger}>
            <X className="h-4 w-4" />
            {t.decision.reject}
          </button>
        </div>
      )}
    </article>
  );
}

export function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[13px] text-muted-foreground">{label}</dt>
      <dd className="break-words text-foreground">{children}</dd>
    </div>
  );
}

/** Opens the document by a signed link (the bucket is private) in a new tab. */
function DocumentButton({ path }: { path: string }) {
  const a = t.applications;
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const open = async () => {
    setBusy(true);
    setFailed(false);
    // Opened right away (a tab opened after an await is blocked as a popup).
    const tab = window.open("", "_blank");
    try {
      const url = await shopDocumentLink(path);
      if (tab) tab.location.href = url;
      else window.location.href = url;
    } catch {
      tab?.close();
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <span className="flex flex-col gap-1">
      <button
        type="button"
        onClick={() => void open()}
        disabled={busy}
        data-testid="shop-application-document"
        className="inline-flex h-11 lg:h-10 items-center gap-2 rounded-[10px] border border-border bg-background px-3 text-[14px] font-medium text-foreground transition-colors duration-150 hover:bg-secondary disabled:opacity-60"
      >
        {busy ? (
          <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
        ) : (
          <FileText className="h-4 w-4 shrink-0 text-primary" />
        )}
        {a.document}
      </button>
      {failed ? <span className="text-[12px] text-destructive">{a.documentFailed}</span> : null}
    </span>
  );
}

/* ---------------- Moderation of things ---------------- */

export function ModerationTab() {
  const m = t.moderation;
  const list = useStaffShopModeration();
  const review = useReviewShopItem();
  const [deciding, setDeciding] = useState<{
    row: StaffShopModerationItem;
    approve: boolean;
  } | null>(null);
  const [last, setLast] = useState(deciding);
  if (deciding && deciding !== last) setLast(deciding);
  const shown = deciding ?? last;
  const [error, setError] = useState<string | null>(null);
  const isEdit = shown?.row.status === "published";

  const confirm = (reason: string) => {
    if (!deciding) return;
    setError(null);
    const { row, approve } = deciding;
    review.mutate(
      { id: row.id, approve, seen: row.updated_at, ...(reason ? { reason } : {}) },
      {
        onSuccess: () => {
          toast.success((approve ? m.approved : m.rejected).replace("{name}", row.title_ru));
          setDeciding(null);
        },
        onError: (e) => {
          // The shop changed the thing meanwhile: the fresh one is shown.
          void list.refetch();
          setError(message(e));
        },
      },
    );
  };

  return (
    <div>
      <p className="mb-4 max-w-3xl text-[14px] text-muted-foreground">{m.hint}</p>
      {list.isPending ? (
        <TableSkeleton />
      ) : list.isError ? (
        <ErrorBlock onRetry={() => void list.refetch()} />
      ) : list.data.length === 0 ? (
        <p className={empty}>{m.empty}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {list.data.map((x) => (
            <li key={x.id}>
              <ModerationCard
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
        title={(shown?.approve
          ? isEdit
            ? m.approveEditTitle
            : m.approveTitle
          : isEdit
            ? m.rejectEditTitle
            : m.rejectTitle
        ).replace("{name}", shown?.row.title_ru ?? "")}
        text={
          shown?.approve
            ? isEdit
              ? m.approveEditText
              : m.approveText
            : isEdit
              ? m.rejectEditText
              : m.rejectText
        }
        pending={review.isPending}
        error={error}
        onConfirm={confirm}
        onClose={() => setDeciding(null)}
      />
    </div>
  );
}

const TEXT_FIELDS = [
  "title_ru",
  "title_en",
  "title_ky",
  "description_ru",
  "description_en",
  "description_ky",
] as const;

function ModerationCard({
  row: x,
  onDecide,
}: {
  row: StaffShopModerationItem;
  onDecide: (approve: boolean) => void;
}) {
  const m = t.moderation;
  const edit: ShopItemEdit | null = x.status === "published" ? (x.pending_edit ?? null) : null;
  return (
    <article data-testid="admin-shop-moderation" className={card}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[16px] font-semibold text-foreground">{x.title_ru}</h2>
          <p className="mt-0.5 text-[14px] text-muted-foreground">
            {x.seller_name}
            {x.seller_username ? ` · @${x.seller_username}` : ""} · {x.category_name}
          </p>
        </div>
        <Tag tone="warning">{edit ? m.kindEdit : m.kindNew}</Tag>
      </div>

      {edit ? <EditDiff item={x} edit={edit} /> : <NewItem item={x} />}

      <p className="mt-3 text-[13px] text-muted-foreground">
        {m.sentAt.replace("{date}", x.submitted_at ? formatDateTime(x.submitted_at) : "—")}
        {edit ? (
          <>
            {" · "}
            <a
              href={`/shop/${x.seller_slug}/${x.slug}`}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-primary hover:underline"
            >
              {m.openOnSite}
            </a>
          </>
        ) : null}
      </p>
      <div className="mt-3 flex flex-wrap gap-2 border-t border-border pt-3">
        <button type="button" onClick={() => onDecide(true)} className={primary}>
          <Check className="h-4 w-4" />
          {t.decision.approve}
        </button>
        <button type="button" onClick={() => onDecide(false)} className={danger}>
          <X className="h-4 w-4" />
          {t.decision.reject}
        </button>
      </div>
    </article>
  );
}

export function Photos({ urls }: { urls: readonly string[] }) {
  if (urls.length === 0)
    return <span className="text-[14px] text-muted-foreground">{t.moderation.noPhotos}</span>;
  return (
    <ul className="flex flex-wrap gap-2">
      {urls.map((url) => (
        <li key={url}>
          <a href={url} target="_blank" rel="noopener noreferrer">
            <img
              src={url}
              alt=""
              loading="lazy"
              className="h-20 w-24 rounded-[10px] border border-border object-cover"
            />
          </a>
        </li>
      ))}
    </ul>
  );
}

/** A new thing: everything a traveller would see. */
function NewItem({ item: x }: { item: StaffShopModerationItem }) {
  const m = t.moderation;
  const prices = [
    x.rent_price_day != null ? t.items.rent.replace("{price}", n(x.rent_price_day)) : null,
    x.rent_deposit != null ? m.deposit.replace("{price}", n(x.rent_deposit)) : null,
    x.rent_price_day != null && x.rent_min_days > 1
      ? m.minDays.replace("{n}", String(x.rent_min_days))
      : null,
    x.sale_price != null ? t.items.sale.replace("{price}", n(x.sale_price)) : null,
  ].filter(Boolean);
  return (
    <div className="mt-3 flex flex-col gap-3 text-[14px]">
      <Photos urls={x.photos} />
      <p className="font-semibold text-foreground">{prices.join(" · ")}</p>
      <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
        {TEXT_FIELDS.map((key) =>
          x[key] ? (
            <Fact key={key} label={m.fields[key]}>
              <span className="whitespace-pre-line">{x[key]}</span>
            </Fact>
          ) : null,
        )}
        {x.sizes.length ? <Fact label={m.fields.sizes}>{x.sizes.join(", ")}</Fact> : null}
        {x.quantity != null ? <Fact label={m.fields.quantity}>{x.quantity}</Fact> : null}
        {x.match_words.length ? (
          <Fact label={m.fields.match_words}>{x.match_words.join(", ")}</Fact>
        ) : null}
        {x.pack_items.length ? (
          <Fact label={m.fields.pack_items}>{x.pack_items.join(", ")}</Fact>
        ) : null}
      </dl>
    </div>
  );
}

/** The changes of a published thing: only what differs, «было» → «стало». */
function EditDiff({ item: x, edit }: { item: StaffShopModerationItem; edit: ShopItemEdit }) {
  const m = t.moderation;
  const rows: { key: string; label: string; was: ReactNode; now: ReactNode }[] = [];
  for (const key of TEXT_FIELDS) {
    if ((x[key] ?? "") !== (edit[key] ?? ""))
      rows.push({
        key,
        label: m.fields[key],
        was: <span className="whitespace-pre-line">{x[key] || "—"}</span>,
        now: <span className="whitespace-pre-line">{edit[key] || "—"}</span>,
      });
  }
  if (x.category_id !== edit.category_id)
    rows.push({
      key: "category",
      label: m.fields.category,
      was: x.category_name,
      now: x.edit_category_name ?? "—",
    });
  if (x.photos.join("\n") !== edit.photos.join("\n"))
    rows.push({
      key: "photos",
      label: m.fields.photos,
      was: <Photos urls={x.photos} />,
      now: <Photos urls={edit.photos} />,
    });
  for (const key of ["match_words", "pack_items"] as const) {
    if (x[key].join("\n") !== edit[key].join("\n"))
      rows.push({
        key,
        label: m.fields[key],
        was: x[key].join(", ") || "—",
        now: edit[key].join(", ") || "—",
      });
  }
  return (
    <ul className="mt-3 flex flex-col gap-3 text-[14px]">
      {rows.map((r) => (
        <li key={r.key} data-testid="shop-edit-diff">
          <p className="text-[13px] font-semibold text-muted-foreground">{r.label}</p>
          <div className="mt-1 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:items-start">
            <div className="rounded-[10px] bg-muted/60 px-3 py-2 text-foreground">
              <span className="mb-1 block text-[12px] text-muted-foreground">{m.was}</span>
              {r.was}
            </div>
            <ArrowRight
              className="mt-3 hidden h-4 w-4 text-muted-foreground sm:block"
              aria-hidden
            />
            <div className="rounded-[10px] border border-primary/30 bg-primary/5 px-3 py-2 text-foreground">
              <span className="mb-1 block text-[12px] text-muted-foreground">{m.now}</span>
              {r.now}
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}

/* ---------------- Reports on reviews ---------------- */

type ReportFilter = ShopReportStatus | "all";

/**
 * «Отзывы»: reports on reviews of shops (docs/shop.md, «Рейтинг и отзывы»).
 * The staff hide the review — it leaves the site and the shop's rating — or
 * dismiss the report; a hidden review can be shown again.
 */
export function ReviewReportsTab({
  status,
  onStatus,
}: {
  status: ReportFilter;
  onStatus: (status: ReportFilter) => void;
}) {
  const r = t.reviews;
  const list = useStaffShopReviewReports(status);
  const hide = useSetShopReviewHidden();
  const dismiss = useDismissShopReviewReport();
  const [hiding, setHiding] = useState<StaffShopReviewReport | null>(null);
  const [last, setLast] = useState(hiding);
  if (hiding && hiding !== last) setLast(hiding);
  const shown = hiding ?? last;
  const [comment, setComment] = useState("");
  const [error, setError] = useState<string | null>(null);
  const busy = hide.isPending || dismiss.isPending;

  const show = (x: StaffShopReviewReport) =>
    hide.mutate(
      { id: x.review.id, hidden: false },
      { onSuccess: () => toast.success(r.shownNow), onError: (e) => toast.error(message(e)) },
    );
  const reject = (x: StaffShopReviewReport) =>
    dismiss.mutate(x.id, {
      onSuccess: () => toast.success(r.dismissedNow),
      onError: (e) => toast.error(message(e)),
    });
  const confirmHide = () => {
    if (!hiding) return;
    setError(null);
    hide.mutate(
      {
        id: hiding.review.id,
        hidden: true,
        ...(comment.trim() ? { comment: comment.trim() } : {}),
      },
      {
        onSuccess: () => {
          toast.success(r.hiddenNow);
          setHiding(null);
        },
        onError: (e) => setError(message(e)),
      },
    );
  };

  return (
    <div>
      <p className="mb-4 max-w-3xl text-[14px] text-muted-foreground">{r.hint}</p>
      <div role="group" aria-label={r.filtersLabel} className="mb-4 flex flex-wrap gap-1.5">
        {(["new", "resolved", "dismissed", "all"] as const).map((x) => (
          <button
            key={x}
            type="button"
            aria-pressed={status === x}
            onClick={() => onStatus(x)}
            className={cn(
              pill,
              status === x
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card text-foreground hover:bg-secondary",
            )}
          >
            {r.filters[x]}
          </button>
        ))}
      </div>

      {list.isPending ? (
        <TableSkeleton />
      ) : list.isError ? (
        <ErrorBlock onRetry={() => void list.refetch()} />
      ) : list.data.length === 0 ? (
        <p className={empty}>{status === "new" ? r.emptyNew : r.empty}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {list.data.map((x) => (
            <li key={x.id}>
              <article data-testid="admin-shop-report" className={card}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="text-[16px] font-semibold text-foreground">
                      {r.reasons[x.reason]}
                    </h2>
                    <p className="mt-0.5 text-[14px] text-muted-foreground">
                      {r.reporter.replace("{name}", x.reporter ?? "—")} ·{" "}
                      {formatDateTime(x.created_at)}
                    </p>
                  </div>
                  <Tag
                    tone={
                      x.status === "new"
                        ? "warning"
                        : x.status === "resolved"
                          ? "destructive"
                          : "muted"
                    }
                  >
                    {r.status[x.status]}
                  </Tag>
                </div>
                {x.comment ? (
                  <p className="mt-2 whitespace-pre-line text-[14px] text-foreground">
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
                  <p className="mt-1 text-[13px] text-muted-foreground">
                    <a
                      href={`/shop/sellers/${x.seller_slug}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-medium text-primary hover:underline"
                    >
                      {x.seller_name}
                    </a>{" "}
                    · {x.review.item_title}
                  </p>
                  {x.review.text ? (
                    <p className="mt-2 whitespace-pre-line text-foreground">{x.review.text}</p>
                  ) : null}
                  {x.review.reply ? (
                    <p className="mt-2 text-foreground">
                      <span className="font-semibold">{ru.shop.reviews.reply}:</span>{" "}
                      {x.review.reply}
                    </p>
                  ) : null}
                </div>

                <div className="mt-3 flex flex-wrap gap-2 border-t border-border pt-3">
                  {x.review.status === "hidden" ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => show(x)}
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
                        setComment("");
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
                      onClick={() => reject(x)}
                      className={cn(
                        dialogButton,
                        "border border-border bg-card text-foreground hover:bg-secondary",
                      )}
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

      <Dialog open={!!hiding} onOpenChange={(v) => !v && !hide.isPending && setHiding(null)}>
        <DialogContent className="max-w-[480px] rounded-[16px]">
          <DialogHeader>
            <DialogTitle className="text-[20px]">{r.hideTitle}</DialogTitle>
            <DialogDescription className="text-[14px]">{r.hideText}</DialogDescription>
          </DialogHeader>
          {shown?.review.text ? (
            <p className="max-h-32 overflow-y-auto whitespace-pre-line rounded-[10px] bg-muted/60 px-3 py-2 text-[14px] text-foreground">
              {shown.review.text}
            </p>
          ) : null}
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="shop-hide-comment"
              className="text-[14px] font-semibold text-foreground"
            >
              {r.hideComment}
            </label>
            <textarea
              id="shop-hide-comment"
              rows={2}
              maxLength={500}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              className={cn(dialogField, "resize-y")}
            />
            {error ? (
              <p role="alert" className="text-[13px] text-destructive">
                {error}
              </p>
            ) : null}
          </div>
          <DialogFooter className="gap-2 sm:gap-2">
            <button
              type="button"
              onClick={() => setHiding(null)}
              disabled={hide.isPending}
              className={cn(
                dialogButton,
                "border border-border bg-card text-foreground hover:bg-secondary",
              )}
            >
              {t.cancel}
            </button>
            <button
              type="button"
              onClick={confirmHide}
              disabled={hide.isPending}
              className={cn(
                dialogButton,
                "bg-destructive text-destructive-foreground hover:bg-destructive/90",
              )}
            >
              {hide.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {r.hideConfirm}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

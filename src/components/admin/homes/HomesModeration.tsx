import { Link } from "@tanstack/react-router";
import { Check, ExternalLink, Eye, EyeOff, Loader2, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { dialogButton, dialogField, Tag } from "@/components/admin/AdminUi";
import {
  card,
  danger,
  DecisionDialog,
  empty,
  Fact,
  Photos,
  pill,
  primary,
} from "@/components/admin/shop/ShopModeration";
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
import { formatBookingDate, parseISODate } from "@/lib/booking";
import { formatWa, waLink } from "@/lib/contactLinks";
import { errorText } from "@/lib/errors";
import { guestsRu, nightsRu, type HomeAmenity, type HomeRequestStatus } from "@/lib/homes";
import {
  useDismissHomeReviewReport,
  useReviewHome,
  useReviewHomeApplication,
  useSetHomeReviewHidden,
  useStaffHomeApplications,
  useStaffHomeRequests,
  useStaffHomeReviewReports,
  useStaffHomes,
  type HomeApplicationStatus,
  type HomeReportStatus,
  type StaffHome,
  type StaffHomeApplication,
  type StaffHomeReviewReport,
  type StaffHomesFilter,
} from "@/lib/homesStaff";
import { formatPrice } from "@/lib/organizer";
import { cn } from "@/lib/utils";

/*
 * /admin/homes (docs/nomad-homes.md, «Модерация»): «Дом кочевника» for the
 * staff — the organizers' applications «Сдавать дом кочевника», the homes and
 * their edits, the guests' requests (to look at: the host answers them) and
 * the reports on reviews. The decision dialog, the cards and the photos are
 * the shop's (src/components/admin/shop/ShopModeration.tsx).
 */

const t = ru.admin.nomadHomes;
const message = (e: unknown) => errorText(e) || ru.auth.errors.generic;
const months = ru.tourPage.weather.monthsLong;
const shortDate = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long" });

/** The filter's pills over a list. */
function Filters<V extends string>({
  label,
  value,
  options,
  labels,
  onChange,
}: {
  label: string;
  value: V;
  options: readonly V[];
  labels: Record<V, string>;
  onChange: (v: V) => void;
}) {
  return (
    <div role="group" aria-label={label} className="mb-4 flex flex-wrap gap-1.5">
      {options.map((o) => (
        <button
          key={o}
          type="button"
          aria-pressed={value === o}
          onClick={() => onChange(o)}
          className={cn(
            pill,
            value === o
              ? "border-primary bg-primary text-primary-foreground"
              : "border-border bg-card text-foreground hover:bg-secondary",
          )}
        >
          {labels[o]}
        </button>
      ))}
    </div>
  );
}

/** A dialog's open target, kept while it closes (its text does not flash away). */
function useDeciding<T>() {
  const [deciding, setDeciding] = useState<{ row: T; approve: boolean } | null>(null);
  const [last, setLast] = useState(deciding);
  if (deciding && deciding !== last) setLast(deciding);
  return { deciding, setDeciding, shown: deciding ?? last };
}

function Reviewed({ name, at }: { name: string | null; at: string | null }) {
  return (
    <p className="mt-2 text-[13px] text-muted-foreground">
      {t.reviewedBy.replace("{name}", name ?? "—").replace("{date}", at ? formatDateTime(at) : "—")}
    </p>
  );
}

function DecisionButtons({ onDecide }: { onDecide: (approve: boolean) => void }) {
  return (
    <div className="mt-3 flex flex-wrap gap-2 border-t border-border pt-3">
      <button type="button" onClick={() => onDecide(true)} className={primary}>
        <Check className="h-4 w-4" />
        {ru.admin.shop.decision.approve}
      </button>
      <button type="button" onClick={() => onDecide(false)} className={danger}>
        <X className="h-4 w-4" />
        {ru.admin.shop.decision.reject}
      </button>
    </div>
  );
}

function WhatsApp({ digits }: { digits: string }) {
  return (
    <a
      href={waLink(digits)}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1.5 font-medium text-primary hover:underline"
    >
      <WhatsAppLogo className="h-4 w-4" />
      {formatWa(digits)}
    </a>
  );
}

/* ---------------- Hosts' applications ---------------- */

type ApplicationFilter = HomeApplicationStatus | "all";

export function HomeApplicationsTab() {
  const a = t.applications;
  const [status, setStatus] = useState<ApplicationFilter>("new");
  const list = useStaffHomeApplications(status);
  const review = useReviewHomeApplication();
  const { deciding, setDeciding, shown } = useDeciding<StaffHomeApplication>();
  const [error, setError] = useState<string | null>(null);
  const nameOf = (x: StaffHomeApplication | undefined) =>
    x ? (x.organizer_name ?? x.applicant_name ?? x.place) : "";

  const confirm = (reason: string) => {
    if (!deciding) return;
    setError(null);
    const { row, approve } = deciding;
    review.mutate(
      { id: row.id, approve, ...(reason ? { reason } : {}) },
      {
        onSuccess: () => {
          toast.success((approve ? a.approved : a.rejected).replace("{name}", nameOf(row)));
          setDeciding(null);
        },
        onError: (e) => setError(message(e)),
      },
    );
  };

  return (
    <div>
      <Filters
        label={a.filtersLabel}
        value={status}
        options={["new", "approved", "rejected", "all"] as const}
        labels={a.filters}
        onChange={setStatus}
      />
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
              <article data-testid="admin-home-application" className={card}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="text-[16px] font-semibold text-foreground">{nameOf(x)}</h2>
                    <p className="mt-0.5 text-[14px] text-muted-foreground">
                      {[x.region, x.place].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  <Tag
                    tone={
                      x.status === "new"
                        ? "warning"
                        : x.status === "approved"
                          ? "success"
                          : "destructive"
                    }
                  >
                    {a.status[x.status]}
                  </Tag>
                </div>
                <dl className="mt-3 grid gap-x-6 gap-y-2 text-[14px] sm:grid-cols-2">
                  <Fact label={a.applicant}>
                    {[x.applicant_name, x.account].filter(Boolean).join(" · ") || "—"}
                  </Fact>
                  <Fact label={a.organizer}>
                    {x.organizer_slug ? (
                      <a
                        href={`/organizers/${x.organizer_slug}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-medium text-primary hover:underline"
                      >
                        {x.organizer_name ?? x.organizer_slug}
                      </a>
                    ) : (
                      (x.organizer_name ?? "—")
                    )}
                    {x.homes > 0 ? ` · ${a.homes.replace("{n}", String(x.homes))}` : null}
                  </Fact>
                  <Fact label="WhatsApp">
                    <WhatsApp digits={x.whatsapp} />
                  </Fact>
                  <Fact label={a.place}>{x.place}</Fact>
                </dl>
                <p className="mt-3 whitespace-pre-line rounded-[10px] bg-muted/60 px-3 py-2 text-[14px] text-foreground">
                  {x.about}
                </p>
                <div className="mt-3">
                  <p className="mb-1.5 text-[13px] text-muted-foreground">{a.photos}</p>
                  <Photos urls={x.photos} />
                </div>
                <p className="mt-3 text-[13px] text-muted-foreground">
                  {a.sentAt.replace("{date}", formatDateTime(x.created_at))}
                </p>
                {x.status === "rejected" && x.reject_reason ? (
                  <p className="mt-2 text-[14px] text-foreground">
                    <span className="font-semibold">{t.reason}:</span> {x.reject_reason}
                  </p>
                ) : null}
                {x.status === "new" ? (
                  <DecisionButtons
                    onDecide={(approve) => {
                      setError(null);
                      setDeciding({ row: x, approve });
                    }}
                  />
                ) : (
                  <Reviewed name={x.reviewer} at={x.reviewed_at} />
                )}
              </article>
            </li>
          ))}
        </ul>
      )}

      <DecisionDialog
        open={!!deciding}
        approve={shown?.approve ?? true}
        title={(shown?.approve ? a.approveTitle : a.rejectTitle).replace(
          "{name}",
          nameOf(shown?.row),
        )}
        text={shown?.approve ? a.approveText : a.rejectText}
        hint={t.reasonHint}
        pending={review.isPending}
        error={error}
        onConfirm={confirm}
        onClose={() => setDeciding(null)}
      />
    </div>
  );
}

/* ---------------- Homes ---------------- */

const isEdit = (h: StaffHome | undefined) => h?.status === "published";

export function HomesTab() {
  const m = t.homes;
  const [status, setStatus] = useState<StaffHomesFilter>("pending");
  const list = useStaffHomes(status);
  const review = useReviewHome();
  const { deciding, setDeciding, shown } = useDeciding<StaffHome>();
  const [error, setError] = useState<string | null>(null);
  const edit = isEdit(shown?.row);

  const confirm = (reason: string) => {
    if (!deciding) return;
    setError(null);
    const { row, approve } = deciding;
    review.mutate(
      { id: row.id, approve, seen: row.updated_at, ...(reason ? { reason } : {}) },
      {
        onSuccess: () => {
          toast.success(
            (approve ? (isEdit(row) ? m.approvedEdit : m.approved) : m.rejected).replace(
              "{name}",
              row.title,
            ),
          );
          setDeciding(null);
        },
        onError: (e) => {
          // The host changed the home meanwhile: the fresh one is shown.
          void list.refetch();
          setError(message(e));
        },
      },
    );
  };

  return (
    <div>
      <p className="mb-4 max-w-3xl text-[14px] text-muted-foreground">{m.hint}</p>
      <Filters
        label={m.filtersLabel}
        value={status}
        options={["pending", "published", "rejected", "draft", "all"] as const}
        labels={m.filters}
        onChange={setStatus}
      />
      {list.isPending ? (
        <TableSkeleton />
      ) : list.isError ? (
        <ErrorBlock onRetry={() => void list.refetch()} />
      ) : list.data.length === 0 ? (
        <p className={empty}>{status === "pending" ? m.emptyPending : m.empty}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {list.data.map((x) => (
            <li key={x.id}>
              <HomeCard
                home={x}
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
          ? edit
            ? m.approveEditTitle
            : m.approveTitle
          : edit
            ? m.rejectEditTitle
            : m.rejectTitle
        ).replace("{name}", shown?.row.title ?? "")}
        text={
          shown?.approve
            ? edit
              ? m.approveEditText
              : m.approveText
            : edit
              ? m.rejectEditText
              : m.rejectText
        }
        hint={t.reasonHint}
        pending={review.isPending}
        error={error}
        onConfirm={confirm}
        onClose={() => setDeciding(null)}
      />
    </div>
  );
}

function HomeCard({ home: x, onDecide }: { home: StaffHome; onDecide: (a: boolean) => void }) {
  const m = t.homes;
  const waiting = x.status === "pending" || (x.status === "published" && x.edited_after_review);
  const season =
    x.season_months.length === 12
      ? m.allYear
      : [...x.season_months]
          .sort((a, b) => a - b)
          .map((n) => months[n - 1])
          .join(", ");
  const translations = [
    ["EN", x.title_en],
    ["KY", x.title_ky],
  ] as const;
  return (
    <article data-testid="admin-home" className={card}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[16px] font-semibold text-foreground">{x.title}</h2>
          <p className="mt-0.5 text-[14px] text-muted-foreground">
            {[ru.homes.kinds[x.kind], x.region, x.place].filter(Boolean).join(" · ")}
          </p>
        </div>
        <span className="flex flex-wrap gap-1.5">
          <Tag
            tone={
              x.status === "pending"
                ? "warning"
                : x.status === "published"
                  ? "success"
                  : x.status === "rejected"
                    ? "destructive"
                    : "muted"
            }
          >
            {m.status[x.status]}
          </Tag>
          {x.edited_after_review ? <Tag tone="warning">{m.edited}</Tag> : null}
          {x.status === "published" && !x.is_active ? <Tag>{m.hidden}</Tag> : null}
          {x.is_sample ? <Tag>{m.sample}</Tag> : null}
        </span>
      </div>

      <dl className="mt-3 grid gap-x-6 gap-y-2 text-[14px] sm:grid-cols-2 lg:grid-cols-3">
        <Fact label={m.host}>
          {x.organizer_slug ? (
            <a
              href={`/organizers/${x.organizer_slug}`}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-primary hover:underline"
            >
              {x.organizer_name ?? x.organizer_slug}
            </a>
          ) : (
            (x.organizer_name ?? "—")
          )}
          {x.account ? ` · ${x.account}` : null}
        </Fact>
        <Fact label={m.price}>{m.perNight.replace("{price}", formatPrice(x.price_night))}</Fact>
        <Fact label={m.guests}>{x.max_guests}</Fact>
        <Fact label={m.rooms}>{x.rooms}</Fact>
        <Fact label={m.minNights}>{x.min_nights}</Fact>
        <Fact label={m.times}>
          {m.timesValue.replace("{in}", x.check_in_time).replace("{out}", x.check_out_time)}
        </Fact>
        <Fact label={m.address}>{x.address || "—"}</Fact>
        <Fact label={x.whatsapp ? m.whatsapp : m.whatsappHost}>
          {x.whatsapp ? <WhatsApp digits={x.whatsapp} /> : "—"}
        </Fact>
        <Fact label={m.season}>{season}</Fact>
        <Fact label={m.kids}>{x.kids_ok ? m.yes : m.no}</Fact>
        <Fact label={m.pets}>{x.pets_ok ? m.yes : m.no}</Fact>
        <Fact label={m.translations}>
          {translations.map(([l, v]) => `${l}: ${v ?? m.noTranslation}`).join(" · ")}
        </Fact>
      </dl>

      <div className="mt-3">
        <p className="mb-1.5 text-[13px] text-muted-foreground">{m.photos}</p>
        <Photos urls={x.photos} />
      </div>

      <p className="mt-3 text-[13px] text-muted-foreground">{m.description}</p>
      <p className="mt-1 max-h-48 overflow-y-auto whitespace-pre-line rounded-[10px] bg-muted/60 px-3 py-2 text-[14px] text-foreground">
        {x.description || m.noDescription}
      </p>
      <p className="mt-3 text-[14px] text-foreground">
        <span className="font-semibold">{m.amenities}:</span>{" "}
        {x.amenities.length
          ? x.amenities.map((k) => ru.homes.amenities[k as HomeAmenity] ?? k).join(", ")
          : m.noAmenities}
      </p>
      {x.rules ? (
        <p className="mt-2 whitespace-pre-line text-[14px] text-foreground">
          <span className="font-semibold">{m.rules}:</span> {x.rules}
        </p>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px] text-muted-foreground">
        {x.submitted_at ? (
          <span>{m.sentAt.replace("{date}", formatDateTime(x.submitted_at))}</span>
        ) : null}
        <span>{m.requests.replace("{n}", String(x.requests))}</span>
        {/* The page: the staff see an unpublished home too (a preview). */}
        <a
          href={`/nomad-homes/${x.slug}`}
          target="_blank"
          rel="noopener noreferrer"
          data-testid="admin-home-open"
          className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
        >
          <ExternalLink className="h-3.5 w-3.5" />
          {m.open}
        </a>
      </div>

      {x.status === "rejected" && x.reject_reason ? (
        <p className="mt-2 text-[14px] text-foreground">
          <span className="font-semibold">{t.reason}:</span> {x.reject_reason}
        </p>
      ) : null}
      {waiting ? (
        <DecisionButtons onDecide={onDecide} />
      ) : x.reviewed_at ? (
        <Reviewed name={x.reviewer} at={x.reviewed_at} />
      ) : null}
    </article>
  );
}

/* ---------------- Guests' requests ---------------- */

type RequestFilter = HomeRequestStatus | "all";

const requestTone: Record<HomeRequestStatus, "warning" | "success" | "destructive" | "muted"> = {
  new: "warning",
  accepted: "success",
  rejected: "destructive",
  cancelled: "muted",
};

export function HomeRequestsTab() {
  const r = t.requests;
  const [status, setStatus] = useState<RequestFilter>("new");
  const list = useStaffHomeRequests(status);
  return (
    <div>
      <p className="mb-4 max-w-3xl text-[14px] text-muted-foreground">{r.hint}</p>
      <Filters
        label={r.filtersLabel}
        value={status}
        options={["new", "accepted", "rejected", "cancelled", "all"] as const}
        labels={r.filters}
        onChange={setStatus}
      />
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
              <article data-testid="admin-home-request" className={card}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="text-[16px] font-semibold text-foreground">
                      <Link
                        to="/nomad-homes/$slug"
                        params={{ slug: x.home_slug }}
                        target="_blank"
                        className="hover:text-primary"
                      >
                        {x.home_title}
                      </Link>
                    </h2>
                    <p className="mt-0.5 text-[14px] text-muted-foreground">
                      {x.organizer_name ?? "—"} ·{" "}
                      {r.sentAt.replace("{date}", formatDateTime(x.created_at))}
                    </p>
                  </div>
                  <Tag tone={requestTone[x.status]}>
                    {r.status[x.status]}
                    {x.status === "cancelled" && x.cancelled_by
                      ? `, ${x.cancelled_by === "host" ? r.cancelledByHost : r.cancelledByGuest}`
                      : null}
                  </Tag>
                </div>
                <dl className="mt-3 grid gap-x-6 gap-y-2 text-[14px] sm:grid-cols-2">
                  <Fact label={r.dates}>
                    {shortDate.format(parseISODate(x.check_in))} — {formatBookingDate(x.check_out)}
                  </Fact>
                  <Fact label={r.total}>
                    {r.totalValue
                      .replace("{total}", formatPrice(x.total))
                      .replace("{nights}", nightsRu(x.nights))
                      .replace("{guests}", guestsRu(x.guests))}
                  </Fact>
                  <Fact label={r.guest}>
                    {x.name} · {x.phone}
                  </Fact>
                </dl>
                {x.comment ? (
                  <p className="mt-2 whitespace-pre-line text-[14px] text-foreground">
                    <span className="font-semibold">{r.comment}:</span> {x.comment}
                  </p>
                ) : null}
                {x.host_message ? (
                  <p className="mt-2 whitespace-pre-line text-[14px] text-foreground">
                    <span className="font-semibold">{r.hostMessage}:</span> {x.host_message}
                  </p>
                ) : null}
              </article>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ---------------- Reports on reviews ---------------- */

type ReportFilter = HomeReportStatus | "all";

export function HomeReviewReportsTab() {
  const r = t.reviews;
  const [status, setStatus] = useState<ReportFilter>("new");
  const list = useStaffHomeReviewReports(status);
  const hide = useSetHomeReviewHidden();
  const dismiss = useDismissHomeReviewReport();
  const [hiding, setHiding] = useState<StaffHomeReviewReport | null>(null);
  const [last, setLast] = useState(hiding);
  if (hiding && hiding !== last) setLast(hiding);
  const shown = hiding ?? last;
  const [comment, setComment] = useState("");
  const [error, setError] = useState<string | null>(null);
  const busy = hide.isPending || dismiss.isPending;

  const show = (x: StaffHomeReviewReport) =>
    hide.mutate(
      { id: x.review.id, hidden: false },
      { onSuccess: () => toast.success(r.shownNow), onError: (e) => toast.error(message(e)) },
    );
  const reject = (x: StaffHomeReviewReport) =>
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
      <Filters
        label={r.filtersLabel}
        value={status}
        options={["new", "resolved", "dismissed", "all"] as const}
        labels={r.filters}
        onChange={setStatus}
      />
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
              <article data-testid="admin-home-report" className={card}>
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
                      href={`/nomad-homes/${x.home.slug}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-medium text-primary hover:underline"
                    >
                      {x.home.title}
                    </a>
                  </p>
                  {x.review.text ? (
                    <p className="mt-2 whitespace-pre-line text-foreground">{x.review.text}</p>
                  ) : null}
                  {x.review.reply ? (
                    <p className="mt-2 text-foreground">
                      <span className="font-semibold">{r.reply}:</span> {x.review.reply}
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
              htmlFor="home-hide-comment"
              className="text-[14px] font-semibold text-foreground"
            >
              {r.hideComment}
            </label>
            <textarea
              id="home-hide-comment"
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
              data-testid="admin-home-hide-confirm"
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

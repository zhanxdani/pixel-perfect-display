import {
  CalendarDays,
  ChevronRight,
  Inbox,
  Loader2,
  MessageCircle,
  Phone,
  Users,
} from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { FormAlert } from "@/components/auth/AuthForm";
import { panelClass, textareaClass } from "@/components/homes/host/styles";
import { ErrorBlock } from "@/components/LoadingBlock";
import { ListSkeleton } from "@/components/Skeletons";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import ru from "@/i18n/ru";
import { formatBookingDate, parseISODate, todayISO, whatsappLink } from "@/lib/booking";
import {
  canHostCancel,
  guestsRu,
  HOME_LIMITS,
  homeErrorMessage,
  nightsRu,
  useAnswerHomeRequest,
  useHostHomeRequests,
  type HomeRequestStatus,
  type HostHomeRequest,
} from "@/lib/homes";
import { formatPrice } from "@/lib/organizer";
import { cn } from "@/lib/utils";

const t = ru.hostHomes.requests;
type Filter = HomeRequestStatus | "all";
const FILTERS: Filter[] = ["new", "accepted", "rejected", "cancelled", "all"];

const shortDate = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long" });
const dates = (r: HostHomeRequest) =>
  `${shortDate.format(parseISODate(r.check_in))} — ${formatBookingDate(r.check_out)}`;

const statusTone: Record<HomeRequestStatus, string> = {
  new: "bg-warning/15 text-foreground",
  accepted: "bg-success/15 text-success",
  rejected: "bg-destructive/10 text-destructive",
  cancelled: "bg-muted text-muted-foreground",
};

function StatusBadge({ status }: { status: HomeRequestStatus }) {
  return (
    <span
      data-testid="home-request-status"
      className={cn("rounded-full px-2 py-0.5 text-[12px] font-bold", statusTone[status])}
    >
      {t.status[status]}
    </span>
  );
}

/**
 * «Заявки» → «Дома» (/organizer/bookings?tab=homes, docs/nomad-homes.md,
 * «Заявки гостей»): the guests' requests on the host's homes. A new one is
 * accepted or refused with a reason; an accepted one can be cancelled with a
 * reason until the guest leaves. The guest learns of it in Telegram.
 */
export function HostHomeRequests() {
  const requests = useHostHomeRequests(true);
  const [filter, setFilter] = useState<Filter | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  const list = useMemo(() => requests.data ?? [], [requests.data]);
  const counts = useMemo(() => {
    const c: Partial<Record<Filter, number>> = { all: list.length };
    for (const r of list) c[r.status] = (c[r.status] ?? 0) + 1;
    return c;
  }, [list]);
  // New ones first while there are any.
  const shown: Filter = filter ?? (counts.new ? "new" : "all");
  const visible = list.filter((r) => shown === "all" || r.status === shown);
  const selected = list.find((r) => r.id === openId) ?? null;

  if (requests.isPending) return <ListSkeleton />;
  if (requests.isError) return <ErrorBlock onRetry={() => void requests.refetch()} />;
  if (list.length === 0) {
    return (
      <div className={cn(panelClass, "flex flex-col items-start gap-4")}>
        <span className="flex h-12 w-12 items-center justify-center rounded-[12px] bg-secondary text-primary">
          <Inbox className="h-6 w-6" aria-hidden />
        </span>
        <div>
          <h2 className="h2-display text-foreground">{t.emptyTitle}</h2>
          <p className="mt-2 max-w-md text-[15px] text-muted-foreground">{t.emptyText}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div
        role="radiogroup"
        aria-label={ru.booking.filterLabel}
        className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1 md:mx-0 md:flex-wrap md:px-0"
      >
        {FILTERS.map((f) => (
          <button
            key={f}
            type="button"
            role="radio"
            aria-checked={shown === f}
            onClick={() => setFilter(f)}
            className={cn(
              "inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-[14px] font-semibold transition-colors duration-150",
              shown === f
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card text-foreground hover:bg-secondary",
            )}
          >
            {t.filter[f]}
            {counts[f] ? <span className="tabular-nums opacity-80">{counts[f]}</span> : null}
          </button>
        ))}
      </div>

      {visible.length === 0 ? (
        <p className="rounded-[16px] border border-dashed border-border bg-card px-5 py-6 text-[15px] text-muted-foreground">
          {t.emptyFiltered}
        </p>
      ) : (
        <ul className="flex flex-col gap-3" data-testid="home-requests">
          {visible.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                data-testid="home-request"
                onClick={() => setOpenId(r.id)}
                className={cn(
                  "flex w-full items-center gap-4 rounded-[16px] border bg-card p-4 text-left shadow-[var(--shadow-card)] transition-shadow duration-150 hover:shadow-[var(--shadow-card-hover)] md:p-5",
                  r.status === "new" ? "border-warning/40" : "border-border",
                )}
              >
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    {r.status === "new" ? (
                      <span className="h-2 w-2 shrink-0 rounded-full bg-destructive" aria-hidden />
                    ) : null}
                    <span className="text-[16px] font-bold text-foreground">{r.name}</span>
                    <StatusBadge status={r.status} />
                    {r.lang !== "ru" ? (
                      <span className="rounded-full bg-secondary px-2 py-0.5 text-[12px] font-semibold uppercase text-primary">
                        {r.lang}
                      </span>
                    ) : null}
                  </div>
                  <p className="truncate text-[15px] text-muted-foreground">{r.home_title}</p>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-[14px] text-muted-foreground">
                    <span className="inline-flex items-center gap-1.5">
                      <CalendarDays className="h-4 w-4" aria-hidden />
                      {dates(r)} · {nightsRu(r.nights)}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <Users className="h-4 w-4" aria-hidden />
                      {guestsRu(r.guests)}
                    </span>
                    <span className="font-semibold text-foreground">
                      {t.total.replace("{total}", formatPrice(r.total))}
                    </span>
                  </div>
                </div>
                <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}

      <Sheet open={!!selected} onOpenChange={(open) => !open && setOpenId(null)}>
        <SheetContent
          side="right"
          className="flex w-full flex-col gap-0 overflow-y-auto p-0 sm:max-w-[480px]"
        >
          {selected ? (
            <RequestDetails key={selected.id} r={selected} onDone={() => setOpenId(null)} />
          ) : null}
        </SheetContent>
      </Sheet>
    </div>
  );
}

function RequestDetails({ r, onDone }: { r: HostHomeRequest; onDone: () => void }) {
  const answer = useAnswerHomeRequest();
  /** Refusing or cancelling: the reason is asked first. */
  const [asking, setAsking] = useState<"rejected" | "cancelled" | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const phoneDigits = r.phone.replace(/\D/g, "");
  const whatsapp = whatsappLink(r.phone, "");

  const send = (status: "accepted" | "rejected" | "cancelled") => {
    setError(null);
    const text = message.trim();
    if (status !== "accepted" && !text) {
      setError(t.messageRequired);
      return;
    }
    answer.mutate(
      { id: r.id, status, message: status === "accepted" ? null : text },
      {
        onSuccess: () => {
          toast.success(
            status === "accepted" ? t.accepted : status === "rejected" ? t.rejected : t.cancelled,
          );
          onDone();
        },
        onError: (err) => setError(homeErrorMessage(err)),
      },
    );
  };

  return (
    <>
      <SheetHeader className="space-y-2 border-b border-border p-6 pr-12 text-left">
        <div className="flex flex-wrap items-center gap-2">
          <SheetTitle className="text-[22px] font-bold text-foreground">{r.name}</SheetTitle>
          <StatusBadge status={r.status} />
        </div>
        <SheetDescription className="text-[15px] text-muted-foreground">
          {r.home_title}
        </SheetDescription>
      </SheetHeader>

      <div className="flex flex-col gap-5 p-6">
        <dl className="grid gap-3 text-[15px]">
          <div className="flex items-start gap-3">
            <CalendarDays className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />
            <dd className="text-foreground">
              {dates(r)} · {nightsRu(r.nights)}
            </dd>
          </div>
          <div className="flex items-start gap-3">
            <Users className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />
            <dd className="text-foreground">{guestsRu(r.guests)}</dd>
          </div>
          <div className="rounded-[12px] bg-secondary px-4 py-3 text-foreground">
            {t.price
              .replace("{price}", formatPrice(r.price_night))
              .replace("{nights}", nightsRu(r.nights))
              .replace("{total}", formatPrice(r.total))}
          </div>
          {r.lang !== "ru" ? (
            <p className="text-muted-foreground">
              {t.language.replace("{lang}", ru.langNames[r.lang])}
            </p>
          ) : null}
        </dl>

        {r.phone ? (
          <div className="flex flex-col gap-2">
            <p className="text-[14px] font-semibold text-muted-foreground">{t.phone}</p>
            <p className="text-[17px] font-bold text-foreground">{r.phone}</p>
            <div className="flex flex-wrap gap-2">
              <a
                href={`tel:+${phoneDigits}`}
                className="inline-flex h-10 items-center gap-2 rounded-[10px] border border-border bg-card px-4 text-[14px] font-semibold text-foreground hover:bg-secondary"
              >
                <Phone className="h-4 w-4 text-primary" aria-hidden />
                {t.call}
              </a>
              {whatsapp ? (
                <a
                  href={whatsapp}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-10 items-center gap-2 rounded-[10px] border border-border bg-card px-4 text-[14px] font-semibold text-foreground hover:bg-secondary"
                >
                  <MessageCircle className="h-4 w-4 text-primary" aria-hidden />
                  {t.whatsapp}
                </a>
              ) : null}
            </div>
          </div>
        ) : null}

        {r.comment ? (
          <div>
            <p className="text-[14px] font-semibold text-muted-foreground">{t.comment}</p>
            <p className="mt-1 whitespace-pre-line text-[15px] text-foreground">{r.comment}</p>
          </div>
        ) : null}

        {r.status === "cancelled" ? (
          <p className="text-[15px] text-muted-foreground">
            {r.cancelled_by === "guest" ? t.cancelledByGuest : t.cancelledByHost}
          </p>
        ) : null}
        {r.host_message ? (
          <p className="text-[15px] text-muted-foreground">
            {t.hostMessage.replace("{message}", r.host_message)}
          </p>
        ) : null}

        {error ? <FormAlert>{error}</FormAlert> : null}

        {asking ? (
          <div className="flex flex-col gap-3">
            <label
              htmlFor="home-request-message"
              className="text-[15px] font-semibold text-foreground"
            >
              {asking === "rejected" ? t.messageReject : t.messageCancel}
            </label>
            <textarea
              id="home-request-message"
              rows={3}
              autoFocus
              value={message}
              maxLength={HOME_LIMITS.messageMax}
              placeholder={
                asking === "rejected" ? t.messageRejectPlaceholder : t.messageCancelPlaceholder
              }
              className={textareaClass}
              onChange={(e) => setMessage(e.target.value)}
            />
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => send(asking)}
                disabled={answer.isPending}
                className="inline-flex h-11 items-center gap-2 rounded-[12px] bg-destructive px-5 text-[15px] font-semibold text-destructive-foreground transition-colors duration-150 hover:bg-destructive/90 disabled:opacity-60"
              >
                {answer.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
                {asking === "rejected" ? t.confirmReject : t.confirmCancel}
              </button>
              <button
                type="button"
                onClick={() => {
                  setAsking(null);
                  setError(null);
                }}
                className="inline-flex h-11 items-center rounded-[12px] border border-border bg-card px-5 text-[15px] font-semibold text-foreground hover:bg-secondary"
              >
                {t.back}
              </button>
            </div>
          </div>
        ) : r.status === "new" ? (
          <div className="flex flex-col gap-3">
            <p className="text-[14px] text-muted-foreground">{t.acceptNote}</p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => send("accepted")}
                disabled={answer.isPending}
                className="inline-flex h-11 items-center gap-2 rounded-[12px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90 disabled:opacity-60"
              >
                {answer.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
                {t.accept}
              </button>
              <button
                type="button"
                onClick={() => setAsking("rejected")}
                disabled={answer.isPending}
                className="inline-flex h-11 items-center rounded-[12px] border border-border bg-card px-5 text-[15px] font-semibold text-destructive hover:bg-destructive/5"
              >
                {t.reject}
              </button>
            </div>
          </div>
        ) : canHostCancel(r, todayISO()) ? (
          <button
            type="button"
            onClick={() => setAsking("cancelled")}
            className="inline-flex h-11 items-center self-start rounded-[12px] border border-border bg-card px-5 text-[15px] font-semibold text-destructive hover:bg-destructive/5"
          >
            {t.cancel}
          </button>
        ) : null}
      </div>
    </>
  );
}

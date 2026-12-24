import {
  BedDouble,
  CalendarDays,
  Inbox,
  Loader2,
  MessageCircle,
  Phone,
  Users,
  Utensils,
} from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { FormAlert } from "@/components/auth/AuthForm";
import { EmptyPanel } from "@/components/hotels/cabinet/fields";
import { useShowChosen } from "@/components/hotels/cabinet/forms";
import { HOTEL_REQUEST_FILTERS, type HotelRequestFilter } from "@/components/hotels/cabinet/search";
import { guestsRu, nightsRu, placesRu, rangeRu, som } from "@/components/hotels/cabinet/words";
import {
  dangerButtonClass,
  panelClass,
  primaryButtonClass,
  secondaryButtonClass,
  smallButtonClass,
  textareaClass,
} from "@/components/hotels/styles";
import { ErrorBlock } from "@/components/LoadingBlock";
import { ListSkeleton } from "@/components/Skeletons";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import ru from "@/i18n/ru";
import staffTexts from "@/i18n/staffTexts";
import { whatsappLink } from "@/lib/booking";
import {
  canHostCancel,
  HOTEL_LIMITS,
  HOTEL_REQUEST_STATUSES,
  hotelErrorMessage,
  hotelToday,
  useAnswerHotelRequest,
  useHostHotelRequests,
  type HostHotelRequest,
  type HotelRequestStatus,
} from "@/lib/hotelCabinet";
import { formatPrice } from "@/lib/organizer";
import { cn } from "@/lib/utils";

const t = staffTexts.hotelCabinet.requests;

const statusTone: Record<HotelRequestStatus, string> = {
  new: "bg-warning/15 text-foreground",
  accepted: "bg-success/15 text-success",
  rejected: "bg-destructive/10 text-destructive",
  cancelled: "bg-muted text-muted-foreground",
  expired: "bg-muted text-muted-foreground",
};

/** What the owner is asked a reason for. */
type Asking = { request: HostHotelRequest; status: "rejected" | "cancelled" };

/**
 * «Заявки» (docs/hotels-plan.md, О3). A new one is accepted or refused with a
 * reason; an accepted one can be cancelled with a reason until the guest
 * leaves. The guest learns of it by letter, in Telegram and on the phone. `canAccept` is false while the
 * section or the cabinet is closed: refusing is still possible.
 */
export function HotelRequests({
  canAccept,
  filter,
  onFilter,
}: {
  canAccept: boolean;
  filter: HotelRequestFilter;
  onFilter: (filter: HotelRequestFilter) => void;
}) {
  const requests = useHostHotelRequests(true);
  // Once the requests are here: the row of filters comes with them.
  const filters = useShowChosen(`${filter} ${requests.isSuccess}`);
  const list = useMemo(() => requests.data ?? [], [requests.data]);
  const counts = useMemo(() => {
    const c: Partial<Record<HotelRequestFilter, number>> = { all: list.length };
    for (const r of list) c[r.status] = (c[r.status] ?? 0) + 1;
    return c;
  }, [list]);
  const visible = list.filter((r) => filter === "all" || r.status === filter);

  if (requests.isPending) return <ListSkeleton />;
  if (!requests.data) return <ErrorBlock onRetry={() => void requests.refetch()} />;
  if (!list.length) return <EmptyPanel icon={Inbox} title={t.emptyTitle} text={t.emptyText} />;

  return (
    <div className="flex flex-col gap-4">
      <div
        ref={filters}
        role="group"
        aria-label={t.filterLabel}
        className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1 md:mx-0 md:flex-wrap md:px-0"
      >
        {HOTEL_REQUEST_FILTERS.map((f) => (
          <button
            key={f}
            type="button"
            aria-pressed={filter === f}
            onClick={() => onFilter(f)}
            className={cn(
              "inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full border px-4 text-[14px] font-semibold transition-colors duration-150 lg:h-10",
              filter === f
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card text-foreground hover:bg-secondary",
            )}
          >
            {t.filter[f]}
            {counts[f] ? <span className="tabular-nums opacity-80">{counts[f]}</span> : null}
          </button>
        ))}
      </div>

      <HotelRequestCards
        requests={visible}
        canAccept={canAccept}
        empty={
          <p className="rounded-[16px] border border-dashed border-border bg-card px-5 py-6 text-[15px] text-muted-foreground">
            {t.emptyFiltered}
          </p>
        }
      />
    </div>
  );
}

/** What is said to the owner as «вы»; the team reads it in its own words (О4). */
type Words = Record<"acceptNote" | "rejected" | "cancelledByHost" | "yourMessage", string>;

/**
 * The requests with their answers; `empty` when there are none — in here, for
 * the dialog of the last one to finish. `about`: a line of the team's page,
 * whose guest it is and who has to answer.
 */
export function HotelRequestCards<R extends HostHotelRequest>({
  requests,
  canAccept,
  empty,
  words = t,
  about,
}: {
  requests: readonly R[];
  canAccept: boolean;
  empty: ReactNode;
  words?: Words;
  about?: (request: R) => ReactNode;
}) {
  const [asking, setAsking] = useState<Asking | null>(null);
  return (
    <>
      {requests.length ? (
        <ul className="flex flex-col gap-3">
          {requests.map((r) => (
            <li key={r.id}>
              <RequestCard
                r={r}
                canAccept={canAccept}
                words={words}
                about={about?.(r)}
                onAsk={(status) => setAsking({ request: r, status })}
              />
            </li>
          ))}
        </ul>
      ) : (
        empty
      )}
      <Dialog open={!!asking} onOpenChange={(open) => !open && setAsking(null)}>
        <DialogContent className="max-w-[480px]">
          {asking ? (
            <ReasonForm {...asking} rejected={words.rejected} onDone={() => setAsking(null)} />
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}

function Fact({ icon: Icon, children }: { icon: typeof Users; children: ReactNode }) {
  return (
    <li className="flex items-start gap-2">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
      <span className="min-w-0 break-words">{children}</span>
    </li>
  );
}

function RequestCard({
  r,
  canAccept,
  words,
  about,
  onAsk,
}: {
  r: HostHotelRequest;
  canAccept: boolean;
  words: Words;
  about: ReactNode;
  onAsk: (status: Asking["status"]) => void;
}) {
  const answer = useAnswerHotelRequest();
  const whatsapp = whatsappLink(r.phone, "");
  const differ = new Set(r.night_prices).size > 1;

  // A promise, not callbacks: among the new ones the card is gone by then.
  const accept = () =>
    void answer.mutateAsync({ id: r.id, status: "accepted", message: null }).then(
      () => toast.success(t.accepted),
      (e: unknown) => toast.error(hotelErrorMessage(e)),
    );

  return (
    <article
      data-testid="hotel-request"
      className={cn(
        panelClass,
        "flex flex-col gap-4",
        r.status === "new" ? "border-warning/40" : null,
      )}
    >
      <header className="flex flex-wrap items-center gap-2">
        <h3 className="min-w-0 break-words text-[18px] font-bold text-foreground">{r.name}</h3>
        <span
          className={cn("rounded-full px-2 py-0.5 text-[12px] font-bold", statusTone[r.status])}
        >
          {t.status[r.status]}
        </span>
        {r.lang !== "ru" ? (
          <span className="rounded-full bg-secondary px-2 py-0.5 text-[12px] font-semibold text-primary">
            {t.language.replace("{lang}", ru.langNames[r.lang])}
          </span>
        ) : null}
      </header>
      {about}

      <ul className="grid gap-2 text-[15px] text-foreground md:grid-cols-2">
        <Fact icon={CalendarDays}>
          {rangeRu(r.check_in, r.check_out)} · {nightsRu(r.nights)}
        </Fact>
        <Fact icon={BedDouble}>
          {r.hotel_title} · {r.unit_title} · {placesRu(r.quantity)}
        </Fact>
        <Fact icon={Users}>{guestsRu(r.guests)}</Fact>
        {r.meals !== "none" ? <Fact icon={Utensils}>{ru.hotels.meals[r.meals]}</Fact> : null}
      </ul>

      <div className="rounded-[12px] bg-secondary px-4 py-3">
        <p className="text-[17px] font-bold text-foreground">{som(r.total)}</p>
        {differ ? (
          <p className="mt-0.5 break-words text-[14px] text-muted-foreground">
            {t.nightPrices.replace("{prices}", r.night_prices.map(formatPrice).join(", "))}
          </p>
        ) : null}
      </div>

      {r.comment ? (
        <div>
          <p className="text-[14px] font-semibold text-muted-foreground">{t.comment}</p>
          <p className="mt-1 whitespace-pre-line break-words text-[15px] text-foreground">
            {r.comment}
          </p>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-1 text-[16px] font-semibold text-foreground">{r.phone}</span>
        <a href={`tel:${r.phone.replace(/[^\d+]/g, "")}`} className={smallButtonClass}>
          <Phone className="h-4 w-4 text-primary" aria-hidden />
          {t.call}
        </a>
        {whatsapp ? (
          <a href={whatsapp} target="_blank" rel="noreferrer" className={smallButtonClass}>
            <MessageCircle className="h-4 w-4 text-primary" aria-hidden />
            {t.whatsapp}
          </a>
        ) : null}
      </div>

      {r.status === "cancelled" ? (
        <p className="text-[15px] text-muted-foreground">
          {r.cancelled_by === "guest" ? t.cancelledByGuest : words.cancelledByHost}
        </p>
      ) : null}
      {r.host_message ? (
        <p className="break-words text-[15px] text-muted-foreground">
          {words.yourMessage.replace("{message}", r.host_message)}
        </p>
      ) : null}

      {r.status === "new" ? (
        <div className="flex flex-col gap-3 border-t border-border pt-4">
          {canAccept ? (
            <p className="text-[14px] text-muted-foreground">
              {r.can_accept ? words.acceptNote : t.late}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            {canAccept && r.can_accept ? (
              <button
                type="button"
                onClick={accept}
                disabled={answer.isPending}
                className={primaryButtonClass}
              >
                {answer.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
                {t.accept}
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => onAsk("rejected")}
              disabled={answer.isPending}
              className={cn(secondaryButtonClass, "text-destructive")}
            >
              {t.reject}
            </button>
          </div>
        </div>
      ) : canHostCancel(r, hotelToday()) ? (
        <button
          type="button"
          onClick={() => onAsk("cancelled")}
          className={cn(secondaryButtonClass, "self-start text-destructive")}
        >
          {t.cancel}
        </button>
      ) : null}
    </article>
  );
}

function ReasonForm({
  request: r,
  status,
  rejected,
  onDone,
}: Asking & { rejected: string; onDone: () => void }) {
  const answer = useAnswerHotelRequest();
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const refusing = status === "rejected";

  const send = () => {
    const text = message.trim();
    setError(text ? null : t.reasonRequired);
    if (!text) return;
    answer.mutate(
      { id: r.id, status, message: text },
      {
        onSuccess: () => {
          toast.success(refusing ? rejected : t.cancelled);
          onDone();
        },
        onError: (e) => setError(hotelErrorMessage(e)),
      },
    );
  };

  return (
    <>
      <DialogHeader className="pr-8 text-left">
        <DialogTitle>{refusing ? t.rejectTitle : t.cancelTitle}</DialogTitle>
        <DialogDescription>
          {r.name} · {rangeRu(r.check_in, r.check_out)}
        </DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-3">
        <label htmlFor="hotel-request-reason" className="text-[15px] font-semibold text-foreground">
          {t.reasonLabel}
        </label>
        <textarea
          id="hotel-request-reason"
          rows={3}
          value={message}
          maxLength={HOTEL_LIMITS.messageMax}
          placeholder={refusing ? t.rejectPlaceholder : t.cancelPlaceholder}
          className={textareaClass}
          onChange={(e) => setMessage(e.target.value)}
        />
        {error ? <FormAlert>{error}</FormAlert> : null}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={send}
            disabled={answer.isPending}
            className={dangerButtonClass}
          >
            {answer.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
            {refusing ? t.reject : t.cancel}
          </button>
          <button type="button" onClick={onDone} className={secondaryButtonClass}>
            {t.back}
          </button>
        </div>
      </div>
    </>
  );
}

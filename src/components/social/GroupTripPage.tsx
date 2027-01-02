import { Link, useRouterState } from "@tanstack/react-router";
import {
  CalendarDays,
  Check,
  Copy,
  Link2,
  Loader2,
  Minus,
  Pencil,
  Plus,
  RefreshCw,
  Send,
  Star,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { ApproxPrice } from "@/components/ApproxPrice";
import { Field, FormAlert, SubmitButton, TextInput } from "@/components/auth/AuthForm";
import { ListSkeleton } from "@/components/Skeletons";
import { ReviewDialog } from "@/components/reviews/ReviewDialog";
import { primaryBtn, secondaryBtn, smallBtn } from "@/components/social/ProfileActions";
import { PersonAvatar, SeatsBar, TripStatusBadge } from "@/components/social/SocialBits";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { usePagePart } from "@/hooks/use-page-part";
import { count, formatNumberIn, routeTo, UNITS, useLang, useT } from "@/i18n";
import { contactEmail, useAuth } from "@/lib/auth";
import { formatBookingDate, type BookingStatus } from "@/lib/booking";
import { getImageUrl } from "@/lib/images";
import {
  firstName,
  socialErrorMessage,
  useGroupTrip,
  useMyFriends,
  useMyGroupTrips,
  useTripAction,
  type GroupTrip,
  type TripMember,
} from "@/lib/social";
import { cn } from "@/lib/utils";

const loadEditSheet = () =>
  import("@/components/social/EditTripSheet").then((m) => m.EditTripSheet);

/**
 * A group trip /trips/<code> (docs/social.md): the tour, the date, the
 * seats, who is in. The host invites friends, shares the link, sends one
 * request for everyone, edits or cancels; a member says «Я в деле», brings
 * people, leaves. Without access: the tour, the host's first name and
 * «Вас пригласили» / «Запросить участие».
 */
export function GroupTripPage({ code, initial }: { code: string; initial?: GroupTrip | null }) {
  const lang = useLang();
  const dict = useT();
  const t = dict.social.trips;
  const query = useGroupTrip(code, lang, initial);
  const g = query.data;

  if (!g) {
    return (
      <div className="container-page py-8 md:py-12">
        <div className="mx-auto max-w-3xl">
          {query.isPending ? (
            <ListSkeleton count={2} />
          ) : (
            <div className="flex flex-col items-start gap-4 rounded-[16px] border border-border bg-card p-8 shadow-[var(--shadow-card)]">
              <span className="flex h-12 w-12 items-center justify-center rounded-[12px] bg-secondary text-primary">
                <Users className="h-6 w-6" />
              </span>
              <h1 className="h2-display text-foreground">{t.notFoundTitle}</h1>
              <p className="text-[15px] text-muted-foreground">{t.notFoundText}</p>
              <Link to={routeTo(lang, "/tours")} className={primaryBtn}>
                {dict.cabinet.account.findTour}
              </Link>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="container-page py-8 md:py-12">
      <div className="mx-auto flex max-w-3xl flex-col gap-5" data-testid="group-trip">
        <TripHero trip={g} />
        {g.access === "full" ? <FullTrip trip={g} /> : <LimitedTrip trip={g} />}
      </div>
    </div>
  );
}

function TripHero({ trip: g }: { trip: GroupTrip }) {
  const lang = useLang();
  const dict = useT();
  const t = dict.social.trips;
  return (
    <section className="overflow-hidden rounded-[16px] border border-border bg-card shadow-[var(--shadow-card)]">
      <Link
        to={routeTo(lang, "/tours/$slug")}
        params={{ slug: g.tour.slug }}
        className="block aspect-[16/7] bg-muted"
        tabIndex={-1}
        aria-hidden
      >
        {g.tour.cover_url ? (
          <img
            src={getImageUrl(g.tour.cover_url, { width: 1200 })}
            alt=""
            className="h-full w-full object-cover"
          />
        ) : null}
      </Link>
      <div className="flex flex-col gap-2 p-5 sm:p-6">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[13px] font-semibold uppercase tracking-wide text-muted-foreground">
            {t.createTitle}
          </span>
          <TripStatusBadge status={g.status} className="py-0.5 text-[12px]" />
        </div>
        <h1 className="h2-display text-foreground">
          <Link
            to={routeTo(lang, "/tours/$slug")}
            params={{ slug: g.tour.slug }}
            className="hover:text-primary"
          >
            {g.tour.title}
          </Link>
        </h1>
        <p className="text-[15px] text-muted-foreground">
          {[g.tour.organizer, g.tour.region].filter(Boolean).join(" · ")}
        </p>
        <p className="text-[14px] text-muted-foreground">
          {t.price.replace("{price}", formatNumberIn(lang, g.tour.price_kgs))}
        </p>
        <ApproxPrice som={g.tour.price_kgs} long className="block text-[14px]" />
      </div>
    </section>
  );
}

function LimitedTrip({ trip: g }: { trip: GroupTrip }) {
  const lang = useLang();
  const t = useT().social.trips;
  const href = useRouterState({ select: (s) => s.location.href });
  const action = useTripAction();
  const fail = (e: unknown) => toast.error(socialErrorMessage(e, lang));
  const status = g.viewer.status;
  return (
    <section className="flex flex-col gap-4 rounded-[16px] border border-border bg-card p-5 shadow-[var(--shadow-card)] sm:p-6">
      <div className="flex items-center gap-3">
        <PersonAvatar person={{ first_name: g.host.first_name, avatar_url: g.host.avatar_url }} />
        <p className="text-[15px] text-foreground">
          {t.limitedText.replace("{name}", g.host.first_name ?? "")}
        </p>
      </div>
      {!g.open ? (
        <p className="text-[15px] font-semibold text-muted-foreground">{t.closed}</p>
      ) : !g.viewer.signed_in ? (
        <Link to={routeTo(lang, "/login")} search={{ redirect: href }} className={primaryBtn}>
          {t.signInToJoin}
        </Link>
      ) : status === "requested" ? (
        <p className="rounded-[12px] bg-secondary px-4 py-3 text-[15px] font-semibold text-foreground">
          {t.requested}
        </p>
      ) : (
        <button
          type="button"
          className={primaryBtn}
          disabled={action.isPending}
          data-testid="trip-join"
          onClick={() =>
            action.mutate(
              { kind: "join", code: g.code },
              {
                onSuccess: (r) =>
                  toast.success(
                    (r as { status?: string } | null)?.status === "joined" ? t.joined : t.requested,
                  ),
                onError: fail,
              },
            )
          }
        >
          {g.viewer.can_join_directly ? t.join : t.requestJoin}
        </button>
      )}
    </section>
  );
}

function FullTrip({ trip: g }: { trip: GroupTrip }) {
  const lang = useLang();
  const dict = useT();
  const t = dict.social.trips;
  const action = useTripAction();
  const { profile } = useAuth();
  const fail = (e: unknown) => toast.error(socialErrorMessage(e, lang));
  const isHost = g.viewer.is_host;
  const my = g.viewer.status;
  const [inviteOpen, setInviteOpen] = useState(false);
  const [sendOpen, setSendOpen] = useState(false);
  const {
    Part: EditSheet,
    open: editOpen,
    setOpen: setEditOpen,
    opening: editOpening,
  } = usePagePart(loadEditSheet, { failed: useT().booking.sheetFailed, id: "edit-trip" });
  const [cancelOpen, setCancelOpen] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const myTrips = useMyGroupTrips(lang, g.status === "completed");
  const mine = myTrips.data?.find((x) => x.id === g.id);
  const members = g.members ?? [];
  const link =
    typeof window === "undefined"
      ? ""
      : `${window.location.origin}${routeTo(lang, "/trips/$code").replace("$code", g.code)}`;

  const copyLink = async () => {
    try {
      if (navigator.share) {
        await navigator.share({ title: t.shareText.replace("{tour}", g.tour.title), url: link });
        return;
      }
      await navigator.clipboard.writeText(link);
      toast.success(t.linkCopied);
    } catch {
      // Closed the share sheet.
    }
  };

  const bookingStatus = g.booking?.status as BookingStatus | undefined;
  const taken = g.taken ?? 0;
  // No request yet: one for everyone, with the host's contacts.
  const canSend = isHost && g.status === "gathering" && !g.booking;
  // The organizer has not answered yet: the request follows the trip's count.
  const booked = g.booking && bookingStatus === "new" ? g.booking.people : null;
  const canResend =
    isHost &&
    booked !== null &&
    (g.status === "gathering" || g.status === "requested") &&
    booked !== taken;
  const canUpdate = isHost && !!g.booking?.can_update;
  const resend = () =>
    action.mutate(
      {
        kind: "send",
        tripId: g.id,
        name: profile?.name ?? "",
        phone: profile?.phone ?? "",
        email: null,
        comment: null,
      },
      { onSuccess: () => toast.success(t.resent), onError: fail },
    );

  return (
    <>
      <section className="flex flex-col gap-4 rounded-[16px] border border-border bg-card p-5 shadow-[var(--shadow-card)] sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="inline-flex items-center gap-2 text-[16px] font-semibold text-foreground">
            <CalendarDays className="h-5 w-5 text-primary" />
            {g.desired_date ? formatBookingDate(g.desired_date, lang) : null}
          </p>
          {isHost && g.status === "gathering" ? (
            <button
              type="button"
              className={cn(smallBtn, "border border-border bg-card hover:bg-secondary")}
              aria-busy={editOpening}
              onClick={() => setEditOpen(true)}
            >
              {editOpening ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              ) : (
                <Pencil className="h-4 w-4" />
              )}
              {t.edit}
            </button>
          ) : null}
        </div>
        <SeatsBar taken={g.taken ?? 0} seats={g.seats ?? 0} />
        {g.note ? (
          <p className="whitespace-pre-line text-[15px] text-foreground">{g.note}</p>
        ) : null}
        {g.booking ? (
          <p className="text-[14px] text-muted-foreground">
            {t.bookingStatus.replace(
              "{status}",
              dict.booking.status[g.booking.status as BookingStatus] ?? g.booking.status,
            )}
            {" · "}
            {t.bookingPeople.replace("{people}", count(lang, g.booking.people, UNITS.person))}
          </p>
        ) : null}
      </section>

      <section className="flex flex-col gap-3 rounded-[16px] border border-border bg-card p-5 shadow-[var(--shadow-card)] sm:p-6">
        <h2 className="h3-display text-foreground">{t.members}</h2>
        <ul className="flex flex-col divide-y divide-border" data-testid="trip-members">
          {members.map((m) => (
            <MemberRow key={m.id} trip={g} member={m} />
          ))}
        </ul>
        {isHost && g.open ? (
          <div className="flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              className={cn(secondaryBtn, "flex-1")}
              onClick={() => setInviteOpen(true)}
              data-testid="trip-invite"
            >
              <UserPlus className="h-4 w-4" />
              {t.invite}
            </button>
            <button
              type="button"
              className={cn(secondaryBtn, "flex-1")}
              onClick={() => void copyLink()}
            >
              <Link2 className="h-4 w-4" />
              {t.copyLink}
            </button>
          </div>
        ) : null}
      </section>

      {/* The host: one request for everyone; the member: in, out, how many. */}
      <section className="flex flex-col gap-3">
        {isHost ? (
          <>
            {g.open ? <SeatsPicker trip={g} max={g.seats ?? 4} /> : null}
            {canSend || canUpdate ? (
              <>
                <button
                  type="button"
                  className={primaryBtn}
                  onClick={() => setSendOpen(true)}
                  disabled={taken < 2 && !canUpdate}
                  data-testid="trip-send"
                >
                  <Send className="h-4 w-4" />
                  {canUpdate ? t.update : t.send}
                </button>
                <p className="text-center text-[14px] text-muted-foreground">
                  {canUpdate
                    ? t.updateText
                    : taken < 2
                      ? t.tooSmall
                      : t.sendText.replace("{people}", count(lang, taken, UNITS.person))}
                </p>
              </>
            ) : null}
            {canResend && booked !== null ? (
              <>
                <button
                  type="button"
                  className={primaryBtn}
                  onClick={resend}
                  disabled={taken < 2 || action.isPending}
                  data-testid="trip-resend"
                >
                  <RefreshCw className="h-4 w-4" />
                  {t.update}
                </button>
                <p className="text-center text-[14px] text-muted-foreground">
                  {taken < 2
                    ? t.tooSmall
                    : t.resendText
                        .replace("{booked}", count(lang, booked, UNITS.person))
                        .replace("{people}", count(lang, taken, UNITS.person))}
                </p>
              </>
            ) : null}
            {g.open ? (
              <button
                type="button"
                className={cn(secondaryBtn, "text-destructive")}
                onClick={() => setCancelOpen(true)}
              >
                <X className="h-4 w-4" />
                {t.cancelTrip}
              </button>
            ) : null}
          </>
        ) : my === "invited" ? (
          <div className="flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              className={cn(primaryBtn, "flex-1")}
              disabled={action.isPending}
              data-testid="trip-im-in"
              onClick={() =>
                action.mutate({ kind: "respond", tripId: g.id, accept: true }, { onError: fail })
              }
            >
              <Check className="h-4 w-4" />
              {t.imIn}
            </button>
            <button
              type="button"
              className={cn(secondaryBtn, "flex-1")}
              disabled={action.isPending}
              onClick={() =>
                action.mutate({ kind: "respond", tripId: g.id, accept: false }, { onError: fail })
              }
            >
              {t.decline}
            </button>
          </div>
        ) : my === "joined" ? (
          <>
            {g.open ? <SeatsPicker trip={g} /> : null}
            {g.status === "completed" &&
            mine?.booking_id &&
            mine.went &&
            !mine.reviewed &&
            (!mine.review_until || new Date(mine.review_until) > new Date()) ? (
              <button type="button" className={primaryBtn} onClick={() => setReviewing(true)}>
                <Star className="h-4 w-4" />
                {t.reviewTrip}
              </button>
            ) : null}
            {g.open ? (
              <button type="button" className={secondaryBtn} onClick={() => setLeaveOpen(true)}>
                {t.leave}
              </button>
            ) : null}
          </>
        ) : g.open ? (
          <button
            type="button"
            className={primaryBtn}
            disabled={action.isPending}
            data-testid="trip-join"
            onClick={() =>
              action.mutate(
                { kind: "join", code: g.code },
                {
                  onSuccess: (r) =>
                    toast.success(
                      (r as { status?: string } | null)?.status === "joined"
                        ? t.joined
                        : t.requested,
                    ),
                  onError: fail,
                },
              )
            }
          >
            {g.viewer.can_join_directly ? t.join : t.requestJoin}
          </button>
        ) : null}
      </section>

      {inviteOpen ? <InviteSheet trip={g} onClose={() => setInviteOpen(false)} /> : null}
      {sendOpen ? (
        <SendBookingSheet trip={g} update={canUpdate} onClose={() => setSendOpen(false)} />
      ) : null}
      {editOpen && EditSheet ? (
        <EditSheet trip={g} open={editOpen} onOpenChange={setEditOpen} />
      ) : null}
      <CancelDialog trip={g} open={cancelOpen} onOpenChange={setCancelOpen} />
      <AlertDialog open={leaveOpen} onOpenChange={setLeaveOpen}>
        <AlertDialogContent className="max-w-[420px] rounded-[16px]">
          <AlertDialogHeader>
            <AlertDialogTitle>{t.leaveConfirm}</AlertDialogTitle>
            {g.status === "accepted" ? (
              <AlertDialogDescription>{t.leaveAsk}</AlertDialogDescription>
            ) : null}
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{dict.social.profile.cancel}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() =>
                action.mutate(
                  { kind: "leave", tripId: g.id },
                  {
                    onSuccess: (r) =>
                      toast.success(
                        (r as { asked?: boolean } | null)?.asked ? t.leaveAsked : t.left,
                      ),
                    onError: fail,
                  },
                )
              }
            >
              {t.leave}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {reviewing && mine?.booking_id ? (
        <ReviewDialog
          open
          onOpenChange={(o) => !o && setReviewing(false)}
          target={{ mode: "create", bookingId: mine.booking_id }}
          tour={{ title: g.tour.title, cover_url: g.tour.cover_url }}
        />
      ) : null}
    </>
  );
}

/** A member's face, name and «и ещё N». */
function MemberWho({ member: m, label }: { member: TripMember; label: string }) {
  const t = useT().social.trips;
  return (
    <>
      <PersonAvatar person={m} />
      <span className="min-w-0">
        <span className="block truncate text-[15px] font-semibold text-foreground">{label}</span>
        {m.seats > 1 ? (
          <span className="block text-[13px] text-muted-foreground">
            {t.memberSeats.replace("{n}", String(m.seats - 1))}
          </span>
        ) : null}
      </span>
    </>
  );
}

function MemberRow({ trip: g, member: m }: { trip: GroupTrip; member: TripMember }) {
  const lang = useLang();
  const dict = useT();
  const t = dict.social.trips;
  const action = useTripAction();
  const fail = (e: unknown) => toast.error(socialErrorMessage(e, lang));
  const isHost = g.viewer.is_host;
  const label = m.is_host
    ? isHost
      ? `${firstName(m)} (${t.you}, ${t.hostSuffix})`
      : `${firstName(m)} (${t.hostSuffix})`
    : firstName(m);
  return (
    <li className="flex min-h-14 items-center gap-3 py-2">
      {m.username ? (
        <Link
          to={routeTo(lang, "/u/$username")}
          params={{ username: m.username }}
          className="flex min-w-0 flex-1 items-center gap-3 hover:text-primary"
        >
          <MemberWho member={m} label={label} />
        </Link>
      ) : (
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <MemberWho member={m} label={label} />
        </div>
      )}
      <span
        className={cn(
          "shrink-0 rounded-full px-2.5 py-0.5 text-[12px] font-semibold",
          m.status === "joined"
            ? "bg-success/12 text-success"
            : m.status === "invited"
              ? "bg-warning/15 text-warning"
              : "bg-secondary text-primary",
        )}
      >
        {t.memberStatus[m.status]}
      </span>
      {isHost && !m.is_host && g.open ? (
        m.status === "requested" ? (
          <span className="flex shrink-0 gap-1">
            <button
              type="button"
              className={cn(smallBtn, "bg-primary text-primary-foreground hover:bg-primary/90")}
              disabled={action.isPending}
              onClick={() =>
                action.mutate(
                  { kind: "approve", tripId: g.id, userId: m.id, approve: true },
                  { onError: fail },
                )
              }
            >
              {t.approve}
            </button>
            <button
              type="button"
              className={cn(smallBtn, "border border-border bg-card hover:bg-secondary")}
              disabled={action.isPending}
              onClick={() =>
                action.mutate(
                  { kind: "approve", tripId: g.id, userId: m.id, approve: false },
                  { onError: fail },
                )
              }
            >
              {t.reject}
            </button>
          </span>
        ) : (
          <button
            type="button"
            aria-label={`${t.remove}: ${firstName(m)}`}
            className={cn(smallBtn, "w-9 px-0 text-muted-foreground hover:bg-secondary")}
            disabled={action.isPending}
            onClick={() =>
              action.mutate({ kind: "remove", tripId: g.id, userId: m.id }, { onError: fail })
            }
          >
            <X className="h-4 w-4" />
          </button>
        )
      ) : null}
    </li>
  );
}

/** «Только я» / «Я и ещё N» — up to three people without an account. */
function SeatsPicker({ trip: g, max = 4 }: { trip: GroupTrip; max?: number }) {
  const lang = useLang();
  const t = useT().social.trips;
  const action = useTripAction();
  const seats = g.viewer.seats ?? 1;
  const set = (n: number) =>
    action.mutate(
      { kind: "seats", tripId: g.id, seats: n },
      { onError: (e) => toast.error(socialErrorMessage(e, lang)) },
    );
  return (
    <div className="flex items-center justify-between gap-3 rounded-[16px] border border-border bg-card p-4">
      <span className="text-[15px] font-semibold text-foreground">{t.mySeats}</span>
      <span className="flex items-center gap-3">
        <button
          type="button"
          aria-label="−"
          disabled={seats <= 1 || action.isPending}
          onClick={() => set(seats - 1)}
          className="flex h-10 w-10 items-center justify-center rounded-[12px] border border-border bg-card hover:bg-secondary disabled:opacity-40"
        >
          <Minus className="h-4 w-4" />
        </button>
        <output className="min-w-[7ch] text-center text-[15px] font-semibold text-foreground">
          {seats === 1 ? t.seatsSelf : t.seatsWithOthers.replace("{n}", String(seats - 1))}
        </output>
        <button
          type="button"
          aria-label="+"
          disabled={seats >= max || action.isPending}
          onClick={() => set(seats + 1)}
          className="flex h-10 w-10 items-center justify-center rounded-[12px] border border-border bg-card hover:bg-secondary disabled:opacity-40"
        >
          <Plus className="h-4 w-4" />
        </button>
      </span>
    </div>
  );
}

/** Invite friends: a list with checkboxes; the link for everyone else. */
function InviteSheet({ trip: g, onClose }: { trip: GroupTrip; onClose: () => void }) {
  const lang = useLang();
  const t = useT().social.trips;
  const friends = useMyFriends();
  const action = useTripAction();
  const inTrip = new Set((g.members ?? []).map((m) => m.id));
  const list = (friends.data ?? []).filter((f) => !inTrip.has(f.id));
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const link =
    typeof window === "undefined"
      ? ""
      : `${window.location.origin}${routeTo(lang, "/trips/$code").replace("$code", g.code)}`;
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side="right"
        className="flex w-full flex-col gap-0 overflow-y-auto p-0 sm:max-w-[420px]"
      >
        <SheetHeader className="space-y-1 border-b border-border p-6 pr-12 text-left">
          <SheetTitle className="text-[22px] font-bold text-foreground">{t.inviteTitle}</SheetTitle>
          <SheetDescription className="text-[15px] text-muted-foreground">
            {g.tour.title}
          </SheetDescription>
        </SheetHeader>
        <div className="flex flex-1 flex-col gap-4 p-6">
          {friends.isPending ? <ListSkeleton count={2} /> : null}
          {!friends.isPending && list.length === 0 ? (
            <p className="text-[15px] text-muted-foreground">{t.noFriendsToInvite}</p>
          ) : null}
          <ul className="flex flex-col divide-y divide-border">
            {list.map((f) => (
              <li key={f.id}>
                <label className="flex min-h-14 cursor-pointer items-center gap-3 py-2">
                  <input
                    type="checkbox"
                    className="h-5 w-5 accent-[var(--primary)]"
                    checked={chosen.has(f.id)}
                    data-testid={`invite-${f.username}`}
                    onChange={(e) =>
                      setChosen((s) => {
                        const next = new Set(s);
                        if (e.target.checked) next.add(f.id);
                        else next.delete(f.id);
                        return next;
                      })
                    }
                  />
                  <PersonAvatar person={f} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-semibold text-foreground">
                      {f.name}
                    </span>
                    <span className="block truncate text-[13px] text-muted-foreground">
                      @{f.username}
                    </span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <button
            type="button"
            className={cn(secondaryBtn, "mt-auto")}
            onClick={() =>
              void navigator.clipboard
                .writeText(link)
                .then(() => toast.success(t.linkCopied))
                .catch(() => {})
            }
          >
            <Copy className="h-4 w-4" />
            {t.linkForOthers}
          </button>
        </div>
        <div className="sticky bottom-0 border-t border-border bg-card p-6 pb-[max(1.5rem,var(--safe-bottom))]">
          <button
            type="button"
            className={cn(primaryBtn, "w-full")}
            disabled={chosen.size === 0 || action.isPending}
            data-testid="invite-send"
            onClick={() =>
              action.mutate(
                { kind: "invite", tripId: g.id, userIds: [...chosen] },
                {
                  onSuccess: () => {
                    toast.success(t.inviteDone);
                    onClose();
                  },
                  onError: (e) => toast.error(socialErrorMessage(e, lang)),
                },
              )
            }
          >
            {action.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <UserPlus className="h-4 w-4" />
            )}
            {t.invite}
          </button>
        </div>
      </SheetContent>
    </Sheet>
  );
}

/** One request for everyone: the host's contacts, prefilled (as in BookingSheet). */
function SendBookingSheet({
  trip: g,
  update,
  onClose,
}: {
  trip: GroupTrip;
  update: boolean;
  onClose: () => void;
}) {
  const lang = useLang();
  const dict = useT();
  const t = dict.social.trips;
  const b = dict.booking;
  const { user, profile } = useAuth();
  const action = useTripAction();
  const [name, setName] = useState(profile?.name ?? "");
  const [phone, setPhone] = useState(profile?.phone ?? "");
  const [email, setEmail] = useState(contactEmail(user?.email));
  const [comment, setComment] = useState("");
  const [error, setError] = useState<string | null>(null);
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    action.mutate(
      {
        kind: "send",
        tripId: g.id,
        name: name.trim(),
        phone: phone.trim(),
        email: email.trim() || null,
        comment: comment.trim() || null,
      },
      {
        onSuccess: () => {
          toast.success(t.sent);
          onClose();
        },
        onError: (err) => setError(socialErrorMessage(err, lang)),
      },
    );
  };
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side="right"
        className="flex w-full flex-col gap-0 overflow-y-auto p-0 sm:max-w-[480px]"
      >
        <form onSubmit={onSubmit} noValidate className="flex flex-1 flex-col">
          <SheetHeader className="space-y-1 border-b border-border p-6 pr-12 text-left">
            <SheetTitle className="text-[22px] font-bold text-foreground">
              {update ? t.update : t.sendTitle}
            </SheetTitle>
            <SheetDescription className="text-[15px] text-muted-foreground">
              {update
                ? t.updateText
                : t.sendText.replace("{people}", count(lang, g.taken ?? 0, UNITS.person))}
            </SheetDescription>
          </SheetHeader>
          <div className="flex flex-1 flex-col gap-5 p-6">
            {error ? <FormAlert>{error}</FormAlert> : null}
            <Field id="tb-name" label={b.name}>
              <TextInput
                id="tb-name"
                autoComplete="name"
                value={name}
                maxLength={120}
                onChange={(e) => setName(e.target.value)}
              />
            </Field>
            <Field id="tb-phone" label={b.phone}>
              <TextInput
                id="tb-phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                placeholder={b.phonePlaceholder}
                value={phone}
                maxLength={24}
                onChange={(e) => setPhone(e.target.value)}
              />
            </Field>
            <Field id="tb-email" label={b.email}>
              <TextInput
                id="tb-email"
                type="email"
                inputMode="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </Field>
            {!update ? (
              <Field id="tb-comment" label={b.comment}>
                <textarea
                  id="tb-comment"
                  rows={3}
                  value={comment}
                  maxLength={600}
                  onChange={(e) => setComment(e.target.value)}
                  className="w-full resize-y rounded-[12px] border border-input bg-card px-4 py-3 text-[16px] text-foreground transition-colors duration-150 placeholder:text-muted-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20"
                />
              </Field>
            ) : null}
          </div>
          <div className="sticky bottom-0 flex flex-col gap-2 border-t border-border bg-card p-6 pb-[max(1.5rem,var(--safe-bottom))]">
            <p className="text-[14px] text-muted-foreground">{b.payDirect}</p>
            <SubmitButton loading={action.isPending}>{t.sendSubmit}</SubmitButton>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}

function CancelDialog({
  trip: g,
  open,
  onOpenChange,
}: {
  trip: GroupTrip;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const lang = useLang();
  const dict = useT();
  const t = dict.social.trips;
  const action = useTripAction();
  const [reason, setReason] = useState("");
  const withBooking =
    !!g.booking && (g.booking.status === "new" || g.booking.status === "accepted");
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="max-w-[440px] rounded-[16px]">
        <AlertDialogHeader>
          <AlertDialogTitle>{t.cancelTitle}</AlertDialogTitle>
          <AlertDialogDescription>
            {withBooking ? t.cancelWithBooking : t.cancelText}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {withBooking ? (
          <label className="flex flex-col gap-1.5 text-[15px] font-semibold text-foreground">
            {t.reason}
            <textarea
              rows={3}
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="w-full resize-y rounded-[12px] border border-input bg-card px-4 py-3 text-[16px] font-normal text-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20"
            />
          </label>
        ) : null}
        <AlertDialogFooter>
          <AlertDialogCancel>{t.keep}</AlertDialogCancel>
          <AlertDialogAction
            disabled={withBooking && !reason.trim()}
            onClick={() =>
              action.mutate(
                { kind: "cancel", tripId: g.id, reason: reason.trim() || null },
                {
                  onSuccess: () => toast.success(t.cancelled),
                  onError: (e) => toast.error(socialErrorMessage(e, lang)),
                },
              )
            }
          >
            {t.cancelTrip}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

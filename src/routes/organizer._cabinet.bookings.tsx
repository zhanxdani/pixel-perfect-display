import { createFileRoute, Link } from "@tanstack/react-router";
import {
  CalendarDays,
  ChevronDown,
  ChevronRight,
  FileText,
  Inbox,
  MessageCircle,
  Users,
} from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { BookingStatusBadge } from "@/components/booking/BookingStatusBadge";
import { BookingChatSheet } from "@/components/booking/BookingChat";
import { OrganizerBookingSheet } from "@/components/booking/OrganizerBookingSheet";
import { StatusFilter } from "@/components/booking/StatusFilter";
import { LeagueDiscountNote } from "@/components/xp/LeagueDiscountNote";
import { ErrorBlock } from "@/components/LoadingBlock";
import ru from "@/i18n/ru";
import {
  formatBookingDate,
  useOrganizerBookings,
  type BookingStatus,
  type OrganizerBooking,
} from "@/lib/booking";
import { useChatUnread } from "@/lib/bookingChat";
import { useMyOrganizer } from "@/lib/organizer";
import { useOrganizerGroups, type OrganizerGroup } from "@/lib/social";
import { useOrganizerXpMarks } from "@/lib/xpMarks";
import { cn } from "@/lib/utils";
import { ListSkeleton } from "@/components/Skeletons";
import { noindex } from "@/lib/seo";
import { useFlag } from "@/lib/siteFlags";
import type { LeagueCode } from "@/lib/leagues";
import { useOrganizerBookingLeagues } from "@/lib/xp";
import { LeagueBadge } from "@/components/xp/LeagueBadge";
import { CabinetHomesTabs } from "@/components/homes/host/CabinetHomesTabs";
import { HostHomeRequests } from "@/components/homes/host/HostHomeRequests";
import { useHostNewHomeRequests, useIsHomeHost } from "@/lib/homes";

const t = ru.cabinet.organizer.bookings;

export const Route = createFileRoute("/organizer/_cabinet/bookings")({
  // ?id= opens a booking; ?chat= its chat (docs/booking-chat.md): the Telegram button comes here.
  // ?tab=homes: the requests on the nomad homes (docs/nomad-homes.md).
  validateSearch: (
    search: Record<string, unknown>,
  ): { id?: string; chat?: string; tab?: "homes" } => ({
    ...(typeof search["id"] === "string" ? { id: search["id"] } : {}),
    ...(typeof search["chat"] === "string" ? { chat: search["chat"] } : {}),
    ...(search["tab"] === "homes" ? { tab: "homes" as const } : {}),
  }),
  head: () => ({
    meta: [{ title: `${t.title} — Tourricon` }, noindex()],
  }),
  component: OrganizerBookingsPage,
});

const shortDate = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long" });

function OrganizerBookingsPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  // «Дом кочевника» (docs/nomad-homes.md): an approved host sees the tabs «Туры / Дома».
  const isHost = useIsHomeHost();
  const newHomeRequests = useHostNewHomeRequests(isHost);
  const tabs = isHost ? (
    <CabinetHomesTabs
      active={search.tab === "homes" ? "homes" : "tours"}
      onSelect={(tab) => void navigate({ search: tab === "homes" ? { tab } : {}, replace: true })}
      labels={{ tours: ru.hostHomes.requests.tabTours, homes: ru.hostHomes.requests.tabHomes }}
      label={ru.hostHomes.requests.tabsLabel}
      homesBadge={newHomeRequests}
    />
  ) : null;
  if (isHost && search.tab === "homes") {
    return (
      <div className="flex flex-col gap-6">
        <h1 className="h2-display text-foreground">{t.title}</h1>
        {tabs}
        <HostHomeRequests />
      </div>
    );
  }
  return <TourBookings tabs={tabs} />;
}

function TourBookings({ tabs }: { tabs: ReactNode }) {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const organizer = useMyOrganizer();
  const bookings = useOrganizerBookings();
  // «Группа друзей» (docs/social.md): nothing before the migration.
  const groups = useOrganizerGroups(!!bookings.data?.length).data;
  // «Турист отметил тур состоявшимся» (docs/xp.md): nothing before the migration.
  const xpMarks = useOrganizerXpMarks(!!bookings.data?.length).data;
  const [status, setStatus] = useState<BookingStatus | "all">("all");
  const [tourId, setTourId] = useState<string>("all");

  // The open booking is kept in the URL so it survives refresh and can be linked.
  const selected = bookings.data?.find((b) => b.id === search.id) ?? null;
  const select = (id: string | undefined) =>
    void navigate({ search: id ? { id } : {}, replace: true });
  // The chat opens instead of the booking's panel; closing it brings the panel back.
  const chatBooking = bookings.data?.find((b) => b.id === search.chat) ?? null;
  const openChat = (id: string) => void navigate({ search: { chat: id }, replace: true });
  const unread = useChatUnread().data?.by_booking ?? {};
  // Reply templates (docs/booking-chat.md, «Шаблоны ответов»).
  const templatesOn = useFlag("reply_templates");

  const tours = useMemo(() => {
    const map = new Map<string, string>();
    for (const b of bookings.data ?? []) if (b.tour) map.set(b.tour.id, b.tour.title);
    return [...map].sort((a, b) => a[1].localeCompare(b[1], "ru"));
  }, [bookings.data]);

  const byTour = (bookings.data ?? []).filter((b) => tourId === "all" || b.tour?.id === tourId);
  const counts = useMemo(() => {
    const c: Partial<Record<BookingStatus | "all", number>> = { all: byTour.length };
    for (const b of byTour) c[b.status] = (c[b.status] ?? 0) + 1;
    return c;
  }, [byTour]);
  const visible = byTour.filter((b) => status === "all" || b.status === status);
  // The travellers' leagues at their names (docs/xp.md; flag «battle»): one request.
  const leagues = useOrganizerBookingLeagues(visible.map((b) => b.id));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="h2-display text-foreground">{t.title}</h1>
        {templatesOn ? (
          <Link
            to="/organizer/templates"
            data-testid="reply-templates-link"
            className="inline-flex h-10 items-center gap-2 rounded-[12px] border border-border bg-card px-4 text-[14px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary"
          >
            <FileText className="h-4 w-4 text-primary" aria-hidden />
            {ru.replyTemplates.bookingsLink}
          </Link>
        ) : null}
      </div>
      {tabs}

      {bookings.isPending ? (
        <ListSkeleton />
      ) : bookings.isError ? (
        <ErrorBlock onRetry={() => void bookings.refetch()} />
      ) : bookings.data.length === 0 ? (
        <div className="flex flex-col items-start gap-4 rounded-[16px] border border-border bg-card p-8 shadow-[var(--shadow-card)] md:p-10">
          <span className="flex h-12 w-12 items-center justify-center rounded-[12px] bg-secondary text-primary">
            <Inbox className="h-6 w-6" />
          </span>
          <div>
            <h2 className="h2-display text-foreground">{t.emptyTitle}</h2>
            <p className="mt-2 max-w-md text-[15px] text-muted-foreground">{t.emptyText}</p>
          </div>
        </div>
      ) : (
        <>
          <div className="flex flex-col gap-3">
            {tours.length > 1 ? (
              <label className="relative max-w-sm">
                <span className="sr-only">{t.tourFilter}</span>
                <select
                  value={tourId}
                  onChange={(e) => setTourId(e.target.value)}
                  className="h-11 w-full appearance-none rounded-[12px] border border-input bg-card px-4 pr-11 text-[15px] text-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20"
                >
                  <option value="all">{t.allTours}</option>
                  {tours.map(([id, title]) => (
                    <option key={id} value={id}>
                      {title}
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
              </label>
            ) : null}
            <StatusFilter value={status} onChange={setStatus} counts={counts} />
          </div>

          {visible.length === 0 ? (
            <p className="rounded-[16px] border border-dashed border-border bg-card px-5 py-6 text-[15px] text-muted-foreground">
              {t.emptyFiltered}
            </p>
          ) : (
            <ul className="flex flex-col gap-3">
              {visible.map((b) => (
                <li key={b.id}>
                  <BookingRow
                    booking={b}
                    group={groups?.get(b.id) ?? null}
                    unread={unread[b.id] ?? 0}
                    league={leagues[b.id] ?? null}
                    xpDisputable={b.status === "completed" && !!xpMarks?.get(b.id)?.can_dispute}
                    onOpen={() => select(b.id)}
                  />
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      <OrganizerBookingSheet
        booking={selected}
        group={selected ? (groups?.get(selected.id) ?? null) : null}
        organizerName={organizer.data?.display_name ?? ""}
        onClose={() => select(undefined)}
        onChat={openChat}
      />
      <BookingChatSheet
        booking={
          chatBooking
            ? {
                id: chatBooking.id,
                tour_title: chatBooking.tour?.title ?? "",
                desired_date: chatBooking.desired_date,
                reply: {
                  name: chatBooking.contact_name,
                  tour: chatBooking.tour?.title ?? "",
                  date: chatBooking.desired_date,
                  meetingPoint: chatBooking.tour?.start_point ?? null,
                  language: chatBooking.language,
                },
              }
            : null
        }
        onClose={() => select(search.chat)}
      />
    </div>
  );
}

function BookingRow({
  booking: b,
  group,
  unread,
  league,
  xpDisputable,
  onOpen,
}: {
  booking: OrganizerBooking;
  group: OrganizerGroup | null;
  /** Unread messages of the booking's chat. */
  unread: number;
  /** The traveller's league (docs/xp.md): its mark at the name. */
  league: LeagueCode | null;
  /** The traveller marked the tour «Состоялся» and it can still be disputed. */
  xpDisputable: boolean;
  onOpen: () => void;
}) {
  const isNew = b.status === "new";
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        "flex w-full items-center gap-4 rounded-[16px] border bg-card p-4 text-left shadow-[var(--shadow-card)] transition-shadow duration-150 hover:shadow-[var(--shadow-card-hover)] md:p-5",
        isNew ? "border-warning/40" : "border-border",
      )}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          {isNew ? (
            <span className="h-2 w-2 shrink-0 rounded-full bg-destructive" aria-hidden />
          ) : null}
          <span className="text-[16px] font-bold text-foreground">{b.contact_name}</span>
          {league ? <LeagueBadge league={league} size="sm" showName={false} /> : null}
          <BookingStatusBadge status={b.status} className="px-2 py-0.5 text-[12px]" />
          {group ? (
            <span
              className="inline-flex items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-[12px] font-semibold text-primary"
              data-testid="organizer-group-badge"
            >
              <Users className="h-3.5 w-3.5" aria-hidden />
              {t.group.replace("{count}", String(b.participants_count))}
            </span>
          ) : null}
          {xpDisputable ? (
            <span
              className="rounded-full bg-warning/15 px-2 py-0.5 text-[12px] font-semibold text-foreground"
              data-testid="xp-mark-badge"
            >
              {t.xpMark.badge}
            </span>
          ) : null}
          {unread > 0 ? (
            <span
              data-testid="booking-row-unread"
              className="inline-flex items-center gap-1 rounded-full bg-destructive px-2 py-0.5 text-[12px] font-bold text-white"
            >
              <MessageCircle className="h-3.5 w-3.5" aria-hidden />
              {unread}
              <span className="sr-only">
                {ru.booking.chat.newBadge.replace("{n}", String(unread))}
              </span>
            </span>
          ) : null}
          {b.language !== "ru" ? (
            <span
              title={t.language.replace("{lang}", ru.langNames[b.language])}
              className="rounded-full bg-secondary px-2 py-0.5 text-[12px] font-semibold uppercase text-primary"
            >
              <span aria-hidden>{b.language}</span>
              <span className="sr-only">
                {t.language.replace("{lang}", ru.langNames[b.language])}
              </span>
            </span>
          ) : null}
        </div>
        <p className="truncate text-[15px] text-muted-foreground">
          {b.tour?.title ?? ru.booking.tourUnavailable}
        </p>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[14px] text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <CalendarDays className="h-4 w-4" />
            {formatBookingDate(b.desired_date)}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Users className="h-4 w-4" />
            {ru.booking.people.replace("{count}", String(b.participants_count))}
          </span>
          <span>{t.received.replace("{date}", shortDate.format(new Date(b.created_at)))}</span>
        </div>
        {b.league_discount ? <LeagueDiscountNote snapshot={b.league_discount} compact /> : null}
      </div>
      <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" />
    </button>
  );
}

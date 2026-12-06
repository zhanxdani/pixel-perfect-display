import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { Bell, CheckCheck, Trophy } from "lucide-react";
import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { SectionTitle } from "@/components/account/EmptyState";
import { accountPath } from "@/components/account/paths";
import { ListSkeleton } from "@/components/Skeletons";
import { fill } from "@/components/social/FeedList";
import { secondaryBtn, smallBtn } from "@/components/social/ProfileActions";
import { PersonAvatar, TimeAgo } from "@/components/social/SocialBits";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { routeTo, useLang, useT } from "@/i18n";
import {
  canGoTogether,
  firstName,
  useMarkNotificationsRead,
  useNotifications,
  useSocialCounts,
  type SocialNotification,
} from "@/lib/social";
import { cn } from "@/lib/utils";
import { departureDate } from "@/lib/departures";
import { xpBellHref, xpBellText } from "@/lib/xpSocial";

const CreateTripSheet = lazy(() =>
  import("@/components/social/CreateTripSheet").then((m) => ({ default: m.CreateTripSheet })),
);

/** Where a notification leads. */
function target(n: SocialNotification, lang: ReturnType<typeof useLang>) {
  if (n.trip?.code)
    return { to: routeTo(lang, "/trips/$code"), params: { code: n.trip.code } } as const;
  if (n.kind === "friend_request")
    return { to: accountPath(lang, "friends"), search: { tab: "friends" as const } } as const;
  if (n.kind === "friend_accepted" && n.actor?.username) {
    return { to: routeTo(lang, "/u/$username"), params: { username: n.actor.username } } as const;
  }
  // «Освободилось место»: the tour page opens the form with that departure.
  if (n.kind === "seat_free" && n.tour?.slug && n.data.departure_id)
    return {
      to: routeTo(lang, "/tours/$slug"),
      params: { slug: n.tour.slug },
      search: { departure: n.data.departure_id },
    } as const;
  if (n.tour?.slug)
    return { to: routeTo(lang, "/tours/$slug"), params: { slug: n.tour.slug } } as const;
  return null;
}

function NotificationItem({
  n,
  onOpen,
}: {
  n: SocialNotification;
  onOpen: (n: SocialNotification) => void;
}) {
  const lang = useLang();
  const dict = useT();
  const t = dict.social.notifications;
  const [collecting, setCollecting] = useState(false);
  if (n.kind === "xp") {
    // An experience event (docs/xp.md): no person, its page may be /battle or
    // /account/xp — a plain link.
    return (
      <li
        className={cn("flex flex-col gap-2 px-4 py-3", !n.read_at && "bg-secondary/40")}
        data-testid="notification"
      >
        <a
          href={xpBellHref(n.data, lang)}
          onClick={() => onOpen(n)}
          className="flex items-start gap-3 hover:text-primary"
          data-testid="notification-xp"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-secondary text-primary">
            <Trophy className="h-5 w-5" aria-hidden />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] leading-snug text-foreground">
              {xpBellText(n.data, dict.xpSocial.bell, lang)}
            </span>
            <TimeAgo iso={n.created_at} />
          </span>
          {!n.read_at ? (
            <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-primary" aria-hidden />
          ) : null}
        </a>
      </li>
    );
  }
  const name = <span className="font-semibold text-foreground">{firstName(n.actor)}</span>;
  const tour = <span className="font-semibold text-foreground">{n.tour?.title ?? ""}</span>;
  let template: string;
  if (n.kind === "trip_status") {
    template =
      n.data.status === "cancelled" && n.data.tour_deleted
        ? t.status.cancelledTourDeleted
        : (t.status[(n.data.status ?? "accepted") as keyof typeof t.status] ?? t.status.accepted);
  } else if (n.kind === "trip_member_left" && n.data.ask) {
    template = t.kinds.trip_member_ask;
  } else {
    template = t.kinds[n.kind];
  }
  const to = target(n, lang);
  const content: ReactNode = (
    <>
      <PersonAvatar person={n.actor} />
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] leading-snug text-muted-foreground">
          {fill(template, {
            name,
            tour,
            date: n.data.starts_on ? departureDate(lang, n.data.starts_on) : "",
          })}
        </span>
        <TimeAgo iso={n.created_at} />
      </span>
      {!n.read_at ? (
        <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-primary" aria-hidden />
      ) : null}
    </>
  );
  return (
    <li
      className={cn("flex flex-col gap-2 px-4 py-3", !n.read_at && "bg-secondary/40")}
      data-testid="notification"
    >
      {to ? (
        <Link
          {...to}
          onClick={() => onOpen(n)}
          className="flex items-start gap-3 hover:text-primary"
        >
          {content}
        </Link>
      ) : (
        <div className="flex items-start gap-3">{content}</div>
      )}
      {n.kind === "wish_match" && n.tour && canGoTogether(n.tour) ? (
        <>
          <button
            type="button"
            className={cn(
              smallBtn,
              "ml-[52px] self-start bg-primary text-primary-foreground hover:bg-primary/90",
            )}
            onClick={() => setCollecting(true)}
          >
            {t.collectTrip}
          </button>
          {collecting ? (
            <Suspense fallback={null}>
              <CreateTripSheet
                tour={{
                  id: n.tour.id,
                  title: n.tour.title,
                  min_participants: n.tour.min_participants,
                  max_participants: n.tour.max_participants,
                }}
                open={collecting}
                onOpenChange={setCollecting}
              />
            </Suspense>
          ) : null}
        </>
      ) : null}
    </li>
  );
}

/** The list: the sheet on a computer, the page on a phone. */
export function NotificationsList({ onNavigate }: { onNavigate?: () => void }) {
  const lang = useLang();
  const t = useT().social.notifications;
  const list = useNotifications(lang);
  const mark = useMarkNotificationsRead();
  const unread = useSocialCounts().data?.unread ?? 0;
  const items = list.data?.pages.flatMap((p) => p?.items ?? []) ?? [];
  const open = (n: SocialNotification) => {
    if (!n.read_at) mark.mutate([n.id]);
    onNavigate?.();
  };
  if (list.isPending) return <ListSkeleton count={2} />;
  return (
    <div className="flex flex-col gap-4">
      {unread > 0 ? (
        <button
          type="button"
          className={cn(secondaryBtn, "self-start")}
          disabled={mark.isPending}
          onClick={() => mark.mutate(null)}
          data-testid="notifications-read-all"
        >
          <CheckCheck className="h-4 w-4" />
          {t.readAll}
        </button>
      ) : null}
      {items.length === 0 ? (
        <p className="rounded-[16px] border border-dashed border-border bg-card px-5 py-6 text-[15px] text-muted-foreground">
          {t.empty}
        </p>
      ) : (
        <ul className="divide-y divide-border overflow-hidden rounded-[16px] border border-border bg-card shadow-[var(--shadow-card)]">
          {items.map((n) => (
            <NotificationItem key={n.id} n={n} onOpen={open} />
          ))}
        </ul>
      )}
      {list.hasNextPage ? (
        <button
          type="button"
          className={cn(secondaryBtn, "self-center")}
          onClick={() => void list.fetchNextPage()}
        >
          {t.showMore}
        </button>
      ) : null}
    </div>
  );
}

/** /account/notifications: the bell's list as a page (phones). */
export function NotificationsPage() {
  const t = useT().social.notifications;
  const on = useSocialCounts();
  return (
    <div>
      <SectionTitle>{t.title}</SectionTitle>
      <div className="mt-6">
        {on.isPending ? <ListSkeleton count={2} /> : on.data ? <NotificationsList /> : null}
      </div>
    </div>
  );
}

/**
 * The bell in the header (signed-in, social features on): the unread count in
 * the tab bar's badge style. A computer opens the sheet, a phone the page.
 */
export function NotificationsBell({
  inverted = false,
  className,
}: {
  inverted?: boolean;
  className?: string;
}) {
  const lang = useLang();
  const t = useT().social.notifications;
  const counts = useSocialCounts().data;
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  // A notification led to another page (or a trip was gathered from one): close.
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  useEffect(() => setOpen(false), [pathname]);
  if (!counts) return null;
  const n = counts.unread;
  const label = n > 0 ? `${t.bell}, ${t.unread.replace("{count}", String(n))}` : t.bell;
  return (
    <>
      <button
        type="button"
        aria-label={label}
        title={t.bell}
        data-testid="notifications-bell"
        onClick={() => {
          if (window.matchMedia("(min-width: 768px)").matches) setOpen(true);
          else void navigate({ to: accountPath(lang, "notifications") });
        }}
        className={cn(
          "relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2",
          inverted
            ? "text-primary-foreground hover:bg-primary-foreground/15 focus-visible:outline-primary-foreground"
            : "text-foreground hover:bg-secondary focus-visible:outline-primary",
          className,
        )}
      >
        <Bell className="h-[18px] w-[18px]" strokeWidth={1.75} />
        {n > 0 ? (
          <span
            aria-hidden
            className="absolute right-0.5 top-0.5 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold leading-none text-primary-foreground"
          >
            {n > 9 ? "9+" : n}
          </span>
        ) : null}
      </button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          side="right"
          className="flex w-full flex-col gap-0 overflow-y-auto p-0 sm:max-w-[440px]"
        >
          <SheetHeader className="space-y-1 border-b border-border p-6 pr-12 text-left">
            <SheetTitle className="text-[22px] font-bold text-foreground">{t.title}</SheetTitle>
            <SheetDescription className="sr-only">{label}</SheetDescription>
          </SheetHeader>
          <div className="p-6">
            {open ? <NotificationsList onNavigate={() => setOpen(false)} /> : null}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}

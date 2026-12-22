import { createFileRoute, Link, Outlet, useNavigate } from "@tanstack/react-router";
import {
  BadgePercent,
  Home,
  Inbox,
  Map,
  MessageSquareText,
  MessagesSquare,
  Percent,
  Tent,
  UserRound,
} from "lucide-react";
import { useEffect, useRef } from "react";
import { ModeBadge } from "@/components/auth/ModeBadge";
import { RequireRole } from "@/components/auth/RequireRole";
import { ErrorBlock, LoadingBlock } from "@/components/LoadingBlock";
import ru from "@/i18n/ru";
import { useOrganizerNewBookingsCount } from "@/lib/booking";
import { useAuth } from "@/lib/auth";
import { setActiveMode } from "@/lib/mode";
import { useMyOrganizer } from "@/lib/organizer";
import { cn } from "@/lib/utils";
import { noindex } from "@/lib/seo";
import { useChatUnread } from "@/lib/bookingChat";
import { useSocialCounts } from "@/lib/social";
import { useMessagesUnread } from "@/lib/teamChat";
import { useFlag } from "@/lib/siteFlags";
import { useHomeHostState, useHomesOn, useHostNewHomeRequests } from "@/lib/homes";

export const Route = createFileRoute("/organizer/_cabinet")({
  head: () => ({ meta: [noindex()] }),
  component: () => (
    <RequireRole need="organizer">
      <OrganizerCabinetLayout />
    </RequireRole>
  ),
});

const t = ru.cabinet.organizer.nav;

const items = [
  { to: "/organizer", label: t.home, icon: Home, exact: true },
  { to: "/organizer/bookings", label: t.bookings, icon: Inbox, exact: false },
  { to: "/organizer/tours", label: t.tours, icon: Map, exact: false },
  // «Дом кочевника» (docs/nomad-homes.md): behind the flag nomad_homes.
  { to: "/organizer/homes", label: ru.hostHomes.nav, icon: Tent, exact: false },
  { to: "/organizer/reviews", label: t.reviews, icon: MessageSquareText, exact: false },
  // The chat with the Tourricon team and with friends (docs/team-chat.md).
  { to: "/organizer/messages", label: t.messages, icon: MessagesSquare, exact: false },
  { to: "/organizer/profile", label: t.profile, icon: UserRound, exact: false },
  { to: "/organizer/plan", label: t.plan, icon: BadgePercent, exact: false },
  // Behind the flag league_discounts (docs/xp.md, «Награды»).
  { to: "/organizer/discounts", label: ru.leagueDiscounts.nav, icon: Percent, exact: false },
] as const;

function OrganizerCabinetLayout() {
  const navigate = useNavigate();
  const organizer = useMyOrganizer();
  // «Дом кочевника» (docs/nomad-homes.md): the section and the host's new requests.
  const homesOn = useHomesOn();
  const isHost = !!useHomeHostState(homesOn).data?.is_host;
  const newHomeRequests = useHostNewHomeRequests(homesOn && isHost);
  // New bookings and unread messages in their chats (docs/booking-chat.md).
  const newCount =
    (useOrganizerNewBookingsCount().data ?? 0) +
    (useChatUnread().data?.organizer ?? 0) +
    newHomeRequests;
  const messages = useMessagesUnread(!!useSocialCounts().data);
  const needsOnboarding = organizer.isSuccess && !organizer.data;
  const { profile, refreshProfile } = useAuth();
  const discountsOn = useFlag("league_discounts");

  // Opened /organizer (e.g. from an email link) while in tourist mode — switch
  // automatically, once on entry. Not on later changes: switching to the
  // tourist mode from here must not be undone before the page leaves.
  const autoSwitchChecked = useRef(false);
  useEffect(() => {
    if (autoSwitchChecked.current || !profile) return;
    autoSwitchChecked.current = true;
    if (profile.active_mode !== "tourist" || !profile.organizer_id) return;
    void setActiveMode("organizer")
      .then(refreshProfile)
      .catch((err) => console.error("[mode] auto-switch failed", err));
  }, [profile, refreshProfile]);

  useEffect(() => {
    if (needsOnboarding) void navigate({ to: "/organizer/onboarding", replace: true });
  }, [needsOnboarding, navigate]);

  if (organizer.isError) {
    return (
      <div className="container-page section-y">
        <ErrorBlock onRetry={() => void organizer.refetch()} />
      </div>
    );
  }
  if (!organizer.data) {
    return (
      <div className="container-page section-y">
        <LoadingBlock />
      </div>
    );
  }

  return (
    <div className="container-page py-8 md:py-12">
      <div className="grid gap-6 md:grid-cols-[232px_minmax(0,1fr)] md:gap-10">
        <aside className="hidden md:block">
          <nav aria-label={t.label} className="sticky top-28">
            <p className="mb-3 truncate px-3 text-[14px] font-semibold text-muted-foreground">
              {organizer.data.display_name}
            </p>
            <ul className="flex flex-col gap-1">
              {items
                .filter(({ to }) => discountsOn || to !== "/organizer/discounts")
                .filter(({ to }) => homesOn || to !== "/organizer/homes")
                .map(({ to, label, icon: Icon, exact }) => (
                  <li key={to}>
                    <Link
                      to={to}
                      activeOptions={{ exact }}
                      className="flex h-11 items-center gap-3 rounded-[12px] px-3 text-[15px] font-medium text-muted-foreground transition-colors duration-150 hover:bg-secondary hover:text-foreground data-[status=active]:bg-secondary data-[status=active]:font-semibold data-[status=active]:text-primary"
                    >
                      <Icon className="h-5 w-5 shrink-0" />
                      {label}
                      {to === "/organizer/bookings" && newCount > 0 ? (
                        <CountBadge count={newCount} className="ml-auto" />
                      ) : null}
                      {to === "/organizer/messages" && messages > 0 ? (
                        <CountBadge
                          count={messages}
                          label={ru.social.messages.unread.replace("{n}", String(messages))}
                          className="ml-auto"
                        />
                      ) : null}
                    </Link>
                  </li>
                ))}
            </ul>
          </nav>
        </aside>

        <div className="min-w-0">
          <ModeBadge mode="organizer" />
          <Outlet />
        </div>
      </div>
    </div>
  );
}

function CountBadge({
  count,
  label,
  className,
}: {
  count: number;
  label?: string;
  className?: string;
}) {
  return (
    <span
      aria-label={label ?? ru.cabinet.organizer.bookings.newBadge.replace("{count}", String(count))}
      className={cn(
        "inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-destructive px-1.5 text-[11px] font-bold leading-none text-destructive-foreground",
        className,
      )}
    >
      {count > 99 ? "99+" : count}
    </span>
  );
}

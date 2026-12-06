import { Link, Outlet } from "@tanstack/react-router";
import {
  Award,
  Bell,
  CalendarCheck,
  ClipboardList,
  Home,
  MessageSquareText,
  Mountain,
  MessagesSquare,
  Smartphone,
  Trophy,
  UserRound,
  UsersRound,
} from "lucide-react";
import { ModeBadge } from "@/components/auth/ModeBadge";
import { RequireRole } from "@/components/auth/RequireRole";
import { accountPath } from "@/components/account/paths";
import { useChatUnread } from "@/lib/bookingChat";
import { useLang, useT } from "@/i18n";
import { useFlag } from "@/lib/siteFlags";
import { useSocialCounts } from "@/lib/social";
import { useMessagesUnread } from "@/lib/teamChat";
import { useXpOn } from "@/lib/xp";

const ITEMS = [
  { section: "home", icon: Home, exact: true },
  // Friends and the bell (docs/social.md): shown once the database has them.
  { section: "friends", icon: UsersRound, exact: false },
  { section: "notifications", icon: Bell, exact: false },
  // Messages between friends (docs/friend-chat.md) and the chat with the team
  // (docs/team-chat.md): always, the team's chat needs no friends.
  { section: "messages", icon: MessagesSquare, exact: false },
  { section: "bookings", icon: ClipboardList, exact: false },
  { section: "completed", icon: CalendarCheck, exact: false },
  { section: "reviews", icon: MessageSquareText, exact: false },
  { section: "contests", icon: Trophy, exact: false },
  // Experience and rewards (docs/xp.md): with the flag «battle».
  { section: "xp", icon: Award, exact: true },
  // Hike claims for experience (docs/xp-claims.md): behind the flag xp_claims.
  { section: "xpClaims", icon: Mountain, exact: false },
  { section: "esim", icon: Smartphone, exact: false },
  { section: "profile", icon: UserRound, exact: false },
] as const;

/** The traveller's cabinet: /account and /en/account (docs/i18n.md). */
export function AccountLayout() {
  const lang = useLang();
  const t = useT().cabinet.account.nav;
  const social = useSocialCounts().data;
  const xpOn = useXpOn();
  const claims = useFlag("xp_claims");
  const items = ITEMS.filter(
    (i) =>
      (social || (i.section !== "friends" && i.section !== "notifications")) &&
      (xpOn || i.section !== "xp") &&
      (claims || i.section !== "xpClaims"),
  );
  // Unread messages in the chats of one's bookings (docs/booking-chat.md).
  const chats = useChatUnread().data?.tourist ?? 0;
  const counts: Partial<Record<(typeof ITEMS)[number]["section"], number>> = {
    friends: social?.requests ?? 0,
    notifications: social?.unread ?? 0,
    bookings: chats,
    messages: useMessagesUnread(!!social),
  };
  return (
    <RequireRole need="user">
      <div className="container-page py-8 md:py-12">
        <div className="grid gap-6 md:grid-cols-[232px_minmax(0,1fr)] md:gap-10">
          {/* Desktop: sidebar; phones use the tab bar and the «Профиль» menu */}
          <aside className="hidden md:block">
            <nav aria-label={t.label} className="sticky top-28">
              <ul className="flex flex-col gap-1">
                {items.map(({ section, icon: Icon, exact }) => (
                  <li key={section}>
                    <Link
                      to={accountPath(lang, section)}
                      activeOptions={{ exact }}
                      className="flex h-11 items-center gap-3 rounded-[12px] px-3 text-[15px] font-medium text-muted-foreground transition-colors duration-150 hover:bg-secondary hover:text-foreground data-[status=active]:bg-secondary data-[status=active]:font-semibold data-[status=active]:text-primary"
                    >
                      <Icon className="h-5 w-5 shrink-0" />
                      <span className="flex-1">{t[section]}</span>
                      {counts[section] ? (
                        <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-secondary px-2 text-[13px] font-bold text-primary">
                          {counts[section]}
                        </span>
                      ) : null}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          </aside>

          <div className="min-w-0">
            <ModeBadge mode="tourist" />
            <Outlet />
          </div>
        </div>
      </div>
    </RequireRole>
  );
}

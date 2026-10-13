import { createFileRoute, Link, Outlet } from "@tanstack/react-router";
import {
  CalendarCheck,
  ClipboardList,
  Home,
  MessageSquareText,
  Trophy,
  UserRound,
} from "lucide-react";
import { ModeBadge } from "@/components/auth/ModeBadge";
import { RequireRole } from "@/components/auth/RequireRole";
import ru from "@/i18n/ru";

export const Route = createFileRoute("/account")({
  head: () => ({
    meta: [
      { title: `${ru.cabinet.account.title} — Tourricon` },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: AccountLayout,
});

const t = ru.cabinet.account.nav;

const items = [
  { to: "/account", label: t.home, icon: Home, exact: true },
  { to: "/account/bookings", label: t.bookings, icon: ClipboardList, exact: false },
  { to: "/account/completed", label: t.completed, icon: CalendarCheck, exact: false },
  { to: "/account/reviews", label: t.reviews, icon: MessageSquareText, exact: false },
  { to: "/account/contests", label: t.contests, icon: Trophy, exact: false },
  { to: "/account/profile", label: t.profile, icon: UserRound, exact: false },
] as const;

function AccountLayout() {
  return (
    <RequireRole need="user">
      <div className="container-page py-8 md:py-12">
        <div className="grid gap-6 md:grid-cols-[232px_minmax(0,1fr)] md:gap-10">
          {/* Desktop: sidebar; phones use the tab bar and the «Профиль» menu */}
          <aside className="hidden md:block">
            <nav aria-label={t.label} className="sticky top-28">
              <ul className="flex flex-col gap-1">
                {items.map(({ to, label, icon: Icon, exact }) => (
                  <li key={to}>
                    <Link
                      to={to}
                      activeOptions={{ exact }}
                      className="flex h-11 items-center gap-3 rounded-[12px] px-3 text-[15px] font-medium text-muted-foreground transition-colors duration-150 hover:bg-secondary hover:text-foreground data-[status=active]:bg-secondary data-[status=active]:font-semibold data-[status=active]:text-primary"
                    >
                      <Icon className="h-5 w-5 shrink-0" />
                      {label}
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

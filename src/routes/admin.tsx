import { createFileRoute, Link, Outlet } from "@tanstack/react-router";
import {
  BookOpen,
  Clapperboard,
  ClipboardCheck,
  Handshake,
  History,
  House,
  Info,
  Inbox,
  PanelsTopLeft,
  LayoutDashboard,
  Smartphone,
  Map,
  MessageSquareText,
  Trophy,
  Users,
} from "lucide-react";
import { RequireRole } from "@/components/auth/RequireRole";
import ru from "@/i18n/ru";
import { useAdminStats } from "@/lib/admin";
import { useAdminContestsWaiting } from "@/lib/contestsAdmin";
import { useAdminEsimWaiting } from "@/lib/esim";
import { cn } from "@/lib/utils";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/admin")({
  head: () => ({
    meta: [{ title: `${ru.cabinet.admin.title} — Tourricon` }, noindex()],
  }),
  component: () => (
    <RequireRole need="admin">
      <AdminLayout />
    </RequireRole>
  ),
});

const t = ru.admin.nav;

const items = [
  { to: "/admin", label: t.overview, icon: LayoutDashboard, exact: true },
  { to: "/admin/moderation", label: t.moderation, icon: ClipboardCheck, exact: false },
  { to: "/admin/users", label: t.users, icon: Users, exact: false },
  { to: "/admin/tours", label: t.tours, icon: Map, exact: false },
  { to: "/admin/bookings", label: t.bookings, icon: Inbox, exact: false },
  { to: "/admin/reviews", label: t.reviews, icon: MessageSquareText, exact: false },
  { to: "/admin/references", label: t.references, icon: BookOpen, exact: false },
  { to: "/admin/contests", label: t.contests, icon: Trophy, exact: false },
  { to: "/admin/home", label: t.home, icon: House, exact: false },
  { to: "/admin/hero", label: t.hero, icon: PanelsTopLeft, exact: false },
  { to: "/admin/partners", label: t.partners, icon: Handshake, exact: false },
  { to: "/admin/about", label: t.about, icon: Info, exact: false },
  { to: "/admin/tutorials", label: t.tutorials, icon: Clapperboard, exact: false },
  { to: "/admin/esim", label: t.esim, icon: Smartphone, exact: false },
  { to: "/admin/log", label: t.log, icon: History, exact: false },
] as const;

function AdminLayout() {
  const stats = useAdminStats().data;
  const contestsWaiting = useAdminContestsWaiting().data;
  const esimWaiting = useAdminEsimWaiting().data;
  // Items that wait for an admin: tours in moderation, new review reports,
  // contest entries in moderation and contest reports, eSIM orders to pay,
  // decide on or refund.
  const counts: Partial<Record<(typeof items)[number]["to"], number>> = {
    "/admin/moderation": stats?.pending_tours ?? 0,
    "/admin/reviews": stats?.reports_new ?? 0,
    "/admin/contests": contestsWaiting ?? 0,
    "/admin/esim": esimWaiting ?? 0,
  };

  return (
    <div className="lg:grid lg:min-h-[calc(100vh-5rem)] lg:grid-cols-[224px_minmax(0,1fr)]">
      <aside className="hidden border-r border-border bg-card lg:block">
        <nav
          aria-label={t.label}
          className="sticky top-[calc(5rem+var(--banner-h,0px))] flex flex-col gap-0.5 p-3"
        >
          <p className="px-3 pb-2 pt-1 text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">
            {ru.cabinet.admin.title}
          </p>
          {items.map(({ to, label, icon: Icon, exact }) => (
            <Link
              key={to}
              to={to}
              activeOptions={{ exact }}
              className="flex h-10 items-center gap-2.5 rounded-[10px] px-3 text-[14px] font-medium text-muted-foreground transition-colors duration-150 hover:bg-secondary hover:text-foreground data-[status=active]:bg-secondary data-[status=active]:font-semibold data-[status=active]:text-primary"
            >
              <Icon className="h-4 w-4 shrink-0" />
              {label}
              {counts[to] ? <Count value={counts[to]} className="ml-auto" /> : null}
            </Link>
          ))}
        </nav>
      </aside>

      <nav aria-label={t.label} className="border-b border-border bg-card lg:hidden">
        <ul className="flex gap-1 overflow-x-auto px-4 py-2">
          {items.map(({ to, label, icon: Icon, exact }) => (
            <li key={to} className="shrink-0">
              <Link
                to={to}
                activeOptions={{ exact }}
                className="flex h-10 items-center gap-2 rounded-[10px] px-3 text-[14px] font-medium text-muted-foreground transition-colors duration-150 data-[status=active]:bg-secondary data-[status=active]:font-semibold data-[status=active]:text-primary"
              >
                <Icon className="h-4 w-4" />
                {label}
                {counts[to] ? <Count value={counts[to]} /> : null}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <div className="min-w-0 px-4 py-6 md:px-6 lg:px-8 lg:py-8">
        <div className="mx-auto max-w-[1360px]">
          <Outlet />
        </div>
      </div>
    </div>
  );
}

function Count({ value, className }: { value: number; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-warning px-1.5 text-[11px] font-bold leading-none text-primary-foreground tabular-nums",
        className,
      )}
    >
      {value > 99 ? "99+" : value}
    </span>
  );
}

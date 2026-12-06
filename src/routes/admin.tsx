import { createFileRoute, Link, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import {
  Backpack,
  BookOpen,
  Clapperboard,
  ClipboardCheck,
  Flame,
  Funnel,
  Globe2,
  Handshake,
  HeartPulse,
  History,
  House,
  Inbox,
  Info,
  LayoutDashboard,
  MailOpen,
  Map,
  MessageCircle,
  MessageSquareText,
  MessageSquareWarning,
  Mountain,
  PanelsTopLeft,
  Share2,
  Smartphone,
  Trash2,
  Trophy,
  Users,
  ScrollText,
  Sparkles,
} from "lucide-react";
import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { RequireRole } from "@/components/auth/RequireRole";
import ru from "@/i18n/ru";
import { useAdminStats, useModeratorQueue } from "@/lib/admin";
import { useAuth } from "@/lib/auth";
import { useAdminContestsWaiting } from "@/lib/contestsAdmin";
import { useAdminEsimWaiting } from "@/lib/esim";
import { useStaffPartnerRequestsNew } from "@/lib/partnerRequests";
import { useStaffShopCounts } from "@/lib/shop";
import { useFlag } from "@/lib/siteFlags";
import { useStaffTeamUnread } from "@/lib/teamChat";
import {
  canOpen,
  isAdminProfile,
  MODERATOR_HOME,
  visibleSections,
  type AdminSection,
} from "@/lib/staff";
import { cn } from "@/lib/utils";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/admin")({
  head: () => ({
    meta: [{ title: `${ru.cabinet.admin.title} — Tourricon` }, noindex()],
  }),
  component: () => (
    <RequireRole need="moderator">
      <AdminLayout />
    </RequireRole>
  ),
});

const t = ru.admin.nav;

const icons: Record<AdminSection["key"], typeof Users> = {
  overview: LayoutDashboard,
  moderation: ClipboardCheck,
  users: Users,
  chat: MessageSquareWarning,
  tours: Map,
  bookings: Inbox,
  funnel: Funnel,
  health: HeartPulse,
  reviews: MessageSquareText,
  references: BookOpen,
  featured: Flame,
  world: Globe2,
  contests: Trophy,
  home: House,
  hero: PanelsTopLeft,
  share: Share2,
  partners: Handshake,
  partnerRequests: MailOpen,
  shop: Backpack,
  about: Info,
  tutorials: Clapperboard,
  esim: Smartphone,
  whatsapp: MessageCircle,
  trash: Trash2,
  log: History,
  xpClaims: Mountain,
  xp: Sparkles,
  xpLedger: ScrollText,
};

/**
 * The panel (docs/moderators.md): admins see every section, moderators the
 * ones of their level (src/lib/staff.ts). A moderator on an admin-only page
 * is sent to the moderation queue with a toast before anything renders.
 */
function AdminLayout() {
  const { profile } = useAuth();
  const admin = isAdminProfile(profile);
  // Hike claims (docs/xp-claims.md): the queue's counts come from
  // moderator_queue_counts, which admins read too while the flag is on.
  const claimsOn = useFlag("xp_claims");
  // The committed location: `location` already points at the next page while
  // the Outlet still shows the previous matches, so a redirect away from an
  // admin-only page must not let that page render (and call admin RPCs).
  const pathname = useRouterState({ select: (s) => (s.resolvedLocation ?? s.location).pathname });
  const allowed = canOpen(profile, pathname);
  const navigate = useNavigate();
  const warned = useRef<string | null>(null);

  useEffect(() => {
    if (allowed || warned.current === pathname) return;
    warned.current = pathname;
    toast(ru.admin.moderatorOnly);
    void navigate({ to: MODERATOR_HOME, replace: true });
  }, [allowed, pathname, navigate]);

  // The mobile shell shows document.title as the screen's name: «Модерация» for moderators.
  useEffect(() => {
    if (!admin) document.title = `${ru.admin.panel.moderator} — Tourricon`;
  }, [admin, pathname]);

  // Badges: what waits for the signed-in person. Admin-only RPCs are never
  // called by a moderator, so their console stays clean.
  const stats = useAdminStats(admin).data;
  const queue = useModeratorQueue().data;
  const claimsWaiting = queue?.xp_claims ?? 0;
  const items = visibleSections(profile).filter(
    (s) => s.key !== "xpClaims" || claimsOn || claimsWaiting > 0,
  );
  // One item is lit: «Опыт» (/admin/xp) is not, on «Заявки на походы» (/admin/xp/claims).
  const path = pathname.replace(/\/+$/, "");
  const current = items
    .filter((s) => path === s.to || (!s.exact && path.startsWith(`${s.to}/`)))
    .sort((a, b) => b.to.length - a.to.length)[0];
  const exactFor = (s: (typeof items)[number]) => s.exact || (!!current && current.to !== s.to);
  const contestsWaiting = useAdminContestsWaiting().data;
  const esimWaiting = useAdminEsimWaiting(admin).data;
  const partnerRequestsNew = useStaffPartnerRequestsNew().data;
  const shop = useStaffShopCounts(true).data;
  // Chats with the team waiting for an answer (docs/team-chat.md).
  const teamWaiting = useStaffTeamUnread().data;
  const counts: Partial<Record<string, number>> = {
    "/admin/moderation": (admin ? stats?.pending_tours : queue?.pending_tours) ?? 0,
    "/admin/reviews": (admin ? stats?.reports_new : queue?.reports_new) ?? 0,
    "/admin/contests": contestsWaiting ?? 0,
    "/admin/esim": esimWaiting ?? 0,
    "/admin/partner-requests": partnerRequestsNew ?? 0,
    "/admin/chat": teamWaiting ?? 0,
    "/admin/xp/claims": claimsWaiting,
    // Travellers' requests, sellers' applications, things for moderation and reports on reviews.
    "/admin/shop": shop ? shop.requests + shop.applications + shop.items + (shop.reports ?? 0) : 0,
  };
  const title = admin ? ru.admin.panel.admin : ru.admin.panel.moderator;

  return (
    <div className="lg:grid lg:min-h-[calc(100vh-5rem)] lg:grid-cols-[224px_minmax(0,1fr)]">
      <aside className="hidden border-r border-border bg-card lg:block">
        <nav
          aria-label={t.label}
          className="sticky top-[calc(5rem+var(--banner-h,0px))] flex flex-col gap-0.5 p-3"
        >
          <p
            className="px-3 pb-2 pt-1 text-[12px] font-semibold uppercase tracking-wide text-muted-foreground"
            data-testid="admin-panel-title"
          >
            {title}
          </p>
          {items.map((item) => {
            const { to, key } = item;
            const Icon = icons[key];
            return (
              <Link
                key={to}
                to={to}
                activeOptions={{ exact: exactFor(item) }}
                className="flex h-10 items-center gap-2.5 rounded-[10px] px-3 text-[14px] font-medium text-muted-foreground transition-colors duration-150 hover:bg-secondary hover:text-foreground data-[status=active]:bg-secondary data-[status=active]:font-semibold data-[status=active]:text-primary"
              >
                <Icon className="h-4 w-4 shrink-0" />
                {t[key]}
                {counts[to] ? <Count value={counts[to]} className="ml-auto" /> : null}
              </Link>
            );
          })}
        </nav>
      </aside>

      <nav aria-label={t.label} className="border-b border-border bg-card lg:hidden">
        <ul className="flex gap-1 overflow-x-auto px-4 py-2">
          {items.map((item) => {
            const { to, key } = item;
            const Icon = icons[key];
            return (
              <li key={to} className="shrink-0">
                <Link
                  to={to}
                  activeOptions={{ exact: exactFor(item) }}
                  className="flex h-10 items-center gap-2 rounded-[10px] px-3 text-[14px] font-medium text-muted-foreground transition-colors duration-150 data-[status=active]:bg-secondary data-[status=active]:font-semibold data-[status=active]:text-primary"
                >
                  <Icon className="h-4 w-4" />
                  {t[key]}
                  {counts[to] ? <Count value={counts[to]} /> : null}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="min-w-0 px-4 py-6 md:px-6 lg:px-8 lg:py-8">
        <div className="mx-auto max-w-[1360px]">{allowed ? <Outlet /> : null}</div>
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

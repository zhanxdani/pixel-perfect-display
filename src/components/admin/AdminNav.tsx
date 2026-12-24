import type { LinkProps } from "@tanstack/react-router";
import {
  Backpack,
  BedDouble,
  BookOpen,
  CalendarClock,
  Clapperboard,
  ClipboardCheck,
  Compass,
  Flame,
  Funnel,
  Globe2,
  Handshake,
  HeartPulse,
  History,
  House,
  Inbox,
  Info,
  LayoutGrid,
  MailOpen,
  Map,
  MessageCircle,
  MessageSquareText,
  MessageSquareWarning,
  Mountain,
  PanelsTopLeft,
  PenLine,
  ScrollText,
  Settings2,
  Share2,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Swords,
  ToggleRight,
  Trash2,
  Trophy,
  Users,
  type LucideIcon,
} from "lucide-react";
import { useAdminStats, useModeratorQueue, useUnansweredCount } from "@/lib/admin";
import { useAuth } from "@/lib/auth";
import { useAdminContestCommentsWaiting, useAdminContestsWaiting } from "@/lib/contestsAdmin";
import { useAdminEsimWaiting } from "@/lib/esim";
import { useStaffPartnerRequestsNew } from "@/lib/partnerRequests";
import { useStaffShopCounts } from "@/lib/shop";
import { hotelCountsTotal, useStaffHotelCounts } from "@/lib/hotelsStaff";
import { useFlag } from "@/lib/siteFlags";
import { useStaffTeamUnread } from "@/lib/teamChat";
import {
  ADMIN_GROUPS,
  isAdminProfile,
  visibleSections,
  type AdminGroupId,
  type AdminSection,
} from "@/lib/staff";
import staffTexts from "@/i18n/staffTexts";
import { cn } from "@/lib/utils";

/*
 * The panel's nav, shared by the bar (src/routes/admin.tsx) and «Пульт»
 * (src/routes/admin.index.tsx): the sections a profile sees, grouped, with
 * what waits in each. The queries are the ones the panel already read; React
 * Query keeps one copy of each, and the admin-only ones are never called by a
 * moderator.
 */

export const sectionIcons: Record<AdminSection["key"], LucideIcon> = {
  overview: LayoutGrid,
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
  hotels: BedDouble,
  about: Info,
  tutorials: Clapperboard,
  hikeGuides: Compass,
  esim: Smartphone,
  whatsapp: MessageCircle,
  trash: Trash2,
  log: History,
  xpClaims: Mountain,
  xp: Sparkles,
  xpLedger: ScrollText,
  xpSeasons: Swords,
  xpSettings: Settings2,
  switches: ToggleRight,
};

export const groupIcons: Record<AdminGroupId, LucideIcon> = {
  today: LayoutGrid,
  moderation: ShieldCheck,
  catalog: Map,
  demand: Inbox,
  people: Users,
  shop: Backpack,
  content: PanelsTopLeft,
  system: HeartPulse,
};

export type NavGroup = {
  id: AdminGroupId;
  title: string;
  sections: AdminSection[];
  /** What waits in the group's sections. */
  count: number;
};

/** One line of «Ждут решения»: a queue with something in it. */
export type WaitingItem = {
  key: string;
  label: string;
  group: string;
  count: number;
  icon: LucideIcon;
  link: Pick<LinkProps, "to" | "search">;
  tone: "warning" | "destructive";
};

export function useAdminNav() {
  const { profile } = useAuth();
  const admin = isAdminProfile(profile);
  // Hike claims (docs/xp-claims.md): the queue's counts come from
  // moderator_queue_counts, which admins read too while the flag is on.
  const claimsOn = useFlag("xp_claims");
  const statsQuery = useAdminStats(admin);
  const queueQuery = useModeratorQueue();
  const stats = statsQuery.data;
  const queue = queueQuery.data;
  // The main queue's numbers came (or failed): «Ждут решения» can say «пусто».
  const main = admin ? statsQuery : queueQuery;
  const claimsWaiting = queue?.xp_claims ?? 0;
  const contestsWaiting = useAdminContestsWaiting().data ?? 0;
  // Comments waiting in contests: not in the menu's badge (as before), but «Ждут решения» has them.
  const contestComments = useAdminContestCommentsWaiting().data ?? 0;
  const esimWaiting = useAdminEsimWaiting(admin).data ?? 0;
  const partnerRequestsNew = useStaffPartnerRequestsNew().data ?? 0;
  const shop = useStaffShopCounts(true).data;
  const hotelsWaiting = hotelCountsTotal(useStaffHotelCounts().data);
  // Chats with the team waiting for an answer (docs/team-chat.md).
  const teamWaiting = useStaffTeamUnread().data ?? 0;
  // The admin's list «Без ответа» (docs/booking-emails.md, «Напоминания»); null before the migration.
  const unanswered = useUnansweredCount(48, admin).data ?? 0;

  const pendingTours = (admin ? stats?.pending_tours : queue?.pending_tours) ?? 0;
  const editedTours = (admin ? stats?.edited_tours : queue?.edited_tours) ?? 0;
  const reportsNew = (admin ? stats?.reports_new : queue?.reports_new) ?? 0;
  const shopWaiting = shop
    ? shop.requests + shop.applications + shop.items + (shop.reports ?? 0)
    : 0;

  // The badge of a section: what waits there for the signed-in person.
  const counts: Partial<Record<string, number>> = {
    "/admin/moderation": pendingTours,
    "/admin/reviews": reportsNew,
    "/admin/contests": contestsWaiting,
    "/admin/xp/claims": claimsWaiting,
    "/admin/bookings": admin ? unanswered : 0,
    "/admin/chat": teamWaiting,
    // Travellers' requests, sellers' applications, things for moderation and reports on reviews.
    "/admin/shop": shopWaiting,
    // Applications, properties to check, guests only the team can answer, reports on reviews.
    "/admin/hotels": hotelsWaiting,
    "/admin/esim": esimWaiting,
    "/admin/partner-requests": partnerRequestsNew,
  };

  const allSections = visibleSections(profile);
  const sections = allSections.filter((s) => s.key !== "xpClaims" || claimsOn || claimsWaiting > 0);
  const groups: NavGroup[] = ADMIN_GROUPS.map((id) => {
    const list = sections.filter((s) => s.group === id);
    return {
      id,
      title: staffTexts.admin.shell.groups[id],
      sections: list,
      count: list.reduce((n, s) => n + (counts[s.to] ?? 0), 0),
    };
  }).filter((g) => g.sections.length > 0);

  const g = staffTexts.admin.shell.groups;
  const m = staffTexts.admin.moderatorOverview;
  const all: WaitingItem[] = [
    {
      key: "pending",
      label: staffTexts.admin.nav.moderation,
      group: g.moderation,
      count: pendingTours,
      icon: ClipboardCheck,
      link: { to: "/admin/moderation", search: {} },
      tone: "warning",
    },
    {
      key: "edited",
      label: m.editedTours,
      group: g.moderation,
      count: editedTours,
      icon: PenLine,
      link: { to: "/admin/moderation", search: { edited: true } },
      tone: "warning",
    },
    {
      key: "reports",
      label: m.reportsNew,
      group: g.moderation,
      count: reportsNew,
      icon: MessageSquareText,
      link: { to: "/admin/reviews", search: {} },
      tone: "destructive",
    },
    {
      key: "contests",
      label: staffTexts.admin.shell.waitingContests,
      group: g.moderation,
      count: contestsWaiting,
      icon: Trophy,
      link: { to: "/admin/contests", search: {} },
      tone: "warning",
    },
    {
      key: "contestComments",
      label: staffTexts.admin.moderatorOverview.contestComments,
      group: g.moderation,
      count: contestComments,
      icon: MessageCircle,
      link: { to: "/admin/contests", search: {} },
      tone: "warning",
    },
    {
      key: "claims",
      label: staffTexts.admin.nav.xpClaims,
      group: g.moderation,
      count: claimsWaiting,
      icon: Mountain,
      link: { to: "/admin/xp/claims", search: {} },
      tone: "warning",
    },
    {
      key: "unanswered",
      label: staffTexts.admin.shell.waitingUnanswered,
      group: g.demand,
      count: admin ? unanswered : 0,
      icon: CalendarClock,
      link: { to: "/admin/bookings", search: { unanswered: 48 } },
      tone: "warning",
    },
    {
      key: "chat",
      label: staffTexts.admin.shell.waitingChat,
      group: g.demand,
      count: teamWaiting,
      icon: MessageSquareWarning,
      link: { to: "/admin/chat", search: {} },
      tone: "warning",
    },
    {
      key: "shop",
      label: staffTexts.admin.nav.shop,
      group: g.shop,
      count: shopWaiting,
      icon: Backpack,
      link: { to: "/admin/shop", search: {} },
      tone: "warning",
    },
    {
      key: "hotels",
      label: staffTexts.admin.nav.hotels,
      group: g.shop,
      count: hotelsWaiting,
      icon: BedDouble,
      link: { to: "/admin/hotels", search: {} },
      tone: "warning",
    },
    {
      key: "esim",
      label: staffTexts.admin.shell.waitingEsim,
      group: g.shop,
      count: esimWaiting,
      icon: Smartphone,
      link: { to: "/admin/esim", search: {} },
      tone: "warning",
    },
    {
      key: "partners",
      label: staffTexts.admin.nav.partnerRequests,
      group: g.shop,
      count: partnerRequestsNew,
      icon: MailOpen,
      link: { to: "/admin/partner-requests", search: {} },
      tone: "warning",
    },
  ];
  const waiting = all.filter((w) => w.count > 0);

  return {
    admin,
    ready: !main.isPending,
    failed: main.isError,
    retry: () => void main.refetch(),
    sections,
    allSections,
    groups,
    counts,
    waiting,
    total: waiting.reduce((n, w) => n + w.count, 0),
  };
}

/** The badge «ждёт решения». */
export function Count({ value, className }: { value: number; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-warning px-1.5 text-[11px] font-bold leading-none text-primary-foreground tabular-nums",
        className,
      )}
    >
      {value > 99 ? "99+" : value}
    </span>
  );
}

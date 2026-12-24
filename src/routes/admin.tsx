import { createFileRoute, Link, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import { ArrowUpRight, Check, ChevronDown, LayoutGrid, Moon, Sun } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTableCards } from "@/components/admin/AdminUi";
import { toast } from "sonner";
import { RequireRole } from "@/components/auth/RequireRole";
import { Count, groupIcons, useAdminNav, type NavGroup } from "@/components/admin/AdminNav";
import { NotificationsBell } from "@/components/social/Notifications";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import staffTexts from "@/i18n/staffTexts";
import { useAuth } from "@/lib/auth";
import { canOpen, currentSection, MODERATOR_HOME } from "@/lib/staff";
import { cn } from "@/lib/utils";
import { staffHead } from "@/lib/seo";

export const Route = createFileRoute("/admin")({
  head: staffHead((s) => `${s.panel.title} — Tourricon`),
  component: () => (
    <RequireRole need="moderator">
      <AdminLayout />
    </RequireRole>
  ),
});

const t = staffTexts.admin.nav;
const s = staffTexts.admin.shell;

/**
 * The panel (docs/moderators.md, docs/admin-redesign/README.md): its own bar
 * instead of the site's header; «Пульт» (/admin) shows the groups as tiles,
 * a section shows its group's sections as tabs under the bar. Admins see
 * every section, moderators the ones of their level (src/lib/staff.ts). A
 * moderator on an admin-only page is sent to the moderation queue with a toast
 * before anything renders.
 */
function AdminLayout() {
  const { profile } = useAuth();
  const nav = useAdminNav();
  const { admin } = nav;
  // The committed location: `location` already points at the next page while
  // the Outlet still shows the previous matches, so a redirect away from an
  // admin-only page must not let that page render (and call admin RPCs).
  const pathname = useRouterState({ select: (s) => (s.resolvedLocation ?? s.location).pathname });
  const allowed = canOpen(profile, pathname);
  const navigate = useNavigate();
  const warned = useRef<string | null>(null);
  const [dark, setDark] = useAdminTheme(admin);
  const mainRef = useRef<HTMLElement>(null);
  useTableCards(mainRef);

  useEffect(() => {
    if (allowed || warned.current === pathname) return;
    warned.current = pathname;
    toast(staffTexts.admin.moderatorOnly);
    void navigate({ to: MODERATOR_HOME, replace: true });
  }, [allowed, pathname, navigate]);

  // The mobile shell shows document.title as the screen's name: «Модерация» for moderators.
  useEffect(() => {
    if (!admin) document.title = `${staffTexts.admin.panel.moderator} — Tourricon`;
  }, [admin, pathname]);

  // One tab is lit: «Опыт: сводка» (/admin/xp) is not, on «Журнал опыта» (/admin/xp/ledger).
  // The group from every section of the level: «Заявки на походы» opened by its
  // address while hidden from the tabs (docs/xp-claims.md) still shows its group.
  const current = currentSection(nav.allSections, pathname);
  const group = nav.groups.find((g) => g.id === current?.group && g.id !== "today");
  const title = admin ? staffTexts.admin.panel.admin : staffTexts.admin.panel.moderator;
  // The current tab in view: «Настройки опыта» is past the edge of a phone.
  const tabsRef = useRef<HTMLUListElement>(null);
  useEffect(() => {
    const list = tabsRef.current;
    const tab = list?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!list || !tab) return;
    list.scrollLeft = tab.offsetLeft - (list.clientWidth - tab.offsetWidth) / 2;
  }, [current?.to]);

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-40 border-b border-border bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/85">
        <div className="mx-auto flex h-14 max-w-[1360px] items-center gap-1 px-2 sm:gap-1.5 sm:px-4 lg:h-[60px] lg:px-6">
          {group ? (
            <Link
              to="/admin"
              activeOptions={{ exact: true }}
              aria-label={s.allSections}
              title={s.allSections}
              className="inline-flex h-11 shrink-0 items-center gap-2 rounded-[12px] px-2.5 text-foreground transition-colors duration-150 hover:bg-secondary"
            >
              <LayoutGrid className="h-5 w-5" strokeWidth={1.75} />
              <span
                className="hidden text-[16px] font-bold lg:inline"
                data-testid="admin-panel-title"
              >
                {title}
              </span>
            </Link>
          ) : (
            <Link
              to="/admin"
              activeOptions={{ exact: true }}
              className="inline-flex h-11 shrink-0 items-center gap-2.5 rounded-[12px] px-1.5 text-foreground"
            >
              <span
                aria-hidden
                className="grid h-8 w-8 place-items-center rounded-[10px] bg-primary text-[15px] font-extrabold text-primary-foreground"
              >
                T
              </span>
              <span className="text-[17px] font-extrabold" data-testid="admin-panel-title">
                {title}
              </span>
            </Link>
          )}
          {group ? (
            <>
              <span aria-hidden className="hidden text-muted-foreground lg:inline">
                /
              </span>
              <GroupSwitcher groups={nav.groups} current={group} />
            </>
          ) : null}
          <span className="flex-1" />
          {/* The dark theme: the administrator's alone, for now (the owner tries it). */}
          {admin ? (
            <button
              type="button"
              onClick={() => setDark(!dark)}
              aria-label={dark ? s.themeLight : s.themeDark}
              title={dark ? s.themeLight : s.themeDark}
              aria-pressed={dark}
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] text-foreground transition-colors duration-150 hover:bg-secondary"
            >
              {dark ? (
                <Sun className="h-[18px] w-[18px]" strokeWidth={1.75} />
              ) : (
                <Moon className="h-[18px] w-[18px]" strokeWidth={1.75} />
              )}
            </button>
          ) : null}
          <Link
            to="/"
            aria-label={s.toSite}
            className={cn(
              "inline-flex h-11 shrink-0 items-center gap-1.5 rounded-[12px] px-3 text-[14px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary max-sm:w-11 max-sm:justify-center max-sm:px-0",
              // In a group the phone's bar is narrow: «На сайт» is in the group menu.
              group && "max-sm:hidden",
            )}
          >
            <ArrowUpRight className="h-[18px] w-[18px]" strokeWidth={1.75} />
            <span className="max-sm:hidden">{s.toSite}</span>
          </Link>
          <NotificationsBell className="h-11 w-11" />
        </div>

        {group ? (
          <nav aria-label={t.label} className="mx-auto max-w-[1360px]">
            <ul
              ref={tabsRef}
              className="relative flex gap-1 overflow-x-auto px-2 [scrollbar-width:none] sm:px-4 lg:px-6 [&::-webkit-scrollbar]:hidden"
            >
              {group.sections.map((item) => {
                const on = item.to === current?.to;
                const n = nav.counts[item.to];
                return (
                  <li key={item.to} className="shrink-0">
                    <Link
                      to={item.to}
                      // Only the lit tab is current: «Опыт: сводка» is not, on its sub-pages.
                      activeOptions={{ exact: item.exact || !on }}
                      className={cn(
                        "relative flex h-11 items-center gap-2 px-3 text-[14px] font-semibold transition-colors duration-150",
                        on
                          ? "text-foreground after:absolute after:inset-x-2 after:bottom-0 after:h-[3px] after:rounded-t-[3px] after:bg-primary"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {t[item.key]}
                      {n ? <Count value={n} /> : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
        ) : null}
      </header>

      <main
        ref={mainRef}
        className="admin-cards mx-auto min-w-0 max-w-[1360px] px-4 pb-16 pt-5 md:px-6 lg:px-8 lg:pt-7"
      >
        {allowed ? <Outlet /> : null}
      </main>
    </div>
  );
}

/** «Люди и опыт ▾»: the other groups, one tap away. */
function GroupSwitcher({ groups, current }: { groups: NavGroup[]; current: NavGroup }) {
  const Icon = groupIcons[current.id];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`${s.groupMenu}: ${current.title}`}
        className="inline-flex h-11 min-w-0 items-center gap-2 rounded-[12px] border border-border bg-card px-3 text-[15px] font-bold text-foreground transition-colors duration-150 hover:bg-secondary data-[state=open]:bg-secondary"
      >
        <Icon className="h-4 w-4 shrink-0 text-muted-foreground" strokeWidth={1.75} />
        <span className="truncate">{current.title}</span>
        {current.count ? <Count value={current.count} /> : null}
        <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        sideOffset={6}
        className="w-[min(320px,calc(100vw-16px))] rounded-[14px] p-1.5"
      >
        {groups.map((g) => {
          const GIcon = groupIcons[g.id];
          const to = g.id === "today" ? "/admin" : (g.sections[0]?.to ?? "/admin");
          const on = g.id === current.id;
          return (
            <DropdownMenuItem key={g.id} asChild className="min-h-11 gap-2.5 rounded-[10px] px-2.5">
              <Link to={to} activeOptions={{ exact: true }} aria-current={on ? "page" : undefined}>
                <GIcon className="h-[18px] w-[18px] text-muted-foreground" strokeWidth={1.75} />
                <span className="flex-1 text-[15px] font-semibold">{g.title}</span>
                {g.count ? <Count value={g.count} /> : null}
                {on ? <Check className="h-4 w-4 text-primary" /> : null}
              </Link>
            </DropdownMenuItem>
          );
        })}
        <DropdownMenuItem asChild className="min-h-11 gap-2.5 rounded-[10px] px-2.5 sm:hidden">
          <Link to="/">
            <ArrowUpRight className="h-[18px] w-[18px] text-muted-foreground" strokeWidth={1.75} />
            <span className="flex-1 text-[15px] font-semibold">{s.toSite}</span>
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const THEME_KEY = "tourricon.admin.theme";

/**
 * The panel's dark theme (the administrator's alone): the classes go on <html>
 * while the panel is open, so dialogs and menus in portals turn dark too, and
 * come off when the person leaves for the site.
 */
function useAdminTheme(enabled: boolean): [boolean, (dark: boolean) => void] {
  const [dark, setDarkState] = useState(false);
  useEffect(() => {
    try {
      setDarkState(localStorage.getItem(THEME_KEY) === "dark");
    } catch {
      // Storage refused (private mode): the light theme.
    }
  }, []);
  useEffect(() => {
    if (!enabled || !dark) return;
    const root = document.documentElement;
    root.classList.add("dark", "admin-dark");
    return () => root.classList.remove("dark", "admin-dark");
  }, [enabled, dark]);
  const setDark = (next: boolean) => {
    setDarkState(next);
    try {
      localStorage.setItem(THEME_KEY, next ? "dark" : "light");
    } catch {
      // Not remembered; the theme still changes for this visit.
    }
  };
  return [dark, setDark];
}

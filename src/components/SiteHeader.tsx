import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { Check, LayoutDashboard, LogOut, Menu, Shield, UserPlus, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Logo } from "@/components/Logo";
import { EmailConfirmBanner } from "@/components/auth/EmailConfirmBanner";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { LanguageSwitch } from "@/components/LanguageSwitch";
import { isHomePath, useLang, useT, type Dict, type SiteLang } from "@/i18n";
import { cabinetPath, useAuth, type ActiveMode } from "@/lib/auth";
import { useOrganizerNewBookingsCount } from "@/lib/booking";
import { useContestBanner } from "@/lib/contests";
import { useSwitchMode } from "@/lib/mode";
import { cn } from "@/lib/utils";

// The catalog in the page's language; «For tour operators» has only a Russian page so far.
const navLinks = (t: Dict, lang: SiteLang) =>
  [
    { to: lang === "en" ? "/en/tours" : "/tours", label: t.nav.tours },
    { to: lang === "en" ? "/en/tours" : "/tours", label: t.nav.destinations, hash: "destinations" },
    { to: lang === "en" ? "/en/contests" : "/contests", label: t.nav.contests, contests: true },
    { to: "/for-organizers", label: t.nav.forOrganizers },
  ] as const;

function LiveDot() {
  return (
    <span
      aria-hidden
      className="ml-1.5 inline-block h-2 w-2 -translate-y-2 rounded-full bg-rating align-middle"
    />
  );
}

export function SiteHeader() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const isHome = isHomePath(pathname);
  const lang = useLang();
  const t = useT();
  const links = navLinks(t, lang);
  // A dot by «Contests» while one is open for entries or votes.
  const contestLive = !!useContestBanner(lang).data;
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const { loading, user, profile, signOut } = useAuth();
  const cabinet = profile ? cabinetPath(profile) : null;
  const isOrganizer = !!profile?.organizer_id;
  const mode: ActiveMode =
    isOrganizer && profile?.active_mode === "organizer" ? "organizer" : "tourist";
  const isAdmin = !!profile?.is_admin;
  const newCount = useOrganizerNewBookingsCount().data ?? 0;
  const { switchTo, pending } = useSwitchMode();

  const onSignOut = async () => {
    await signOut();
    void navigate({ to: lang === "en" ? "/en" : "/" });
  };

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 16);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  const transparent = isHome && !scrolled && !open;

  return (
    <header
      className={cn(
        "fixed inset-x-0 top-0 z-50 transition-all duration-200",
        transparent
          ? "bg-transparent"
          : "border-b border-border bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/80",
      )}
    >
      <EmailConfirmBanner />
      <div className="container-page grid h-16 grid-cols-[minmax(0,1fr)_auto] items-center gap-4 md:h-20">
        <div className="flex min-w-0 items-center gap-10">
          <Logo inverted={transparent} />
          <nav className="hidden items-center gap-8 md:flex">
            {links.map((link) => (
              <Link
                key={link.label}
                to={link.to}
                className={cn(
                  "text-[15px] font-medium transition-colors duration-150",
                  transparent
                    ? "text-primary-foreground/90 hover:text-primary-foreground"
                    : "text-muted-foreground hover:text-primary",
                )}
              >
                {link.label}
                {"contests" in link && contestLive ? <LiveDot /> : null}
              </Link>
            ))}
          </nav>
        </div>

        <div className="flex items-center gap-2">
          <LanguageSwitch inverted={transparent} className="hidden md:flex" />
          {loading ? (
            <span className="hidden h-10 w-10 md:inline-block" aria-hidden />
          ) : user ? (
            <>
              {profile ? (
                isOrganizer ? (
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => void switchTo(mode === "organizer" ? "tourist" : "organizer")}
                    className={cn(modeButtonClass(transparent), "disabled:opacity-60")}
                  >
                    {mode === "organizer" ? t.nav.toTouristMode : t.nav.toOrganizerMode}
                  </button>
                ) : (
                  <Link to="/organizer/onboarding" className={modeButtonClass(transparent)}>
                    {t.nav.becomeOrganizer}
                  </Link>
                )
              ) : null}
              <UserMenu
                name={profile?.name ?? user.email ?? ""}
                email={user.email ?? ""}
                avatarUrl={profile?.avatar_url ?? null}
                cabinet={cabinet}
                isOrganizer={isOrganizer}
                isAdmin={isAdmin}
                mode={mode}
                newCount={newCount}
                switching={pending}
                onSwitch={(m) => void switchTo(m)}
                onSignOut={onSignOut}
              />
            </>
          ) : (
            <Link
              to={lang === "en" ? "/en/login" : "/login"}
              className={cn(
                "hidden rounded-[12px] px-4 py-2.5 text-[15px] font-semibold transition-colors duration-150 md:inline-flex",
                transparent
                  ? "bg-card text-primary hover:bg-card/90"
                  : "bg-primary text-primary-foreground hover:bg-primary/90",
              )}
            >
              {t.nav.login}
            </Link>
          )}
          <button
            type="button"
            aria-label={open ? t.nav.closeMenu : t.nav.openMenu}
            onClick={() => setOpen((v) => !v)}
            className={cn(
              "inline-flex h-11 w-11 items-center justify-center rounded-[12px] border transition-colors duration-150 md:hidden",
              transparent
                ? "border-primary-foreground/30 text-primary-foreground"
                : "border-border text-foreground hover:bg-secondary",
            )}
          >
            {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {open ? (
        <div className="border-t border-border bg-card md:hidden">
          <nav className="container-page flex flex-col py-4">
            <LanguageSwitch className="mb-2" />
            {links.map((link) => (
              <Link
                key={link.label}
                to={link.to}
                className="py-3 text-[17px] font-medium text-foreground transition-colors duration-150 hover:text-primary"
              >
                {link.label}
                {"contests" in link && contestLive ? <LiveDot /> : null}
              </Link>
            ))}
            {user ? (
              <div className="mt-3 flex flex-col gap-2 border-t border-border pt-4">
                {cabinet ? (
                  <Link
                    to={cabinet}
                    className="inline-flex h-12 items-center justify-center rounded-[12px] bg-primary px-4 text-[15px] font-semibold text-primary-foreground"
                  >
                    {t.nav.cabinet}
                  </Link>
                ) : null}
                {profile ? (
                  isOrganizer ? (
                    <div
                      className="grid grid-cols-2 gap-2"
                      role="radiogroup"
                      aria-label={t.nav.modeLabel}
                    >
                      {(["tourist", "organizer"] as const).map((m) => (
                        <button
                          key={m}
                          type="button"
                          role="radio"
                          aria-checked={mode === m}
                          disabled={pending}
                          onClick={() => mode !== m && void switchTo(m)}
                          className={cn(
                            "inline-flex h-12 items-center justify-center gap-2 rounded-[12px] border px-3 text-[15px] font-semibold transition-colors duration-150",
                            mode === m
                              ? "border-primary bg-secondary text-primary"
                              : "border-border bg-card text-foreground",
                          )}
                        >
                          {m === "organizer" ? t.nav.modeOrganizer : t.nav.modeTourist}
                          {m === "organizer" && newCount > 0 ? <NewCount count={newCount} /> : null}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <Link
                      to="/organizer/onboarding"
                      className="inline-flex h-12 items-center justify-center rounded-[12px] border border-border px-4 text-[15px] font-semibold text-foreground"
                    >
                      {t.nav.becomeOrganizer}
                    </Link>
                  )
                ) : null}
                {isAdmin ? (
                  <Link
                    to="/admin"
                    className="inline-flex h-12 items-center justify-center rounded-[12px] border border-border px-4 text-[15px] font-semibold text-foreground"
                  >
                    {t.nav.adminPanel}
                  </Link>
                ) : null}
                <button
                  type="button"
                  onClick={onSignOut}
                  className="inline-flex h-12 items-center justify-center rounded-[12px] border border-border px-4 text-[15px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary"
                >
                  {t.nav.logout}
                </button>
              </div>
            ) : loading ? null : (
              <Link
                to={lang === "en" ? "/en/login" : "/login"}
                className="mt-3 inline-flex h-12 items-center justify-center rounded-[12px] bg-primary px-4 text-[15px] font-semibold text-primary-foreground"
              >
                {t.nav.login}
              </Link>
            )}
          </nav>
        </div>
      ) : null}
    </header>
  );
}

function initials(name: string) {
  const parts = name
    .replace(/@.*/, "")
    .split(/[\s._-]+/)
    .filter(Boolean);
  const letters = parts.slice(0, 2).map((p) => p[0]!.toUpperCase());
  return letters.join("") || "?";
}

function UserMenu({
  name,
  email,
  avatarUrl,
  cabinet,
  isOrganizer,
  isAdmin,
  mode,
  newCount,
  switching,
  onSwitch,
  onSignOut,
}: {
  name: string;
  email: string;
  avatarUrl: string | null;
  cabinet: "/account" | "/organizer" | null;
  isOrganizer: boolean;
  isAdmin: boolean;
  mode: ActiveMode;
  newCount: number;
  switching: boolean;
  onSwitch: (mode: ActiveMode) => void;
  onSignOut: () => void;
}) {
  const t = useT();
  const item = "cursor-pointer rounded-[8px] px-2.5 py-2 text-[15px]";
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger
        aria-label={t.nav.userMenu}
        className="hidden rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 md:inline-flex"
      >
        <Avatar className="h-10 w-10 border border-border">
          {avatarUrl ? <AvatarImage src={avatarUrl} alt={name} className="object-cover" /> : null}
          <AvatarFallback className="bg-secondary text-[14px] font-semibold text-primary">
            {initials(name)}
          </AvatarFallback>
        </Avatar>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60 rounded-[12px] p-1.5">
        <DropdownMenuLabel className="px-2.5 py-2">
          <span className="block truncate text-[15px] font-semibold text-foreground">{name}</span>
          {email && email !== name ? (
            <span className="block truncate text-[13px] font-normal text-muted-foreground">
              {email}
            </span>
          ) : null}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {isOrganizer ? (
          <>
            <DropdownMenuLabel className="px-2.5 pb-1 pt-1.5 text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">
              {t.nav.modeLabel}
            </DropdownMenuLabel>
            {(["tourist", "organizer"] as const).map((m) => (
              <DropdownMenuItem
                key={m}
                role="menuitemradio"
                aria-checked={mode === m}
                disabled={switching}
                onSelect={() => mode !== m && onSwitch(m)}
                className={item}
              >
                <Check className={cn("h-4 w-4", mode === m ? "text-primary" : "opacity-0")} />
                <span className={cn(mode === m && "font-semibold text-primary")}>
                  {m === "organizer" ? t.nav.modeOrganizer : t.nav.modeTourist}
                </span>
                {m === "organizer" && newCount > 0 ? (
                  <NewCount count={newCount} className="ml-auto" />
                ) : null}
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
          </>
        ) : (
          <DropdownMenuItem asChild className={item}>
            <Link to="/organizer/onboarding">
              <UserPlus className="h-4 w-4" />
              {t.nav.becomeOrganizer}
            </Link>
          </DropdownMenuItem>
        )}
        {cabinet ? (
          <DropdownMenuItem
            asChild
            className="cursor-pointer rounded-[8px] px-2.5 py-2 text-[15px]"
          >
            <Link to={cabinet}>
              <LayoutDashboard className="h-4 w-4" />
              {t.nav.cabinet}
            </Link>
          </DropdownMenuItem>
        ) : null}
        {isAdmin ? (
          <DropdownMenuItem asChild className={item}>
            <Link to="/admin">
              <Shield className="h-4 w-4" />
              {t.nav.adminPanel}
            </Link>
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem
          onSelect={onSignOut}
          className="cursor-pointer rounded-[8px] px-2.5 py-2 text-[15px]"
        >
          <LogOut className="h-4 w-4" />
          {t.nav.logout}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function modeButtonClass(transparent: boolean) {
  return cn(
    "mr-2 hidden rounded-[12px] px-3 py-2 text-[15px] font-semibold transition-colors duration-150 md:inline-flex",
    transparent
      ? "text-primary-foreground hover:bg-primary-foreground/10"
      : "text-foreground hover:bg-secondary",
  );
}

function NewCount({ count, className }: { count: number; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-destructive px-1.5 text-[11px] font-bold leading-none text-destructive-foreground",
        className,
      )}
    >
      {count > 99 ? "99+" : count}
    </span>
  );
}

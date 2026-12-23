import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import {
  ArrowLeft,
  Backpack,
  BedDouble,
  CardSim,
  Check,
  ChevronDown,
  LayoutDashboard,
  LogIn,
  LogOut,
  Menu,
  Shield,
  Smartphone,
  Store,
  UserPlus,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { isTabRoot } from "@/components/app-shell/tabs";
import { useGoBack } from "@/components/app-shell/useGoBack";
import { BattleMenuCard, BattleNavTab, useBattleNav } from "@/components/battle/BattleNav";
import { Logo } from "@/components/Logo";
import { HeaderBanners } from "@/components/HeaderBanners";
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
import { NotificationsBell } from "@/components/social/Notifications";
import { isHomePath, routeTo, stripLang, useLang, useT, type Dict, type SiteLang } from "@/i18n";
import ru from "@/i18n/ru";
import { cabinetPath, shownMode, useAuth, type ActiveMode } from "@/lib/auth";
import { isAdminProfile, isStaff } from "@/lib/staff";
import { useOrganizerNewBookingsCount } from "@/lib/booking";
import { useHotelsOn } from "@/lib/hotelsCategory";
import { shopIsNew, useShopOpen } from "@/lib/shop";
import { useEsimSalesOpen } from "@/lib/esim";
import { useMyHotelState } from "@/lib/hotelCabinet";
import { useMyShopState } from "@/lib/shopCabinet";
import { useContestBanner } from "@/lib/contests";
import { useSwitchMode } from "@/lib/mode";
import { useMiniApp } from "@/lib/tma";
import { cn, nameInitials } from "@/lib/utils";

// Every link in the page's language. The catalog has no link of its own: the
// tours are on the home page the logo opens, and in the footer.
const navLinks = (
  t: Dict,
  lang: SiteLang,
  shopOpen: boolean,
  hotelsOn: boolean,
  battleNav: boolean,
) =>
  [
    // «Всё для туристов» (docs/shop.md): set apart by its fill, the backpack and «Новое»;
    // gone while an administrator keeps the section hidden («Скрыть раздел»).
    ...(shopOpen ? [{ to: routeTo(lang, "/shop"), label: t.nav.gear, gear: true } as const] : []),
    // «Отели» (docs/hotels-plan.md), with the flag «hotels»; on phones — a row of the menu.
    ...(hotelsOn
      ? [{ to: routeTo(lang, "/hotels"), label: t.hotels.guest.title, hotels: true } as const]
      : []),
    // «Батл областей» (docs/battle.md): the arena's dark pill, with the flags
    // «battle» and «battle_nav» both on; on phones — a card in the menu.
    ...(battleNav
      ? [{ to: routeTo(lang, "/battle"), label: t.nav.battle, battle: true } as const]
      : []),
    // «Сервисы» opens eSIM Travel (docs/extra.md); on phones it is in the menu.
    { to: routeTo(lang, "/esim"), label: t.nav.services, services: true },
    { to: routeTo(lang, "/contests"), label: t.nav.contests, contests: true },
    { to: routeTo(lang, "/for-organizers"), label: t.nav.forOrganizers },
  ] as const;

/**
 * «Купить eSIM» (docs/extra.md): a row like the others, in the brand colour with
 * its icon, as «Войти» below; gone while sales are closed. Buy Tickets is hidden
 * until it exists. Its own component: the catalogue is read when the menu opens.
 */
function EsimMenuLink() {
  const lang = useLang();
  const t = useT();
  if (!useEsimSalesOpen()) return null;
  return (
    <Link
      to={routeTo(lang, "/esim")}
      className="inline-flex items-center gap-2.5 self-start py-3 text-[17px] font-semibold text-primary transition-colors duration-150 hover:text-primary/80"
    >
      <CardSim className="h-5 w-5" aria-hidden />
      {t.extra.esim}
    </Link>
  );
}

/** «Новое» by «Всё для туристов» (until SHOP_NEW_UNTIL, src/lib/shop.ts). */
function NewMark() {
  const t = useT();
  return (
    <span className="rounded-full bg-rating px-1.5 py-0.5 text-[10px] font-bold uppercase leading-none tracking-wide text-foreground">
      {t.shop.new}
    </span>
  );
}

function LiveDot() {
  return (
    <span
      aria-hidden
      className="ml-1.5 inline-block h-2 w-2 -translate-y-2 rounded-full bg-rating align-middle"
    />
  );
}

/** Cabinet pages without a title of their own (they share the cabinet's). */
const screenTitles = (t: Dict): Record<string, string> => ({
  "/account/completed": t.cabinet.account.nav.completed,
  "/account/reviews": t.cabinet.account.nav.reviews,
  "/account/contests": t.cabinet.account.nav.contests,
  "/account/profile": t.appShell.personal,
  "/organizer/plan": t.cabinet.organizer.nav.plan,
});

/** The page's <title> as it changes (route heads set it after loading). */
function useDocumentTitle() {
  const [title, setTitle] = useState("");
  useEffect(() => {
    const read = () => setTitle(document.title);
    read();
    const observer = new MutationObserver(read);
    observer.observe(document.head, { subtree: true, childList: true, characterData: true });
    return () => observer.disconnect();
  }, []);
  return title;
}

/**
 * Phones, signed in, below the tab pages: a back arrow and the screen title
 * («Тур — 18 500 сом | Tourricon» → «Тур»). Back goes back in the app, or to
 * the page's tab when the page was opened directly (useGoBack). Inside
 * Telegram the arrow is Telegram's own, in its top bar
 * (docs/telegram-mini-app.md): here only the title stays.
 */
function BackTitle({ inverted }: { inverted: boolean }) {
  const t = useT();
  const path = stripLang(useRouterState({ select: (s) => s.location.pathname }));
  const documentTitle = useDocumentTitle();
  const title = screenTitles(t)[path] ?? documentTitle.split(/\s[—|]\s/)[0] ?? "";
  const back = useGoBack();
  const inTelegram = useMiniApp().ready;

  return (
    <div className="flex min-w-0 items-center gap-1 md:hidden">
      {inTelegram ? null : (
        <button
          type="button"
          aria-label={t.appShell.back}
          onClick={back}
          className={cn(
            "-ml-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] transition-colors duration-150",
            inverted ? "text-primary-foreground" : "text-foreground hover:bg-secondary",
          )}
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
      )}
      <span
        className={cn(
          "truncate text-[17px] font-semibold",
          inverted ? "text-primary-foreground" : "text-foreground",
        )}
      >
        {title}
      </span>
    </div>
  );
}

export function SiteHeader() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const isHome = isHomePath(pathname);
  const lang = useLang();
  const t = useT();
  const shopOpen = useShopOpen();
  const hotelsOn = useHotelsOn();
  const battleNav = useBattleNav();
  const links = navLinks(t, lang, shopOpen, hotelsOn, battleNav);
  // A dot by «Contests» while one is open for entries or votes.
  const contestLive = !!useContestBanner(lang).data;
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const { loading, user, profile, signOut } = useAuth();
  const cabinet = profile ? cabinetPath(profile, lang) : null;
  const isOrganizer = !!profile?.organizer_id;
  const mode = shownMode(profile);
  // Phones, signed in: the tab bar replaces the burger; nested pages get a back arrow.
  const nested = !!user && !isTabRoot(stripLang(pathname));
  const isAdmin = isAdminProfile(profile);
  const staff = isStaff(profile);
  const hasShop = !!useMyShopState().data?.seller;
  const hotelHost = useMyHotelState().data?.host ?? null;
  const newCount = useOrganizerNewBookingsCount().data ?? 0;
  const { switchTo, pending } = useSwitchMode();

  const onSignOut = async () => {
    await signOut();
    void navigate({ to: routeTo(lang, "/") });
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
        // Only colours animate: a transition on the border width or the blur
        // re-lays out the page on every scroll of the home page.
        "fixed inset-x-0 top-0 z-50 border-b transition-[background-color,border-color] duration-200",
        transparent
          ? "border-transparent bg-transparent"
          : "border-border bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/80",
      )}
    >
      <HeaderBanners />
      {/* Phones (below 768 px), like an app: the menu on the left (guests) or «Назад» with the
          screen's title (nested pages), the logo in the middle, the language on the right.
          From 768 px: the logo and the links on the left, the rest on the right. */}
      <div
        className={cn(
          "container-page grid h-16 items-center gap-2 md:h-20 md:grid-cols-[minmax(0,1fr)_auto] md:gap-4",
          nested
            ? "grid-cols-[minmax(0,1fr)_auto]"
            : "grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]",
        )}
      >
        <div className="flex min-w-0 items-center gap-6 lg:gap-10">
          {nested ? <BackTitle inverted={transparent} /> : null}
          {/* Phones, tab pages: the bell on the left — the logo is in the middle. */}
          {user && mode === "tourist" && !nested ? (
            <NotificationsBell inverted={transparent} className="md:hidden" />
          ) : null}
          {!loading && !user ? (
            <button
              type="button"
              aria-label={open ? t.nav.closeMenu : t.nav.openMenu}
              aria-expanded={open}
              onClick={() => setOpen((v) => !v)}
              className={cn(
                "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] border transition-colors duration-150 md:hidden",
                transparent
                  ? "border-primary-foreground/30 text-primary-foreground"
                  : "border-border text-foreground hover:bg-secondary",
              )}
            >
              {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          ) : null}
          <Logo inverted={transparent} className="hidden md:inline-flex" />
          {/* One line of links: what does not fit beside the buttons on the right
              wraps to a second line that is cut off — the last link leaves quietly
              instead of running under the bell (a signed-in traveller has the bell,
              the language and «Стать организатором» there). The padding keeps
              the focus ring of the «Всё для туристов» pill whole. */}
          <nav className="hidden min-w-0 flex-1 flex-wrap content-start items-center gap-x-5 gap-y-10 overflow-hidden md:-my-1 md:flex md:h-11 md:py-1 lg:gap-x-8">
            {links.map((link) =>
              "services" in link ? (
                <ServicesMenu key={link.label} transparent={transparent} />
              ) : "battle" in link ? (
                <BattleNavTab key={link.label} overPhoto={transparent} />
              ) : "gear" in link ? (
                <Link
                  key={link.label}
                  to={link.to}
                  data-testid="nav-shop"
                  className={cn(
                    "inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-[14px] font-semibold transition-colors duration-150 lg:text-[15px]",
                    transparent
                      ? "bg-primary-foreground/15 text-primary-foreground hover:bg-primary-foreground/25"
                      : "bg-secondary text-primary hover:bg-secondary/70",
                  )}
                >
                  <Backpack className="h-4 w-4" aria-hidden />
                  {link.label}
                  {shopIsNew() ? <NewMark /> : null}
                </Link>
              ) : (
                <Link
                  key={link.label}
                  to={link.to}
                  className={cn(
                    "whitespace-nowrap text-[14px] font-medium transition-colors duration-150 lg:text-[15px]",
                    transparent
                      ? "text-primary-foreground/90 hover:text-primary-foreground"
                      : "text-muted-foreground hover:text-primary",
                  )}
                >
                  {link.label}
                  {"contests" in link && contestLive ? <LiveDot /> : null}
                </Link>
              ),
            )}
          </nav>
        </div>

        {/* The phone's logo, in the middle (not on nested pages: their title is there). */}
        {nested ? null : <Logo inverted={transparent} className="justify-self-center md:hidden" />}

        <div className="flex items-center justify-end gap-2">
          {/* Friends and trips (docs/social.md): the traveller's bell, after sign-in only. */}
          {user && mode === "tourist" ? (
            <NotificationsBell
              inverted={transparent}
              {...(nested ? {} : { className: "hidden md:inline-flex" })}
            />
          ) : null}
          <LanguageSwitch inverted={transparent} />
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
                username={profile?.username ?? null}
                email={user.email ?? ""}
                avatarUrl={profile?.avatar_url ?? null}
                cabinet={cabinet}
                isOrganizer={isOrganizer}
                isAdmin={isAdmin}
                staff={staff}
                hasShop={hasShop}
                hotelRequests={hotelHost ? hotelHost.requests_new : null}
                mode={mode}
                newCount={newCount}
                switching={pending}
                onSwitch={(m) => void switchTo(m)}
                onSignOut={onSignOut}
              />
            </>
          ) : (
            <Link
              to={routeTo(lang, "/login")}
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
        </div>
      </div>

      {open ? (
        <div className="max-h-[calc(100dvh-4rem)] overflow-y-auto overscroll-contain border-t border-border bg-card md:hidden">
          <nav className="container-page flex flex-col py-4">
            {/* «Батл областей»: its own card, first in the menu. */}
            {battleNav ? <BattleMenuCard className="mb-2" /> : null}
            {links
              .filter(
                (link) =>
                  !("services" in link) &&
                  !("gear" in link) &&
                  !("hotels" in link) &&
                  !("battle" in link),
              )
              .map((link) => (
                <Link
                  key={link.label}
                  to={link.to}
                  className="py-3 text-[17px] font-medium text-foreground transition-colors duration-150 hover:text-primary"
                >
                  {link.label}
                  {"contests" in link && contestLive ? <LiveDot /> : null}
                </Link>
              ))}
            <Link
              to={routeTo(lang, "/about")}
              className="py-3 text-[17px] font-medium text-foreground transition-colors duration-150 hover:text-primary"
            >
              {t.nav.about}
            </Link>
            {/* «Всё для туристов» (docs/shop.md): its own row with the backpack. */}
            {shopOpen ? (
              <Link
                to={routeTo(lang, "/shop")}
                data-testid="menu-shop"
                className="inline-flex items-center gap-2.5 self-start py-3 text-[17px] font-semibold text-primary transition-colors duration-150 hover:text-primary/80"
              >
                <Backpack className="h-5 w-5" aria-hidden />
                {t.nav.gear}
                {shopIsNew() ? <NewMark /> : null}
              </Link>
            ) : null}
            {hotelsOn ? (
              <Link
                to={routeTo(lang, "/hotels")}
                data-testid="menu-hotels"
                className="inline-flex items-center gap-2.5 self-start py-3 text-[17px] font-semibold text-primary transition-colors duration-150 hover:text-primary/80"
              >
                <BedDouble className="h-5 w-5" aria-hidden />
                {t.hotels.guest.title}
              </Link>
            ) : null}
            <EsimMenuLink />
            {/* Signing in is the card at the bottom (GuestAuthBar); here a quiet line for
                when it is closed (docs/app-shell.md, «Баннер входа»). */}
            <Link
              to={routeTo(lang, "/login")}
              className="inline-flex items-center gap-2.5 self-start py-3 text-[17px] font-semibold text-primary transition-colors duration-150 hover:text-primary/80"
            >
              <LogIn className="h-5 w-5" aria-hidden />
              {t.appShell.authBar.menu}
            </Link>
          </nav>
        </div>
      ) : null}
    </header>
  );
}

function UserMenu({
  name,
  username,
  email,
  avatarUrl,
  cabinet,
  isOrganizer,
  isAdmin,
  staff,
  hasShop,
  hotelRequests,
  mode,
  newCount,
  switching,
  onSwitch,
  onSignOut,
}: {
  name: string;
  username: string | null;
  email: string;
  avatarUrl: string | null;
  cabinet: ReturnType<typeof cabinetPath> | null;
  isOrganizer: boolean;
  isAdmin: boolean;
  /** An admin or a moderator: the panel link (docs/moderators.md). */
  staff: boolean;
  /** The account has a shop: «Мой магазин» (docs/shop.md, «Режим магазина»). */
  hasShop: boolean;
  /**
   * The new requests of an owner in «Отельный бизнес» (docs/hotels-plan.md);
   * null: the account has no such cabinet.
   */
  hotelRequests: number | null;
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
            {nameInitials(name)}
          </AvatarFallback>
        </Avatar>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60 rounded-[12px] p-1.5">
        <DropdownMenuLabel className="px-2.5 py-2">
          <span className="block truncate text-[15px] font-semibold text-foreground">{name}</span>
          {username ? (
            <span className="block truncate text-[13px] font-normal text-muted-foreground">
              @{username}
            </span>
          ) : null}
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
        {hasShop ? (
          <DropdownMenuItem asChild className={item}>
            <Link to="/shop-cabinet" data-testid="menu-my-shop">
              <Store className="h-4 w-4" />
              {t.nav.myShop}
            </Link>
          </DropdownMenuItem>
        ) : null}
        {hotelRequests !== null ? (
          <DropdownMenuItem asChild className={item}>
            <Link to="/hotel-cabinet" data-testid="menu-hotel-business">
              <BedDouble className="h-4 w-4" />
              {t.nav.hotelBusiness}
              {hotelRequests > 0 ? <NewCount count={hotelRequests} className="ml-auto" /> : null}
            </Link>
          </DropdownMenuItem>
        ) : null}
        {staff ? (
          <DropdownMenuItem asChild className={item}>
            <Link to="/admin">
              <Shield className="h-4 w-4" />
              {isAdmin ? t.nav.adminPanel : t.nav.moderatorPanel}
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

/** «Сервисы» in the header (docs/extra.md): opens eSIM Travel. */
function ServicesMenu({ transparent }: { transparent: boolean }) {
  const lang = useLang();
  const t = useT();
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger
        className={cn(
          "inline-flex items-center gap-1 whitespace-nowrap rounded-[8px] text-[14px] font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-4 lg:text-[15px]",
          transparent
            ? "text-primary-foreground/90 hover:text-primary-foreground focus-visible:outline-primary-foreground"
            : "text-muted-foreground hover:text-primary focus-visible:outline-primary data-[state=open]:text-primary",
        )}
      >
        {t.nav.services}
        <ChevronDown className="h-3.5 w-3.5 opacity-70" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-52 rounded-[12px] p-1.5">
        <DropdownMenuItem asChild>
          <Link
            to={routeTo(lang, "/esim")}
            className="flex cursor-pointer items-center gap-2.5 rounded-[8px] px-2.5 py-2 text-[15px]"
          >
            <Smartphone className="h-4 w-4 text-primary" />
            {t.extra.esim}
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function modeButtonClass(transparent: boolean) {
  return cn(
    "mr-2 hidden rounded-[12px] px-3 py-2 text-[15px] font-semibold transition-colors duration-150 lg:inline-flex",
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

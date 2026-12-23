import { BattleMenuCard, useBattleNav } from "@/components/battle/BattleNav";
import { Link } from "@tanstack/react-router";
import {
  Award,
  Backpack,
  BedDouble,
  BriefcaseBusiness,
  Building2,
  CalendarCheck,
  Camera,
  CardSim,
  Check,
  ChevronRight,
  Compass,
  ExternalLink,
  MessageSquareText,
  MessagesSquare,
  Mountain,
  Plus,
  Settings,
  Shield,
  Smartphone,
  Star,
  Store,
  Ticket,
  Trophy,
  UsersRound,
} from "lucide-react";
import type { ReactNode } from "react";
import { accountPath } from "@/components/account/paths";
import { Group, Row } from "@/components/account/SettingsList";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { routeTo, useLang, useT } from "@/i18n";
import { shownMode, useAuth, type ActiveMode } from "@/lib/auth";
import { useXpOn } from "@/lib/xp";
import { todayISO, useMyBookings, useMyReviewedBookingIds } from "@/lib/booking";
import { useEsimSalesOpen, useMyEsimOrders } from "@/lib/esim";
import { useSwitchMode } from "@/lib/mode";
import { useMyOrganizer, useOrganizerStats } from "@/lib/organizer";
import { isAdminProfile, isStaff } from "@/lib/staff";
import { canReview } from "@/lib/reviews";
import { useShopOpen } from "@/lib/shop";
import { useFlag } from "@/lib/siteFlags";
import { useHotelsOpen, useMyHotelState } from "@/lib/hotelCabinet";
import { useHotelsOn } from "@/lib/hotelsCategory";
import { useMyShopState } from "@/lib/shopCabinet";
import { useGroupAdditionIds, useSocialCounts } from "@/lib/social";
import { cn, nameInitials } from "@/lib/utils";
import { useMessagesUnread } from "@/lib/teamChat";

/*
 * «Профиль» on a phone (docs/app-shell.md, «Профиль на телефоне»): the person,
 * the account's two sides side by side — «Путешественник» and «Организатор»,
 * each with its numbers — and the active side's sections. A tap on the other
 * card switches the mode (and the tab bar) right here. One line reminds of a
 * trip to rate; the rest is in «Настройки».
 */
export function ProfileHub({ className }: { className?: string }) {
  const dict = useT();
  const t = dict.cabinet.account.hub;
  const nav = dict.cabinet.account.nav;
  const lang = useLang();
  const { profile } = useAuth();
  const mode = shownMode(profile);
  const isOrganizer = !!profile?.organizer_id;
  const { switchTo, pending } = useSwitchMode();
  const social = useSocialCounts().data;
  // Messages between friends (docs/friend-chat.md) and from the team (docs/team-chat.md).
  const messages = useMessagesUnread(!!social);

  // The traveller's numbers.
  const bookings = useMyBookings().data ?? [];
  const reviewed = useMyReviewedBookingIds().data;
  const additions = useGroupAdditionIds(lang);
  const today = todayISO();
  const waiting = bookings.filter((b) => b.status === "new").length;
  const upcoming = bookings.filter(
    (b) => b.status === "accepted" && b.desired_date >= today,
  ).length;
  const toReview = bookings.filter((b) => !additions.has(b.id) && canReview(b, reviewed)).length;

  // The organizer's.
  const organizer = useMyOrganizer().data;
  const stats = useOrganizerStats(isOrganizer).data;
  const hasEsims = (useMyEsimOrders().data?.orders.length ?? 0) > 0;
  // «Мой магазин» (docs/shop.md, «Как магазин появляется»): for an account
  // with a shop; an application that waits or was rejected keeps its own row,
  // so its state is one tap away. «Стать продавцом» is business: the
  // organizer's side offers it while the section is open; a traveller finds it
  // on /shop («Есть прокат или магазин?»).
  const shopState = useMyShopState().data;
  const hasShop = !!shopState?.seller;
  const hasApplication = !hasShop && !!shopState?.application;
  // «Отельный бизнес» (docs/hotels-plan.md): an owner sees it even while the
  // section is closed — there are guests' requests to answer.
  const hotels = useMyHotelState().data;
  const hotelsOpen = useHotelsOpen();
  const hotelsOn = useHotelsOn();
  const shopOpen = useShopOpen();
  const esimOpen = useEsimSalesOpen();
  // «Опыт и награды» (docs/xp.md): with the flag «battle».
  const xpOn = useXpOn();
  // Hike claims for experience (docs/xp-claims.md).
  const claimsOpen = useFlag("xp_claims");
  const battleNav = useBattleNav();

  const switchHere = (to: ActiveMode) => {
    if (to === mode || pending) return;
    void switchTo(to, routeTo(lang, "/account"));
  };

  const name = profile?.name?.trim() || "";
  const username = profile?.username;

  return (
    <div className={cn("flex flex-col gap-4", className)} data-testid="profile-hub">
      <h1 className="h2-display text-foreground">{t.title}</h1>

      <Link
        to={username ? routeTo(lang, "/u/$username") : accountPath(lang, "profile")}
        params={username ? { username } : (undefined as never)}
        className="flex items-center gap-3 rounded-[16px] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary"
      >
        <Avatar className="h-12 w-12 border border-border">
          {profile?.avatar_url ? (
            <AvatarImage src={profile.avatar_url} alt="" className="object-cover" />
          ) : null}
          <AvatarFallback className="bg-secondary text-[17px] font-bold text-primary">
            {nameInitials(name || "?")}
          </AvatarFallback>
        </Avatar>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[17px] font-bold text-foreground">{name}</span>
          <span className="block truncate text-[13px] text-muted-foreground">
            {username ? `@${username} · ${t.myProfile}` : t.noUsername}
          </span>
        </span>
        <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
      </Link>

      {profile && !profile.profile_completed_at ? (
        <Link
          to={accountPath(lang, "complete")}
          className="flex items-center gap-3 rounded-[14px] bg-[var(--plan-bg)] px-4 py-3 text-[13px] font-semibold text-[var(--plan-ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <Camera className="h-5 w-5 shrink-0" aria-hidden />
          <span className="flex-1">{t.complete}</span>
          <ChevronRight className="h-4 w-4 shrink-0" aria-hidden />
        </Link>
      ) : null}

      <div role="group" aria-label={t.modes} className="grid grid-cols-2 gap-2.5">
        <SideCard
          active={mode === "tourist"}
          icon={Compass}
          title={t.traveller}
          badge={mode === "tourist" ? 0 : waiting}
          disabled={pending}
          onPick={() => switchHere("tourist")}
          lines={
            waiting || upcoming
              ? [
                  waiting ? t.pending.replace("{count}", String(waiting)) : null,
                  upcoming ? t.upcoming.replace("{count}", String(upcoming)) : null,
                ]
              : [t.noBookings]
          }
          here={t.here}
          go={t.go}
        />
        {isOrganizer ? (
          <SideCard
            active={mode === "organizer"}
            icon={BriefcaseBusiness}
            title={t.organizer}
            badge={mode === "organizer" ? 0 : (stats?.new_bookings ?? 0)}
            disabled={pending}
            onPick={() => switchHere("organizer")}
            lines={[
              organizer?.display_name ?? null,
              stats ? t.newRequests.replace("{count}", String(stats.new_bookings)) : null,
              stats ? t.toursOnSite.replace("{count}", String(stats.published_tours)) : null,
            ]}
            here={t.here}
            go={t.go}
          />
        ) : (
          <Link
            to="/organizer/onboarding"
            className="flex min-h-[152px] flex-col gap-1.5 rounded-[18px] border-[1.5px] border-dashed border-primary/40 p-3.5 text-foreground transition-colors duration-150 hover:bg-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-[12px] bg-secondary text-primary">
              <Plus className="h-5 w-5" aria-hidden />
            </span>
            <span className="mt-1 text-[16px] font-bold leading-snug">{t.becomeTitle}</span>
            <span className="text-[13px] text-muted-foreground">{t.becomeText}</span>
            <span className="mt-auto inline-flex items-center gap-1 text-[13px] font-bold text-primary">
              {t.becomeGo}
              <ChevronRight className="h-3.5 w-3.5" aria-hidden />
            </span>
          </Link>
        )}
      </div>
      {isOrganizer ? (
        <p className="-mt-1 text-center text-[12px] text-muted-foreground">{t.switchHint}</p>
      ) : null}

      {mode === "tourist" && toReview > 0 ? (
        <Link
          to={accountPath(lang, "completed")}
          className="flex items-center gap-3 rounded-[14px] border border-[var(--plan-border)] bg-[var(--plan-bg)] px-4 py-3 text-[15px] font-semibold text-[var(--plan-ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <Star className="h-5 w-5 shrink-0" aria-hidden />
          <span className="flex-1">{t.review}</span>
          <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-[var(--plan-accent)] px-2 text-[12px] font-bold text-[var(--plan-on-accent)]">
            {toReview}
          </span>
          <ChevronRight className="h-4 w-4 shrink-0" aria-hidden />
        </Link>
      ) : null}

      {/* «Батл областей» (docs/battle.md): the signed-in have no burger on phones —
          their menu is this page, so the battle's card stands here. */}
      {mode === "tourist" && battleNav ? <BattleMenuCard /> : null}

      {mode === "tourist" ? (
        <Group title={t.travel}>
          <Row to={accountPath(lang, "bookings")} icon={Ticket} count={waiting}>
            {t.bookings}
          </Row>
          <Row to={accountPath(lang, "completed")} icon={CalendarCheck}>
            {nav.completed}
          </Row>
          <Row to={accountPath(lang, "reviews")} icon={MessageSquareText}>
            {nav.reviews}
          </Row>
          {social ? (
            <Row to={accountPath(lang, "friends")} icon={UsersRound} count={social.requests}>
              {nav.friends}
            </Row>
          ) : null}
          <Row to={accountPath(lang, "messages")} icon={MessagesSquare} count={messages}>
            {nav.messages}
          </Row>
          <Row to={accountPath(lang, "contests")} icon={Trophy}>
            {nav.contests}
          </Row>
          {xpOn ? (
            <Row to={accountPath(lang, "xp")} icon={Award}>
              {nav.xp}
            </Row>
          ) : null}
          {claimsOpen ? (
            <Row to={accountPath(lang, "xpClaims")} icon={Mountain}>
              {nav.xpClaims}
            </Row>
          ) : null}
        </Group>
      ) : (
        <Group
          title={organizer?.display_name ? `${t.business} · ${organizer.display_name}` : t.business}
        >
          <Row to="/organizer/tours/new" icon={Plus}>
            {t.addTour}
          </Row>
          <Row to="/organizer/profile" icon={Building2}>
            {t.organizerProfile}
          </Row>
          {/* The chat with the team (docs/team-chat.md) and friends, in the organizer's cabinet. */}
          <Row to="/organizer/messages" icon={MessagesSquare} count={messages}>
            {nav.messages}
          </Row>
          {organizer?.slug ? (
            <Row to="/organizers/$slug" params={{ slug: organizer.slug }} icon={ExternalLink}>
              {t.publicPage}
            </Row>
          ) : null}
        </Group>
      )}

      <Group label={t.settings}>
        {/* «Снаряжение» (docs/shop.md) is for travellers: on phones the tab bar has no place for it. */}
        {shopOpen && mode === "tourist" ? (
          <Row to={routeTo(lang, "/shop")} icon={Backpack} accent>
            {dict.nav.gear}
          </Row>
        ) : null}
        {/* «Отели» (docs/hotels-plan.md), with the flag «hotels»: for travellers too. */}
        {hotelsOn && mode === "tourist" ? (
          <Row to={routeTo(lang, "/hotels")} icon={BedDouble} accent>
            {dict.hotels.guest.title}
          </Row>
        ) : null}
        {hasShop ? (
          <Row to="/shop-cabinet" icon={Store}>
            {dict.nav.myShop}
          </Row>
        ) : hasApplication ? (
          <Row to={routeTo(lang, "/shop/sell")} icon={Store}>
            {dict.nav.sellerApplication}
          </Row>
        ) : shopOpen && mode === "organizer" ? (
          <Row to={routeTo(lang, "/shop/sell")} icon={Store}>
            {dict.nav.becomeSeller}
          </Row>
        ) : null}
        {hotels?.host ? (
          <Row to="/hotel-cabinet" icon={BedDouble} count={hotels.host.requests_new}>
            {dict.nav.hotelBusiness}
          </Row>
        ) : hotelsOpen && hotels?.application ? (
          <Row to={routeTo(lang, "/hotel-business")} icon={BedDouble}>
            {dict.nav.hotelApplication}
          </Row>
        ) : hotelsOpen && mode === "organizer" ? (
          <Row to={routeTo(lang, "/hotel-business")} icon={BedDouble}>
            {dict.nav.becomeHost}
          </Row>
        ) : null}
        {/* Gone while eSIM sales are closed (docs/extra.md). */}
        {esimOpen ? (
          <Row to={routeTo(lang, "/esim")} icon={CardSim} accent>
            {dict.extra.esim}
          </Row>
        ) : null}
        {hasEsims ? (
          <Row to={accountPath(lang, "esim")} icon={Smartphone}>
            {nav.esim}
          </Row>
        ) : null}
        {isStaff(profile) ? (
          <Row to="/admin" icon={Shield}>
            {isAdminProfile(profile) ? dict.nav.adminPanel : dict.nav.moderatorPanel}
          </Row>
        ) : null}
        <Row to={accountPath(lang, "settings")} icon={Settings}>
          {t.settings}
        </Row>
      </Group>
    </div>
  );
}

/**
 * One side of the account. The active one is outlined, «Вы здесь»; the other
 * is a button that switches to it, with its unseen count.
 */
function SideCard({
  active,
  icon: Icon,
  title,
  lines,
  badge,
  disabled,
  onPick,
  here,
  go,
}: {
  active: boolean;
  icon: typeof Compass;
  title: string;
  lines: (string | null)[];
  badge: number;
  disabled: boolean;
  onPick: () => void;
  here: string;
  go: string;
}) {
  const body: ReactNode = (
    <>
      {badge > 0 ? (
        // The number is in the card's own lines too («Новых заявок: 3»): the name starts with the side.
        <span
          aria-hidden
          className="absolute right-3 top-3 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-[11px] font-bold text-primary-foreground"
        >
          {badge > 99 ? "99+" : badge}
        </span>
      ) : null}
      <span
        className={cn(
          "flex h-9 w-9 items-center justify-center rounded-[12px]",
          active ? "bg-primary text-primary-foreground" : "bg-secondary text-primary",
        )}
      >
        <Icon className="h-5 w-5" aria-hidden />
      </span>
      <span className="mt-1 text-[16px] font-bold text-foreground">{title}</span>
      {lines
        .filter((l): l is string => !!l)
        .map((l) => (
          <span key={l} className="truncate text-[13px] text-muted-foreground">
            {l}
          </span>
        ))}
      <span className="mt-auto inline-flex items-center gap-1 text-[13px] font-bold text-primary">
        {active ? (
          <>
            <Check className="h-3.5 w-3.5" strokeWidth={3} aria-hidden />
            {here}
          </>
        ) : (
          <>
            {go}
            <ChevronRight className="h-3.5 w-3.5" aria-hidden />
          </>
        )}
      </span>
    </>
  );
  const box =
    "relative flex min-h-[152px] min-w-0 flex-col gap-1.5 rounded-[18px] bg-card p-3.5 text-left";
  if (active) {
    return (
      <div
        aria-current="true"
        className={cn(
          box,
          "border-2 border-primary p-[13px] shadow-[0_4px_14px_rgb(15_110_116/0.14)]",
        )}
      >
        {body}
      </div>
    );
  }
  return (
    <button
      type="button"
      onClick={onPick}
      disabled={disabled}
      className={cn(
        box,
        "border border-border transition-colors duration-150 hover:bg-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-60",
      )}
    >
      {body}
    </button>
  );
}

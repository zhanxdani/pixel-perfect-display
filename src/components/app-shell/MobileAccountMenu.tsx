import { Link, useNavigate } from "@tanstack/react-router";
import {
  BadgePercent,
  Bell,
  CalendarCheck,
  ChevronRight,
  Handshake,
  LogOut,
  MessageSquareText,
  Repeat,
  Shield,
  Smartphone,
  Trophy,
  UserPlus,
  UserRound,
  UsersRound,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { accountPath } from "@/components/account/paths";
import { routeTo, useLang, useT } from "@/i18n";
import { useAuth, type ActiveMode } from "@/lib/auth";
import { isAdminProfile, isStaff } from "@/lib/staff";
import { useSwitchMode } from "@/lib/mode";
import { useSocialCounts } from "@/lib/social";
import { firstTabPath, tabTo } from "@/components/app-shell/tabs";
import { cn } from "@/lib/utils";

const row =
  "flex min-h-12 w-full items-center gap-3 px-4 py-3 text-left text-[15px] font-medium text-foreground transition-colors duration-150 hover:bg-secondary disabled:opacity-60";
/** eSIM Travel and Buy Tickets: the look of «Войти». */
const extraButton =
  "inline-flex h-11 items-center justify-center whitespace-nowrap rounded-[12px] bg-primary px-3 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90";

/**
 * Phones: what the burger menu and the cabinet sidebar used to offer, at the
 * top of «Профиль» (the tab bar's last tab), with EXTRA — eSIM Travel and
 * Buy Tickets — first. Hidden from 768px, where the sidebar and the header
 * menu (with «Сервисы») are back.
 */
export function MobileAccountMenu({ mode, className }: { mode: ActiveMode; className?: string }) {
  const lang = useLang();
  const dict = useT();
  const a = dict.cabinet.account.nav;
  const { profile, signOut } = useAuth();
  const navigate = useNavigate();
  const { switchTo, pending } = useSwitchMode();
  const isOrganizer = !!profile?.organizer_id;
  const other: ActiveMode = mode === "organizer" ? "tourist" : "organizer";
  // Friends and the bell (docs/social.md): only when they are there.
  const social = useSocialCounts().data;

  const onSignOut = async () => {
    await signOut();
    void navigate({ to: routeTo(lang, "/") });
  };

  return (
    <nav aria-label={dict.appShell.menuLabel} className={cn("md:hidden", className)}>
      {/* EXTRA: eSIM Travel (docs/extra.md); Buy Tickets is hidden until it exists. */}
      <p className="mb-2 px-1 text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">
        {dict.extra.label}
      </p>
      <div className="mb-4 grid gap-2">
        <Link to={routeTo(lang, "/esim")} className={extraButton}>
          {dict.extra.esim}
        </Link>
      </div>
      <ul className="divide-y divide-border overflow-hidden rounded-[16px] border border-border bg-card shadow-[var(--shadow-card)]">
        {mode === "tourist" ? (
          <>
            {social ? (
              <>
                <Item to={accountPath(lang, "friends")} icon={UsersRound} count={social.requests}>
                  {a.friends}
                </Item>
                <Item to={accountPath(lang, "notifications")} icon={Bell} count={social.unread}>
                  {a.notifications}
                </Item>
              </>
            ) : null}
            <Item to={accountPath(lang, "completed")} icon={CalendarCheck}>
              {a.completed}
            </Item>
            <Item to={accountPath(lang, "reviews")} icon={MessageSquareText}>
              {a.reviews}
            </Item>
            <Item to={accountPath(lang, "contests")} icon={Trophy}>
              {a.contests}
            </Item>
            <Item to={accountPath(lang, "esim")} icon={Smartphone}>
              {a.esim}
            </Item>
            <Item to={accountPath(lang, "profile")} icon={UserRound}>
              {dict.appShell.personal}
            </Item>
          </>
        ) : (
          <Item to="/organizer/plan" icon={BadgePercent}>
            {dict.cabinet.organizer.nav.plan}
          </Item>
        )}
        {isOrganizer ? (
          <li>
            <button
              type="button"
              disabled={pending}
              onClick={() => void switchTo(other, tabTo(lang, firstTabPath(other)))}
              className={row}
            >
              <Repeat className="h-5 w-5 shrink-0 text-primary" aria-hidden />
              <span className="flex-1">
                {other === "organizer" ? dict.nav.toOrganizerMode : dict.nav.toTouristMode}
              </span>
            </button>
          </li>
        ) : (
          <>
            <Item to="/organizer/onboarding" icon={UserPlus}>
              {dict.nav.becomeOrganizer}
            </Item>
            <Item to={routeTo(lang, "/for-organizers")} icon={Handshake}>
              {dict.nav.forOrganizers}
            </Item>
          </>
        )}
        {isStaff(profile) ? (
          <Item to="/admin" icon={Shield}>
            {isAdminProfile(profile) ? dict.nav.adminPanel : dict.nav.moderatorPanel}
          </Item>
        ) : null}
        <li>
          <button type="button" onClick={() => void onSignOut()} className={row}>
            <LogOut className="h-5 w-5 shrink-0 text-primary" aria-hidden />
            <span className="flex-1">{dict.nav.logout}</span>
          </button>
        </li>
      </ul>
    </nav>
  );
}

function Item({
  to,
  icon: Icon,
  count = 0,
  children,
}: {
  to:
    | ReturnType<typeof accountPath>
    | "/organizer/plan"
    | "/organizer/onboarding"
    | ReturnType<typeof routeTo<"/for-organizers">>
    | "/admin";
  icon: LucideIcon;
  /** A count next to the row: friend requests, unread notifications. */
  count?: number;
  children: ReactNode;
}) {
  return (
    <li>
      <Link to={to} className={row}>
        <Icon className="h-5 w-5 shrink-0 text-primary" aria-hidden />
        <span className="flex-1">{children}</span>
        {count > 0 ? (
          <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-secondary px-2 text-[13px] font-bold text-primary">
            {count}
          </span>
        ) : null}
        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
      </Link>
    </li>
  );
}

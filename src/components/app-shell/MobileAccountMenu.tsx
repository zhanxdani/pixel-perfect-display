import { Link, useNavigate } from "@tanstack/react-router";
import {
  BadgePercent,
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
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { accountPath } from "@/components/account/paths";
import { routeTo, useLang, useT } from "@/i18n";
import { useAuth, type ActiveMode } from "@/lib/auth";
import { useSwitchMode } from "@/lib/mode";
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

  const onSignOut = async () => {
    await signOut();
    void navigate({ to: routeTo(lang, "/") });
  };

  return (
    <nav aria-label={dict.appShell.menuLabel} className={cn("md:hidden", className)}>
      {/* EXTRA: eSIM Travel and Buy Tickets in one row (docs/extra.md). */}
      <p className="mb-2 px-1 text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">
        {dict.extra.label}
      </p>
      <div className="mb-4 grid grid-cols-2 gap-2">
        <Link to={routeTo(lang, "/esim")} className={extraButton}>
          {dict.extra.esim}
        </Link>
        <Link to={routeTo(lang, "/tickets")} className={extraButton}>
          {dict.extra.tickets}
        </Link>
      </div>
      <ul className="divide-y divide-border overflow-hidden rounded-[16px] border border-border bg-card shadow-[var(--shadow-card)]">
        {mode === "tourist" ? (
          <>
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
        {profile?.is_admin ? (
          <Item to="/admin" icon={Shield}>
            {dict.nav.adminPanel}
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
  children,
}: {
  to:
    | ReturnType<typeof accountPath>
    | "/organizer/plan"
    | "/organizer/onboarding"
    | ReturnType<typeof routeTo<"/for-organizers">>
    | "/admin";
  icon: LucideIcon;
  children: ReactNode;
}) {
  return (
    <li>
      <Link to={to} className={row}>
        <Icon className="h-5 w-5 shrink-0 text-primary" aria-hidden />
        <span className="flex-1">{children}</span>
        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
      </Link>
    </li>
  );
}

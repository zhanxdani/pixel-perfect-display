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
  Trophy,
  UserPlus,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import ru from "@/i18n/ru";
import { useAuth, type ActiveMode } from "@/lib/auth";
import { useSwitchMode } from "@/lib/mode";
import { firstTabPath, tabTo } from "@/components/app-shell/tabs";
import { cn } from "@/lib/utils";

const a = ru.cabinet.account.nav;
const row =
  "flex min-h-12 w-full items-center gap-3 px-4 py-3 text-left text-[15px] font-medium text-foreground transition-colors duration-150 hover:bg-secondary disabled:opacity-60";

/**
 * Phones: what the burger menu and the cabinet sidebar used to offer, at the
 * top of «Профиль» (the tab bar's last tab). Hidden from 768px, where the
 * sidebar and the header menu are back.
 */
export function MobileAccountMenu({ mode, className }: { mode: ActiveMode; className?: string }) {
  const { profile, signOut } = useAuth();
  const navigate = useNavigate();
  const { switchTo, pending } = useSwitchMode();
  const isOrganizer = !!profile?.organizer_id;
  const other: ActiveMode = mode === "organizer" ? "tourist" : "organizer";

  const onSignOut = async () => {
    await signOut();
    void navigate({ to: "/" });
  };

  return (
    <nav aria-label={ru.appShell.menuLabel} className={cn("md:hidden", className)}>
      <ul className="divide-y divide-border overflow-hidden rounded-[16px] border border-border bg-card shadow-[var(--shadow-card)]">
        {mode === "tourist" ? (
          <>
            <Item to="/account/completed" icon={CalendarCheck}>
              {a.completed}
            </Item>
            <Item to="/account/reviews" icon={MessageSquareText}>
              {a.reviews}
            </Item>
            <Item to="/account/contests" icon={Trophy}>
              {a.contests}
            </Item>
            <Item to="/account/profile" icon={UserRound}>
              {ru.appShell.personal}
            </Item>
          </>
        ) : (
          <Item to="/organizer/plan" icon={BadgePercent}>
            {ru.cabinet.organizer.nav.plan}
          </Item>
        )}
        {isOrganizer ? (
          <li>
            <button
              type="button"
              disabled={pending}
              onClick={() => void switchTo(other, tabTo("ru", firstTabPath(other)))}
              className={row}
            >
              <Repeat className="h-5 w-5 shrink-0 text-primary" aria-hidden />
              <span className="flex-1">
                {other === "organizer" ? ru.nav.toOrganizerMode : ru.nav.toTouristMode}
              </span>
            </button>
          </li>
        ) : (
          <>
            <Item to="/organizer/onboarding" icon={UserPlus}>
              {ru.nav.becomeOrganizer}
            </Item>
            <Item to="/for-organizers" icon={Handshake}>
              {ru.nav.forOrganizers}
            </Item>
          </>
        )}
        {profile?.is_admin ? (
          <Item to="/admin" icon={Shield}>
            {ru.nav.adminPanel}
          </Item>
        ) : null}
        <li>
          <button type="button" onClick={() => void onSignOut()} className={row}>
            <LogOut className="h-5 w-5 shrink-0 text-primary" aria-hidden />
            <span className="flex-1">{ru.nav.logout}</span>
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
    | "/account/completed"
    | "/account/reviews"
    | "/account/contests"
    | "/account/profile"
    | "/organizer/plan"
    | "/organizer/onboarding"
    | "/for-organizers"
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

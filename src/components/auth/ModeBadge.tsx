import { Link } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";
import { useSwitchMode } from "@/lib/mode";
import { useLang, useT } from "@/i18n";

/**
 * Small "current mode" badge with a switch link, shown at the top of cabinets
 * on a computer. Phones switch with the two cards in «Профиль» (ProfileHub).
 */
export function ModeBadge({ mode }: { mode: "tourist" | "organizer" }) {
  const dict = useT();
  const { profile } = useAuth();
  const { switchTo, pending } = useSwitchMode();
  const canSwitch = !!profile?.organizer_id;

  return (
    <div className="mb-6 hidden flex-wrap items-center gap-3 md:flex">
      <span className="inline-flex h-7 items-center rounded-full bg-secondary px-3 text-[13px] font-semibold text-primary">
        {mode === "organizer" ? dict.nav.badgeOrganizer : dict.nav.badgeTourist}
      </span>
      {canSwitch ? (
        <button
          type="button"
          disabled={pending}
          onClick={() => void switchTo(mode === "organizer" ? "tourist" : "organizer")}
          className="text-[14px] font-semibold text-primary transition-colors duration-150 hover:underline disabled:opacity-60"
        >
          {dict.nav.switchMode}
        </button>
      ) : (
        <Link
          to="/organizer/onboarding"
          className="text-[14px] font-semibold text-primary hover:underline"
        >
          {dict.nav.becomeOrganizer}
        </Link>
      )}
    </div>
  );
}

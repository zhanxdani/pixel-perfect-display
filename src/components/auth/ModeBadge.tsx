import { Link } from "@tanstack/react-router";
import ru from "@/i18n/ru";
import { useAuth } from "@/lib/auth";
import { useSwitchMode } from "@/lib/mode";

/** Small "current mode" badge with a switch link, shown at the top of cabinets. */
export function ModeBadge({ mode }: { mode: "tourist" | "organizer" }) {
  const { profile } = useAuth();
  const { switchTo, pending } = useSwitchMode();
  const canSwitch = !!profile?.organizer_id;

  return (
    <div className="mb-6 flex flex-wrap items-center gap-3">
      <span className="inline-flex h-7 items-center rounded-full bg-secondary px-3 text-[13px] font-semibold text-primary">
        {mode === "organizer" ? ru.nav.badgeOrganizer : ru.nav.badgeTourist}
      </span>
      {canSwitch ? (
        <button
          type="button"
          disabled={pending}
          onClick={() => void switchTo(mode === "organizer" ? "tourist" : "organizer")}
          className="text-[14px] font-semibold text-primary transition-colors duration-150 hover:underline disabled:opacity-60"
        >
          {ru.nav.switchMode}
        </button>
      ) : (
        <Link
          to="/organizer/onboarding"
          className="text-[14px] font-semibold text-primary hover:underline"
        >
          {ru.nav.becomeOrganizer}
        </Link>
      )}
    </div>
  );
}

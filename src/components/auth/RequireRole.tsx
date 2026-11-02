import { useNavigate, useRouterState } from "@tanstack/react-router";
import { Ban, Loader2 } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { cabinetPath, useAuth } from "@/lib/auth";
import { isStaff } from "@/lib/staff";
import { routeTo, useLang, useT } from "@/i18n";

/**
 * Client-side route guard. The session lives in browser storage, so the check
 * runs after hydration: guests go to the sign-in page in the page's language
 * (and come back afterwards), users with another role go to their own
 * cabinet, blocked users see a notice. "moderator" passes admins and
 * moderators (docs/moderators.md).
 */
type Need = "user" | "organizer" | "admin" | "moderator";

export function RequireRole({ need, children }: { need: Need; children: ReactNode }) {
  const lang = useLang();
  const dict = useT();
  const { loading, user, profile, signOut } = useAuth();
  const navigate = useNavigate();
  // Capture the protected URL once: while the redirect is pending the router
  // state already points at the next location.
  const initialHref = useRouterState({ select: (s) => s.location.href });
  const [href] = useState(initialHref);
  const redirected = useRef(false);

  const allowed =
    !loading &&
    !!user &&
    !!profile &&
    (need === "user" ||
      (need === "admin" && profile.is_admin) ||
      (need === "moderator" && isStaff(profile)) ||
      (need === "organizer" && !!profile.organizer_id));

  useEffect(() => {
    if (loading || allowed || redirected.current) return;
    redirected.current = true;
    if (!user) {
      void navigate({
        to: routeTo(lang, "/login"),
        search: { redirect: href },
        replace: true,
      });
    } else {
      if (need === "organizer" && profile) {
        toast(dict.nav.needOrganizerProfile);
        void navigate({ to: "/organizer/onboarding", replace: true });
      } else {
        void navigate({
          to: profile ? cabinetPath(profile, lang) : routeTo(lang, "/"),
          replace: true,
        });
      }
    }
  }, [loading, allowed, user, profile, href, navigate, need, lang, dict]);

  if (!allowed) {
    return (
      <div className="container-page section-y">
        <div className="flex items-center gap-3 text-[15px] text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          {dict.auth.guard.checking}
        </div>
      </div>
    );
  }

  if (profile?.status === "blocked") {
    const b = dict.auth.blocked;
    return (
      <div className="container-page section-y">
        <div className="max-w-lg rounded-[16px] border border-border bg-card p-8 shadow-[var(--shadow-card)]">
          <span className="flex h-12 w-12 items-center justify-center rounded-[12px] bg-destructive/10 text-destructive">
            <Ban className="h-6 w-6" />
          </span>
          <h1 className="h2-display mt-5 text-foreground">{b.title}</h1>
          <p className="mt-3 text-[15px] text-muted-foreground">{b.text}</p>
          <button
            type="button"
            // Leave the guarded page first, so the guard does not send the
            // signed-out user to /login.
            onClick={() => void navigate({ to: routeTo(lang, "/") }).then(signOut)}
            className="mt-6 inline-flex h-11 items-center rounded-[12px] border border-border bg-card px-5 text-[15px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary"
          >
            {b.logout}
          </button>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}

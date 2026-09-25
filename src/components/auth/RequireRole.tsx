import { useNavigate, useRouterState } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import ru from "@/i18n/ru";
import { cabinetPath, useAuth, type UserRole } from "@/lib/auth";

/**
 * Client-side route guard. The session lives in browser storage, so the check
 * runs after hydration: guests go to /login (and come back afterwards), users
 * with another role go to their own cabinet.
 */
export function RequireRole({ role, children }: { role: UserRole; children: ReactNode }) {
  const { loading, user, profile } = useAuth();
  const navigate = useNavigate();
  // Capture the protected URL once: while the redirect is pending the router
  // state already points at the next location.
  const initialHref = useRouterState({ select: (s) => s.location.href });
  const [href] = useState(initialHref);
  const redirected = useRef(false);

  const allowed = !loading && !!user && profile?.role === role;

  useEffect(() => {
    if (loading || allowed || redirected.current) return;
    redirected.current = true;
    if (!user) {
      void navigate({ to: "/login", search: { redirect: href }, replace: true });
    } else {
      void navigate({ to: profile ? cabinetPath[profile.role] : "/", replace: true });
    }
  }, [loading, allowed, user, profile, href, navigate]);

  if (!allowed) {
    return (
      <div className="container-page section-y">
        <div className="flex items-center gap-3 text-[15px] text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          {ru.auth.guard.checking}
        </div>
      </div>
    );
  }

  return <>{children}</>;
}

import { createFileRoute, Link, Outlet, useNavigate } from "@tanstack/react-router";
import { BadgePercent, Home, Map, MessageSquareText, UserRound } from "lucide-react";
import { useEffect } from "react";
import { ErrorBlock, LoadingBlock } from "@/components/LoadingBlock";
import ru from "@/i18n/ru";
import { useMyOrganizer } from "@/lib/organizer";

export const Route = createFileRoute("/organizer/_cabinet")({
  component: OrganizerCabinetLayout,
});

const t = ru.cabinet.organizer.nav;

const items = [
  { to: "/organizer", label: t.home, icon: Home, exact: true },
  { to: "/organizer/tours", label: t.tours, icon: Map, exact: false },
  { to: "/organizer/reviews", label: t.reviews, icon: MessageSquareText, exact: false },
  { to: "/organizer/profile", label: t.profile, icon: UserRound, exact: false },
  { to: "/organizer/plan", label: t.plan, icon: BadgePercent, exact: false },
] as const;

function OrganizerCabinetLayout() {
  const navigate = useNavigate();
  const organizer = useMyOrganizer();
  const needsOnboarding = organizer.isSuccess && !organizer.data;

  useEffect(() => {
    if (needsOnboarding) void navigate({ to: "/organizer/onboarding", replace: true });
  }, [needsOnboarding, navigate]);

  // Reserve room for the fixed bottom navigation (mobile) below the footer.
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add("has-bottom-nav");
    return () => root.classList.remove("has-bottom-nav");
  }, []);

  if (organizer.isError) {
    return (
      <div className="container-page section-y">
        <ErrorBlock onRetry={() => void organizer.refetch()} />
      </div>
    );
  }
  if (!organizer.data) {
    return (
      <div className="container-page section-y">
        <LoadingBlock />
      </div>
    );
  }

  return (
    <div className="container-page py-8 md:py-12">
      <div className="grid gap-6 md:grid-cols-[232px_minmax(0,1fr)] md:gap-10">
        <aside className="hidden md:block">
          <nav aria-label={t.label} className="sticky top-28">
            <p className="mb-3 truncate px-3 text-[14px] font-semibold text-muted-foreground">
              {organizer.data.display_name}
            </p>
            <ul className="flex flex-col gap-1">
              {items.map(({ to, label, icon: Icon, exact }) => (
                <li key={to}>
                  <Link
                    to={to}
                    activeOptions={{ exact }}
                    className="flex h-11 items-center gap-3 rounded-[12px] px-3 text-[15px] font-medium text-muted-foreground transition-colors duration-150 hover:bg-secondary hover:text-foreground data-[status=active]:bg-secondary data-[status=active]:font-semibold data-[status=active]:text-primary"
                  >
                    <Icon className="h-5 w-5 shrink-0" />
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </aside>

        <div className="min-w-0">
          <Outlet />
        </div>
      </div>

      <nav
        aria-label={t.label}
        className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur supports-[backdrop-filter]:bg-card/85 md:hidden"
      >
        <ul className="grid h-16 grid-cols-5">
          {items.map(({ to, label, icon: Icon, exact }) => (
            <li key={to}>
              <Link
                to={to}
                activeOptions={{ exact }}
                className="flex h-full flex-col items-center justify-center gap-1 text-[11px] font-medium text-muted-foreground transition-colors duration-150 data-[status=active]:font-semibold data-[status=active]:text-primary"
              >
                <Icon className="h-5 w-5" />
                <span className="max-w-full truncate px-1">{label}</span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}

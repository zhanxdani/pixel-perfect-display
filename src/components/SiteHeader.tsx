import { Link, useRouterState } from "@tanstack/react-router";
import { Menu, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Logo } from "@/components/Logo";
import ru from "@/i18n/ru";
import { cn } from "@/lib/utils";

const links = [
  { to: "/tours", label: ru.nav.tours },
  { to: "/tours", label: ru.nav.destinations, hash: "destinations" },
  { to: "/for-organizers", label: ru.nav.forOrganizers },
] as const;

export function SiteHeader() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const isHome = pathname === "/";
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);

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
        "fixed inset-x-0 top-0 z-50 transition-all duration-200",
        transparent
          ? "bg-transparent"
          : "border-b border-border bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/80",
      )}
    >
      <div className="container-page grid h-16 grid-cols-[minmax(0,1fr)_auto] items-center gap-4 md:h-20">
        <div className="flex min-w-0 items-center gap-10">
          <Logo inverted={transparent} />
          <nav className="hidden items-center gap-8 md:flex">
            {links.map((link) => (
              <Link
                key={link.label}
                to={link.to}
                className={cn(
                  "text-[15px] font-medium transition-colors duration-150",
                  transparent
                    ? "text-primary-foreground/90 hover:text-primary-foreground"
                    : "text-muted-foreground hover:text-primary",
                )}
              >
                {link.label}
              </Link>
            ))}
          </nav>
        </div>

        <div className="flex items-center gap-2">
          <Link
            to="/login"
            className={cn(
              "hidden rounded-[12px] px-4 py-2.5 text-[15px] font-semibold transition-colors duration-150 md:inline-flex",
              transparent
                ? "bg-card text-primary hover:bg-card/90"
                : "bg-primary text-primary-foreground hover:bg-primary/90",
            )}
          >
            {ru.nav.login}
          </Link>
          <button
            type="button"
            aria-label={open ? ru.nav.closeMenu : ru.nav.openMenu}
            onClick={() => setOpen((v) => !v)}
            className={cn(
              "inline-flex h-11 w-11 items-center justify-center rounded-[12px] border transition-colors duration-150 md:hidden",
              transparent
                ? "border-primary-foreground/30 text-primary-foreground"
                : "border-border text-foreground hover:bg-secondary",
            )}
          >
            {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {open ? (
        <div className="border-t border-border bg-card md:hidden">
          <nav className="container-page flex flex-col py-4">
            {links.map((link) => (
              <Link
                key={link.label}
                to={link.to}
                className="py-3 text-[17px] font-medium text-foreground transition-colors duration-150 hover:text-primary"
              >
                {link.label}
              </Link>
            ))}
            <Link
              to="/login"
              className="mt-3 inline-flex items-center justify-center rounded-[12px] bg-primary px-4 py-3 text-[15px] font-semibold text-primary-foreground"
            >
              {ru.nav.login}
            </Link>
          </nav>
        </div>
      ) : null}
    </header>
  );
}

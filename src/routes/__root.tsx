import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  useRouterState,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { AppTabBar } from "@/components/app-shell/AppTabBar";
import { MountainsImage } from "@/components/MountainsImage";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { isHomePath, langFromPath, useLang, useT } from "@/i18n";
import ru from "@/i18n/ru";
import { AuthProvider } from "@/lib/auth";
import { OAuthReturn } from "@/components/auth/OAuthReturn";
import { Toaster } from "@/components/ui/sonner";
import { startPageView } from "@/lib/analytics";
import { startPwa } from "@/lib/pwa";
import { UpdateToast } from "@/components/app-shell/UpdateToast";
import { OrnamentLayer } from "@/components/ornament/OrnamentLayer";

function NotFoundComponent() {
  const lang = useLang();
  const t = useT().notFound;
  return (
    <div className="container-page py-10 md:py-16">
      <div className="relative isolate overflow-hidden rounded-[24px]">
        <MountainsImage
          alt={t.imageAlt}
          priority
          className="absolute inset-0 h-full w-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-foreground/80 via-foreground/45 to-foreground/15" />
        <div className="relative flex min-h-[460px] flex-col justify-end p-6 md:min-h-[560px] md:p-12">
          <span className="text-[15px] font-semibold text-card/80">404</span>
          <h1 className="h1-display mt-3 max-w-2xl text-card">{t.title}</h1>
          <p className="mt-4 max-w-lg text-[17px] text-card/85">{t.text}</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link
              to={lang === "en" ? "/en" : "/"}
              className="inline-flex h-12 items-center justify-center rounded-[12px] bg-card px-5 text-[15px] font-semibold text-primary transition-colors duration-150 hover:bg-card/90"
            >
              {t.home}
            </Link>
            <Link
              to={lang === "en" ? "/en/tours" : "/tours"}
              className="inline-flex h-12 items-center justify-center rounded-[12px] border border-card/60 px-5 text-[15px] font-semibold text-card transition-colors duration-150 hover:bg-card/10"
            >
              {t.tours}
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: { error: unknown; reset: () => void }) {
  console.error(error);
  const router = useRouter();
  const lang = useLang();
  const t = useT();
  const text =
    lang === "en"
      ? {
          title: "The page didn't load",
          body: "Something went wrong. Try reloading the page or go back to the home page.",
          reload: "Reload",
        }
      : {
          title: "Страница не загрузилась",
          body: "Что-то пошло не так. Попробуйте обновить страницу или вернитесь на главную.",
          reload: "Обновить",
        };
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="container-page flex min-h-[70vh] flex-col justify-center py-24">
      <h1 className="h2-display text-foreground">{text.title}</h1>
      <p className="mt-4 max-w-lg text-[17px] text-muted-foreground">{text.body}</p>
      <div className="mt-10 flex flex-wrap gap-3">
        <button
          onClick={() => {
            router.invalidate();
            reset();
          }}
          className="inline-flex h-12 items-center justify-center rounded-[12px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
        >
          {text.reload}
        </button>
        <a
          href={lang === "en" ? "/en" : "/"}
          className="inline-flex h-12 items-center justify-center rounded-[12px] border border-border bg-card px-5 text-[15px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary"
        >
          {t.common.backHome}
        </a>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { title: "Tourricon — туры по Кыргызстану" },
      { name: "description", content: ru.brand.tagline },
      // Installed app (docs/app-shell.md): the manifest, iOS home-screen mode, browser colours.
      { name: "theme-color", content: "#FAFAF7", media: "(prefers-color-scheme: light)" },
      { name: "theme-color", content: "#16191C", media: "(prefers-color-scheme: dark)" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-status-bar-style", content: "default" },
      { name: "apple-mobile-web-app-title", content: "Tourricon" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "apple-touch-icon", href: "/icons/apple-touch-icon.png", sizes: "180x180" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700;800&display=swap",
      },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  return (
    <html lang={langFromPath(pathname)}>
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const isHome = isHomePath(pathname);
  const t = useT();
  // Analytics: each navigation is a new page view (src/lib/analytics.ts).
  useEffect(() => startPageView(pathname), [pathname]);
  // Service worker, update checks, installed-mode analytics (src/lib/pwa.ts).
  useEffect(() => startPwa(), []);

  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        {/* Behind everything; the page background is the body's (docs/living-home.md, «Орнамент»). */}
        <OrnamentLayer />
        <div className="flex min-h-screen flex-col overflow-x-clip">
          <a
            href="#main"
            className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-[12px] focus:bg-card focus:px-4 focus:py-3 focus:text-[15px] focus:font-semibold focus:text-primary focus:shadow-[var(--shadow-card-hover)]"
          >
            {t.common.skipToContent}
          </a>
          <SiteHeader />
          <main
            id="main"
            tabIndex={-1}
            className={
              isHome
                ? "flex-1 outline-none"
                : "flex-1 pt-[calc(4rem+var(--banner-h,0px))] outline-none md:pt-[calc(5rem+var(--banner-h,0px))]"
            }
          >
            {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
            <Outlet />
          </main>
          <SiteFooter />
        </div>
        <AppTabBar />
        <UpdateToast />
        <Toaster position="top-center" />
        <OAuthReturn />
      </AuthProvider>
    </QueryClientProvider>
  );
}

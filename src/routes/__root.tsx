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
import { reportLovableError } from "../lib/lovable-error-reporting";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import ru from "@/i18n/ru";
import { AuthProvider } from "@/lib/auth";

function NotFoundComponent() {
  return (
    <div className="container-page flex min-h-[70vh] flex-col justify-center py-24">
      <span className="text-[15px] font-semibold text-primary">404</span>
      <h1 className="h1-display mt-4 text-foreground">{ru.pages.notFound.title}</h1>
      <p className="mt-5 max-w-lg text-[17px] text-muted-foreground">
        {ru.pages.notFound.description}
      </p>
      <div className="mt-10">
        <Link
          to="/"
          className="inline-flex items-center justify-center rounded-[12px] bg-primary px-5 py-3 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
        >
          {ru.common.backHome}
        </Link>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: { error: Error; reset: () => void }) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="container-page flex min-h-[70vh] flex-col justify-center py-24">
      <h1 className="h2-display text-foreground">Страница не загрузилась</h1>
      <p className="mt-4 max-w-lg text-[17px] text-muted-foreground">
        Что-то пошло не так. Попробуйте обновить страницу или вернитесь на главную.
      </p>
      <div className="mt-10 flex flex-wrap gap-3">
        <button
          onClick={() => {
            router.invalidate();
            reset();
          }}
          className="inline-flex items-center justify-center rounded-[12px] bg-primary px-5 py-3 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
        >
          Обновить
        </button>
        <a
          href="/"
          className="inline-flex items-center justify-center rounded-[12px] border border-border bg-card px-5 py-3 text-[15px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary"
        >
          {ru.common.backHome}
        </a>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Tourricon — туры по Кыргызстану" },
      { name: "description", content: ru.brand.tagline },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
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
  return (
    <html lang="ru">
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
  const isHome = pathname === "/";

  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <div className="flex min-h-screen flex-col bg-background">
          <SiteHeader />
          <main
            className={
              isHome
                ? "flex-1"
                : "flex-1 pt-[calc(4rem+var(--banner-h,0px))] md:pt-[calc(5rem+var(--banner-h,0px))]"
            }
          >
            {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
            <Outlet />
          </main>
          <SiteFooter />
        </div>
      </AuthProvider>
    </QueryClientProvider>
  );
}

import { isStaleBuildError, reloadForNewBuild } from "@/lib/staleBuild";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  createRootRouteWithContext,
  redirect,
  useRouter,
  useRouterState,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import manropeCyrillic from "@/assets/fonts/manrope-cyrillic.woff2?url";
import manropeLatin from "@/assets/fonts/manrope-latin.woff2?url";
import { AppTabBar } from "@/components/app-shell/AppTabBar";
import { GuestAuthBar } from "@/components/app-shell/GuestAuthBar";
import { KochkorHelper } from "@/components/kochkor/KochkorHelper";
import { FlagsProbe } from "@/components/FlagsProbe";
import { NotFoundPage } from "@/components/NotFoundPage";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import {
  dictionary,
  hasTranslatedPage,
  isHomePath,
  langFromPath,
  rememberedLangPath,
  rememberLang,
  routeTo,
  stripLang,
  useLang,
  useT,
  type SiteLang,
} from "@/i18n";
import { AuthProvider } from "@/lib/auth";
import { OAuthReturn } from "@/components/auth/OAuthReturn";
import { TelegramMiniApp } from "@/components/telegram/TelegramMiniApp";
import { Toaster } from "@/components/ui/sonner";
import { startPageView } from "@/lib/analytics";
import { startPwa } from "@/lib/pwa";
import { startPostHog } from "@/lib/posthog";
import { UpdateToast } from "@/components/app-shell/UpdateToast";
import { OrnamentLayer } from "@/components/ornament/OrnamentLayer";
import { COUNTRY_ATTR, countryCurrencyNow } from "@/lib/currency";
import { BUCKET_ATTR } from "@/lib/bucket";
import { rememberedLang } from "@/lib/langMemory";
import { loadRootSiteFlags, visitorBucket } from "@/lib/siteFlags";
import { currentPathname, notFoundHead } from "@/lib/seo";
import { startDemoOverlay } from "@/demo";

function ErrorComponent({ error, reset }: { error: unknown; reset: () => void }) {
  console.error(error);
  const router = useRouter();
  const lang = useLang();
  const t = useT();
  const text = t.common.pageError;
  // The page's code is gone after a deploy: the new version loads on a reload.
  const stale = isStaleBuildError(error);
  useEffect(() => {
    // Offline it is not a new build: the reload would only show the browser's «no network».
    if (stale && window.navigator.onLine !== false) reloadForNewBuild();
  }, [stale]);

  return (
    <div className="container-page flex min-h-[70vh] flex-col justify-center py-24">
      <h1 className="h2-display text-foreground">{text.title}</h1>
      <p className="mt-4 max-w-lg text-[17px] text-muted-foreground">{text.text}</p>
      <div className="mt-10 flex flex-wrap gap-3">
        <button
          onClick={() => {
            if (stale) {
              window.location.reload();
              return;
            }
            router.invalidate();
            reset();
          }}
          className="inline-flex h-12 items-center justify-center rounded-[12px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
        >
          {text.reload}
        </button>
        <a
          href={routeTo(lang, "/")}
          className="inline-flex h-12 items-center justify-center rounded-[12px] border border-border bg-card px-5 text-[15px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary"
        >
          {t.common.backHome}
        </a>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  // An address without a language for a person who reads Kyrgyz or English:
  // the same page in that language (docs/i18n.md, «Запомненный язык»). On
  // the server for a page load, in the browser for a link inside the site.
  beforeLoad: ({ location }) => {
    const to = rememberedLangPath(location.pathname, rememberedLang());
    if (!to) return;
    throw redirect({
      href: `${to}${location.searchStr}${location.hash ? `#${location.hash}` : ""}`,
      replace: true,
    });
  },
  // The site's flags for the page drawn on the server (docs/flags.md): the
  // browser gets the same ones with the page, so a flag rolled out to a share
  // of visitors shows the same on both sides. Read once, with the first page;
  // after that the browser's own query keeps them fresh (src/lib/siteFlags.ts).
  // Never more than 1.5 s: a slow database draws the page without them.
  loader: async ({ context }) => ({ siteFlags: await loadRootSiteFlags(context.queryClient) }),
  shouldReload: false,
  // Defaults in the page's language; every page sets its own. Only the root
  // matched: an unknown address — the 404 texts and noindex (docs/seo.md).
  head: ({ matches }) => {
    const pathname = currentPathname();
    const lang = langFromPath(pathname);
    const brand = dictionary(lang).brand;
    // The page's main alphabet (styles.css); the others load when the text needs them.
    const fonts = [lang === "en" ? manropeLatin : manropeCyrillic];
    return {
      meta: [
        { charSet: "utf-8" },
        { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
        ...(matches.length > 1
          ? [{ title: brand.tagline }, { name: "description", content: brand.tagline }]
          : notFoundHead(pathname).meta),
        // Installed app (docs/app-shell.md): the manifest, iOS home-screen mode.
        // The two theme colours are in RootShell: head() keeps one meta per name.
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
        ...PRECONNECT,
        ...fonts.map((href) => ({
          rel: "preload",
          href,
          as: "font",
          type: "font/woff2",
          crossOrigin: "anonymous" as const,
        })),
      ],
    };
  },
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: () => <NotFoundPage />,
  errorComponent: ErrorComponent,
});

/**
 * The hosts the first screen's photos and data come from (docs/seo.md,
 * «Ответ сервера»): the browser opens the connections while it reads the
 * page, not when it meets the first <img>. Supabase twice: photos (no CORS)
 * and the API (CORS) use separate connections.
 */
const SUPABASE_ORIGIN = (() => {
  try {
    return new URL(String(import.meta.env["VITE_SUPABASE_URL"] ?? "")).origin;
  } catch {
    return null;
  }
})();
const PRECONNECT = [
  ...(SUPABASE_ORIGIN
    ? [
        { rel: "preconnect", href: SUPABASE_ORIGIN },
        { rel: "preconnect", href: SUPABASE_ORIGIN, crossOrigin: "anonymous" as const },
      ]
    : []),
  { rel: "preconnect", href: "https://images.unsplash.com" },
];

const OG_LOCALES: Record<SiteLang, string> = { ru: "ru_RU", en: "en_US", ky: "ky_KG" };

/** Search Console and Yandex Webmaster verification codes (docs/seo.md); nothing when unset. */
const VERIFICATION = [
  ["google-site-verification", import.meta.env["VITE_GOOGLE_SITE_VERIFICATION"]],
  ["yandex-verification", import.meta.env["VITE_YANDEX_VERIFICATION"]],
].filter((v): v is [string, string] => typeof v[1] === "string" && v[1].trim() !== "");

function RootShell({ children }: { children: ReactNode }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const lang = langFromPath(pathname);
  // og:locale:alternate follows the page's hreflang: the languages it exists in.
  const alternates = useRouterState({
    select: (s) =>
      [
        ...new Set(
          s.matches.flatMap((m) =>
            (m.links ?? []).flatMap((l) =>
              l?.rel === "alternate" && l.hrefLang && l.hrefLang in OG_LOCALES ? [l.hrefLang] : [],
            ),
          ),
        ),
      ]
        .filter((l) => l !== lang)
        .join(","),
  });
  return (
    // The visitor's country as a currency, for the browser's first render
    // (src/lib/currency.ts): the server read it from the request. The
    // visitor's bucket for flags (src/lib/bucket.ts): the same, so the browser
    // decides a flag like the server did.
    <html
      lang={lang}
      {...{
        [COUNTRY_ATTR]: countryCurrencyNow() ?? undefined,
        [BUCKET_ATTR]: visitorBucket() ?? undefined,
      }}
      suppressHydrationWarning
    >
      <head>
        <HeadContent />
        {/* The site has one light look (docs/app-shell.md), so the browser's bar is
            light on every phone: a dark bar over the white header read as a mismatch. */}
        <meta name="theme-color" content="#FAFAF7" />
        <meta name="color-scheme" content="only light" />
        {VERIFICATION.map(([name, content]) => (
          <meta key={name} name={name} content={content.trim()} />
        ))}
        {alternates
          ? alternates
              .split(",")
              .map((l) => (
                <meta key={l} property="og:locale:alternate" content={OG_LOCALES[l as SiteLang]} />
              ))
          : null}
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
  // The language this page is read in, for the next address without one
  // (docs/i18n.md, «Запомненный язык»). Not on the Russian-only pages.
  useEffect(() => {
    if (hasTranslatedPage(stripLang(pathname))) rememberLang(langFromPath(pathname));
  }, [pathname]);
  // Service worker, update checks, installed-mode analytics (src/lib/pwa.ts).
  useEffect(() => startPwa(), []);
  // PostHog, when VITE_POSTHOG_KEY is set (src/lib/posthog.ts).
  useEffect(() => startPostHog(), []);
  // Demo overlay «AI Agents Building» (src/demo): dev only, ?demo=1 or Shift+D.
  useEffect(() => startDemoOverlay(), []);

  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        {/* Behind everything; the page background is the body's (docs/living-home.md, «Орнамент»). */}
        <OrnamentLayer />
        <FlagsProbe />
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
        <GuestAuthBar />
        {/* The ram helper in the corner (docs/kochkor-helper.md). */}
        <KochkorHelper />
        <UpdateToast />
        <Toaster position="top-center" />
        <OAuthReturn />
        {/* Inside Telegram only (docs/telegram-mini-app.md). */}
        <TelegramMiniApp />
      </AuthProvider>
    </QueryClientProvider>
  );
}

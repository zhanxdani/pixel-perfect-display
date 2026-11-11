import { useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { isTabRoot } from "@/components/app-shell/tabs";
import { useGoBack } from "@/components/app-shell/useGoBack";
import { TelegramLogo } from "@/components/auth/TelegramButton";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { isSiteLang, routeTo, stripLang, useLang, useT, type SiteLang } from "@/i18n";
import { track } from "@/lib/analytics";
import { useAuth } from "@/lib/auth";
import { oncePerSession } from "@/lib/pwa";
import { telegramKeys } from "@/lib/telegram";
import {
  miniAppAuth,
  miniAppBackButton,
  miniAppContinue,
  miniAppHaptic,
  miniAppInfo,
  miniAppOpenLink,
  takeStartPath,
  useMiniApp,
} from "@/lib/tma";

/*
 * The site inside Telegram (docs/telegram-mini-app.md): what the app needs
 * around every page. Renders nothing in a browser.
 *   - Telegram's own «Назад» follows the page, like the header's arrow;
 *   - links that leave the site open outside the app, t.me links in Telegram;
 *   - t.me/<bot>?startapp=tour_<slug> opens that page;
 *   - the app starts in the language the person used here last (the first
 *     time: the language of their Telegram);
 *   - a Telegram without an account gets one tap: «Продолжить как …».
 * The sign-in itself is in src/lib/tma.ts and AuthProvider.
 */
export function TelegramMiniApp() {
  return useMiniApp().active ? <MiniApp /> : null;
}

const LANG_KEY = "tourricon:tma-lang";
const WELCOME_KEY = "tourricon:tma-welcome-dismissed";
const WELCOME_HIDE_MS = 3 * 24 * 60 * 60 * 1000;

function local(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Pages that are a sign-in themselves: no sheet over them. */
const AUTH_PAGE = /^\/(login|register|forgot-password|reset-password|auth)(\/|$)/;

function MiniApp() {
  const tma = useMiniApp();
  const { loading, user } = useAuth();
  const lang = useLang();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const path = stripLang(pathname);
  const goBack = useGoBack();

  // Telegram's «Назад»: below the tab pages for the signed-in, off the home page for guests.
  const canGoBack = user ? !isTabRoot(path) : path !== "/";
  useEffect(() => {
    if (!tma.ready || !canGoBack) return;
    return miniAppBackButton(goBack);
  }, [tma.ready, canGoBack, goBack]);

  // Out of the app: other sites and links made for a new tab.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const target = e.target instanceof Element ? e.target.closest("a[href]") : null;
      if (!(target instanceof HTMLAnchorElement) || target.hasAttribute("download")) return;
      const outside = target.origin !== window.location.origin;
      if (!outside && target.target !== "_blank") return;
      if (miniAppOpenLink(target.href)) e.preventDefault();
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  // Where the launch leads: the page of a start parameter, or the home page
  // in the person's language. Once, when the app opens.
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    if (oncePerSession("tourricon:tma-opened")) track("tma_opened", miniAppInfo() ?? {});
    const start = takeStartPath();
    if (start) {
      void navigate({ href: start, replace: true });
      return;
    }
    if (window.location.pathname !== "/") return;
    const stored = local()?.getItem(LANG_KEY);
    const telegram = tma.person?.languageCode?.slice(0, 2).toLowerCase();
    const wanted: SiteLang = isSiteLang(stored) ? stored : isSiteLang(telegram) ? telegram : "ru";
    if (wanted !== "ru") void navigate({ to: routeTo(wanted, "/"), replace: true });
  }, [navigate, tma.person]);

  // The language the person reads the app in: remembered when they change it.
  const firstLang = useRef(true);
  useEffect(() => {
    if (firstLang.current) {
      firstLang.current = false;
      return;
    }
    local()?.setItem(LANG_KEY, lang);
  }, [lang]);

  // Signed in already when the app opened: this Telegram is the account's
  // (when neither has another pair), and the bot is connected if it may write.
  const userId = user?.id ?? null;
  useEffect(() => {
    if (!userId || !oncePerSession("tourricon:tma-touched")) return;
    void miniAppAuth({ mode: "touch", lang }).then((r) => {
      if (r.status === "linked") {
        void queryClient.invalidateQueries({ queryKey: telegramKeys.status(userId) });
      }
    });
  }, [userId, lang, queryClient]);

  const showWelcome = tma.isNew && !loading && !user && !AUTH_PAGE.test(path);
  return showWelcome ? <Welcome /> : null;
}

/** «Tourricon в Telegram»: one tap makes the account of this Telegram and signs in. */
function Welcome() {
  const dict = useT();
  const lang = useLang();
  const t = dict.auth.telegram.miniApp;
  const person = useMiniApp().person;
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Decided on the client: «Позже» hides the sheet for a few days.
  useEffect(() => {
    const at = Date.parse(local()?.getItem(WELCOME_KEY) ?? "");
    setOpen(!(Number.isFinite(at) && Date.now() - at < WELCOME_HIDE_MS));
  }, []);

  const later = () => {
    local()?.setItem(WELCOME_KEY, new Date().toISOString());
    setOpen(false);
  };

  const go = async () => {
    setError(null);
    setPending(true);
    const result = await miniAppContinue(lang);
    if (result === "ok") {
      miniAppHaptic("success");
      return; // Signed in: the sheet goes with the guest.
    }
    setPending(false);
    setError(dict.auth.telegram.failed);
  };

  const [beforeTerms, rest = ""] = t.termsNote.split("{terms}");
  const [between, after] = rest.split("{privacy}");
  const doc = "font-semibold text-primary hover:underline";

  return (
    <Sheet open={open} onOpenChange={(o) => !o && !pending && later()}>
      <SheetContent
        side="bottom"
        className="mx-auto max-w-[560px] rounded-t-[20px] p-6 pb-[max(1.5rem,var(--safe-bottom))]"
        data-testid="tma-welcome"
      >
        <SheetHeader className="space-y-2 text-left">
          <SheetTitle className="h3-display text-foreground">{t.title}</SheetTitle>
          <SheetDescription className="text-[15px] text-muted-foreground">
            {t.text}
          </SheetDescription>
        </SheetHeader>
        {error ? (
          <p role="alert" className="mt-4 text-[14px] text-destructive">
            {error}
          </p>
        ) : null}
        <div className="mt-5 flex flex-col gap-3">
          <button
            type="button"
            onClick={() => void go()}
            disabled={pending}
            className="inline-flex h-12 w-full items-center justify-center gap-3 rounded-[12px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90 disabled:opacity-60"
          >
            {pending ? <Loader2 className="h-5 w-5 animate-spin" /> : <TelegramLogo />}
            <span className="truncate">
              {person?.firstName ? t.continueAs.replace("{name}", person.firstName) : t.continue}
            </span>
          </button>
          <Link
            to={routeTo(lang, "/login")}
            onClick={later}
            className="inline-flex h-12 w-full items-center justify-center rounded-[12px] border border-border bg-card px-5 text-[15px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary"
          >
            {t.haveAccount}
          </Link>
          <button
            type="button"
            onClick={later}
            disabled={pending}
            className="inline-flex h-11 w-full items-center justify-center rounded-[12px] text-[15px] font-semibold text-muted-foreground transition-colors duration-150 hover:text-foreground"
          >
            {t.later}
          </button>
        </div>
        <p className="mt-4 text-[13px] leading-relaxed text-muted-foreground">
          {beforeTerms}
          <Link to={routeTo(lang, "/terms")} target="_blank" className={doc}>
            {dict.auth.google.terms}
          </Link>
          {between}
          <Link to={routeTo(lang, "/privacy")} target="_blank" className={doc}>
            {dict.auth.google.privacy}
          </Link>
          {after}
        </p>
      </SheetContent>
    </Sheet>
  );
}

import { Link, useRouterState } from "@tanstack/react-router";
import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { routeTo, stripLang, useLang, useT } from "@/i18n";
import { oncePerSession } from "@/lib/pwa";
import { track } from "@/lib/analytics";
import { useAuth } from "@/lib/auth";
import { isMiniApp } from "@/lib/tma";

/*
 * «Войти» / «Регистрация» at the bottom of a phone for guests (docs/app-shell.md,
 * «Баннер входа»): a glass card where the signed-in get the tab bar. One tap
 * to sign in or sign up, and back to this page afterwards (?redirect=). The ×
 * hides it for 7 days; the burger menu keeps a line «Войти или
 * зарегистрироваться» for that time. Not on computers (the header has
 * «Войти»), not inside Telegram (the Mini App signs in with one tap of its
 * own), not on the pages with their own bar at the bottom (the catalog, a
 * tour), the sign-in pages and the cabinets, and not while a field is being
 * typed into (the keyboard is up).
 */

const DISMISSED_KEY = "tourricon:auth-bar-dismissed";
const HIDE_DAYS = 7;
const PHONE = "(width < 768px)";

/** Pages where the bar is not shown (path without the language prefix). */
const NO_AUTH_BAR = [
  /^\/(login|register|forgot-password|reset-password|auth)(\/|$)/,
  /^\/(account|organizer|admin)(\/|$)/,
  // Their own bar at the bottom: the catalog's filters, the tour's «Оставить заявку».
  /^\/tours(\/|$)/,
];

const pageHasAuthBar = (path: string) => !NO_AUTH_BAR.some((re) => re.test(path));

function dismissedRecently(): boolean {
  try {
    const at = Date.parse(window.localStorage.getItem(DISMISSED_KEY) ?? "");
    return Number.isFinite(at) && Date.now() - at < HIDE_DAYS * 24 * 60 * 60 * 1000;
  } catch {
    return false;
  }
}

function remember() {
  try {
    window.localStorage.setItem(DISMISSED_KEY, new Date().toISOString());
  } catch {
    // Storage blocked: the bar simply comes back on the next page load.
  }
}

/** A phone-sized screen, outside Telegram; false on the server and until known. */
function usePhoneOutsideTelegram() {
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    if (isMiniApp()) return;
    const mq = window.matchMedia(PHONE);
    const update = () => setPhone(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return phone;
}

/** A text field has the focus: the on-screen keyboard is up, the bar steps aside. */
function useTyping() {
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    const isField = (el: EventTarget | null) =>
      el instanceof HTMLElement &&
      (el.isContentEditable ||
        el instanceof HTMLTextAreaElement ||
        el instanceof HTMLSelectElement ||
        (el instanceof HTMLInputElement &&
          !["button", "checkbox", "radio", "range", "submit", "reset", "file"].includes(el.type)));
    const onIn = (e: FocusEvent) => setTyping(isField(e.target));
    const onOut = () => setTyping(false);
    document.addEventListener("focusin", onIn);
    document.addEventListener("focusout", onOut);
    return () => {
      document.removeEventListener("focusin", onIn);
      document.removeEventListener("focusout", onOut);
    };
  }, []);
  return typing;
}

export function GuestAuthBar() {
  const { loading, user } = useAuth();
  const lang = useLang();
  const t = useT();
  const location = useRouterState({ select: (s) => s.location });
  const path = stripLang(location.pathname);
  const phone = usePhoneOutsideTelegram();
  const typing = useTyping();
  const [dismissed, setDismissed] = useState(true);
  const barRef = useRef<HTMLElement>(null);

  useEffect(() => setDismissed(dismissedRecently()), []);

  const show = phone && !loading && !user && !dismissed && pageHasAuthBar(path);
  const visible = show && !typing;

  // The page ends above the card, and the other bottom cards sit over it
  // (--tabbar-offset, styles.css): its real height, the texts wrap differently.
  useEffect(() => {
    const el = barRef.current;
    if (!visible || !el) return;
    const root = document.documentElement;
    const measure = () =>
      root.style.setProperty(
        "--authbar-height",
        `${Math.ceil(el.getBoundingClientRect().height)}px`,
      );
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    root.classList.add("has-authbar");
    return () => {
      ro.disconnect();
      root.classList.remove("has-authbar");
      root.style.removeProperty("--authbar-height");
    };
  }, [visible]);

  useEffect(() => {
    if (show && oncePerSession("tourricon:auth-bar-shown")) track("auth_bar_shown", { lang });
  }, [show, lang]);

  if (!visible) return null;

  const a = t.appShell.authBar;
  // Back to this very page after signing in or up.
  const back = { redirect: `${location.pathname}${location.searchStr}` };
  const close = () => {
    remember();
    setDismissed(true);
    track("auth_bar_closed", { lang });
  };

  return (
    <section
      ref={barRef}
      aria-labelledby="auth-bar-title"
      data-testid="auth-bar"
      className="glass app-floating slide-up fixed z-40 rounded-[20px] p-3 md:hidden"
      style={{ bottom: "calc(12px + var(--safe-bottom))" }}
    >
      <div className="flex items-start gap-2">
        <p
          id="auth-bar-title"
          // In capitals by CSS: the text itself stays as written (screen readers read words).
          className="min-w-0 flex-1 pl-1 pt-1.5 text-[14px] font-bold uppercase leading-snug tracking-[0.02em] text-foreground"
        >
          {a.title}
        </p>
        <button
          type="button"
          onClick={close}
          aria-label={a.close}
          title={a.close}
          className="-mr-1 -mt-1 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors duration-150 hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <Link
          to={routeTo(lang, "/login")}
          search={back}
          onClick={() => track("auth_bar_click", { action: "login", lang })}
          className="inline-flex h-11 items-center justify-center rounded-[12px] border border-border bg-card px-3 text-[15px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          {t.nav.login}
        </Link>
        <Link
          to={routeTo(lang, "/register")}
          search={back}
          onClick={() => track("auth_bar_click", { action: "register", lang })}
          className="inline-flex h-11 items-center justify-center rounded-[12px] bg-primary px-3 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          {t.nav.register}
        </Link>
      </div>
    </section>
  );
}

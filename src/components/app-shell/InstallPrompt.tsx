import { Check, Share, SquarePlus, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { routeTo, useLang, useT } from "@/i18n";
import { track } from "@/lib/analytics";
import { useAuth } from "@/lib/auth";
import { isAndroid, isIosSafari, isStandalone, oncePerSession, usePwa } from "@/lib/pwa";
import { useFlag } from "@/lib/siteFlags";
import { isMiniApp } from "@/lib/tma";

/*
 * «Установите Tourricon на телефон» — a glass card just above the tab bar
 * (docs/app-shell.md). Signed-in people on a phone, not in the installed app,
 * right after signing up or from the 3rd visit; «Не сейчас» hides it for 14
 * days. Chrome / Android installs with a button, iPhone Safari gets the steps.
 * With the flag «android_app» on, Android phones are led to the app itself
 * (/app, docs/android-app.md) instead.
 */

const VISITS_KEY = "tourricon:visits";
const DISMISSED_KEY = "tourricon:install-dismissed";
const HIDE_DAYS = 14;
const NEW_ACCOUNT_MS = 24 * 60 * 60 * 1000;

function storageGet(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function storageSet(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Storage blocked: the card simply comes back next time.
  }
}

/** Visits while signed in: one per browser session. */
function countVisit(): number {
  const visits = Number(storageGet(VISITS_KEY)) || 0;
  if (!oncePerSession("tourricon:visit-counted")) return visits;
  storageSet(VISITS_KEY, String(visits + 1));
  return visits + 1;
}

function dismissedRecently(): boolean {
  const at = Date.parse(storageGet(DISMISSED_KEY) ?? "");
  return Number.isFinite(at) && Date.now() - at < HIDE_DAYS * 24 * 60 * 60 * 1000;
}

type Platform = "app" | "android" | "ios";

const primaryButton =
  "inline-flex h-11 items-center justify-center rounded-[12px] bg-primary px-4 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90";

export function InstallPrompt({ hidden }: { hidden: boolean }) {
  const { user } = useAuth();
  const { installEvent, installed } = usePwa();
  const lang = useLang();
  const t = useT().appShell.install;
  const appOn = useFlag("android_app");
  const [eligible, setEligible] = useState(false);
  const [closed, setClosed] = useState(false);

  // Decided once on the client: storage, the screen and the browser are known there.
  useEffect(() => {
    // Inside Telegram the app is already «installed»: it lives in the chat.
    if (!user || isMiniApp()) return;
    const visits = countVisit();
    const newAccount = Date.now() - Date.parse(user.created_at) < NEW_ACCOUNT_MS;
    const phone = window.matchMedia("(width < 1024px) and (pointer: coarse)").matches;
    setEligible(phone && !isStandalone() && !dismissedRecently() && (newAccount || visits >= 3));
  }, [user]);

  const platform: Platform | null =
    appOn && isAndroid() ? "app" : installEvent ? "android" : isIosSafari() ? "ios" : null;
  const show = eligible && !closed && !installed && !!platform;

  useEffect(() => {
    if (show && platform && oncePerSession("tourricon:install-shown")) {
      track("pwa_prompt_shown", { platform });
    }
  }, [show, platform]);

  if (!show || hidden) return null;

  const dismiss = () => {
    storageSet(DISMISSED_KEY, new Date().toISOString());
    setClosed(true);
  };

  const install = async () => {
    if (!installEvent) return;
    await installEvent.prompt();
    const { outcome } = await installEvent.userChoice;
    if (outcome === "accepted") {
      track("pwa_prompt_accepted", { platform: "android" });
      setClosed(true);
    }
  };

  return (
    <section
      aria-labelledby="install-prompt-title"
      className="glass app-floating slide-up fixed z-40 rounded-[20px] p-4"
      style={{ bottom: "var(--tabbar-offset)" }}
    >
      <div className="flex items-start gap-3">
        <img
          src="/icons/icon-192.png"
          alt=""
          width={40}
          height={40}
          className="h-10 w-10 shrink-0 rounded-[10px] border border-border"
        />
        <h2
          id="install-prompt-title"
          className="min-w-0 flex-1 text-[15px] font-semibold leading-snug text-foreground"
        >
          {platform === "app" ? t.appTitle : t.title}
        </h2>
        <button
          type="button"
          onClick={dismiss}
          aria-label={t.close}
          className="-mr-1 -mt-1 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors duration-150 hover:bg-secondary hover:text-foreground"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {platform === "ios" ? (
        <div className="mt-3">
          <p className="text-[13px] font-semibold text-muted-foreground">{t.iosLead}</p>
          <ol className="mt-2 flex flex-col gap-2 text-[14px] text-foreground">
            {[
              { icon: Share, text: t.iosShare },
              { icon: SquarePlus, text: t.iosAddToHome },
              { icon: Check, text: t.iosAdd },
            ].map(({ icon: Icon, text }, i) => (
              <li key={text} className="flex items-center gap-2.5">
                <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-secondary text-[13px] font-bold text-primary">
                  {i + 1}
                </span>
                <Icon className="h-4 w-4 shrink-0 text-primary" aria-hidden />
                <span>{text}</span>
              </li>
            ))}
          </ol>
          <button
            type="button"
            onClick={dismiss}
            className="mt-3 inline-flex h-11 w-full items-center justify-center rounded-[12px] border border-border bg-card px-4 text-[15px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary"
          >
            {t.notNow}
          </button>
        </div>
      ) : (
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={dismiss}
            className="inline-flex h-11 items-center justify-center rounded-[12px] border border-border bg-card px-4 text-[15px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary"
          >
            {t.notNow}
          </button>
          {platform === "app" ? (
            <Link to={routeTo(lang, "/app")} onClick={dismiss} className={primaryButton}>
              {t.appButton}
            </Link>
          ) : (
            <button type="button" onClick={() => void install()} className={primaryButton}>
              {t.button}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

import { Link, useNavigate } from "@tanstack/react-router";
import {
  Bell,
  BellRing,
  Bot,
  Check,
  ChevronRight,
  Crown,
  Eye,
  Globe,
  Lock,
  LogOut,
  Share,
  Smartphone,
  SquarePlus,
  UserRound,
  Video,
} from "lucide-react";
import { useEffect, useState } from "react";
import { accountPath } from "@/components/account/paths";
import { Group, Row, settingsRow } from "@/components/account/SettingsList";
import { LANGUAGE_LABELS, useLanguageLinks } from "@/components/LanguageSwitch";
import { routeTo, SITE_LANGS, useLang, useT } from "@/i18n";
import { useAuth } from "@/lib/auth";
import { usePushStatus, usePushSupport } from "@/lib/push";
import { isIosApp } from "@/lib/iosApp";
import { isAndroid, isIosSafari, isStandalone, usePwa } from "@/lib/pwa";
import { useFlag } from "@/lib/siteFlags";
import { useSocialCounts } from "@/lib/social";
import { isMiniApp } from "@/lib/tma";
import { cn } from "@/lib/utils";

/*
 * «Настройки» (/account/settings, docs/app-shell.md «Настройки»): what the
 * profile used to carry and is needed now and then — the plan (organizers,
 * in gold), the account, contact, the site — and «Выйти» at the end. Every
 * row leads to the page that already does it; nothing is duplicated here.
 */

export function SettingsPage() {
  const dict = useT();
  const t = dict.cabinet.account.settings;
  const lang = useLang();
  const { profile, signOut } = useAuth();
  const navigate = useNavigate();
  const social = useSocialCounts().data;
  const isOrganizer = !!profile?.organizer_id;
  const profilePage = accountPath(lang, "profile");

  // Home first, then out: on a cabinet page the sign-in guard would otherwise
  // send the person to /login before the home page.
  const onSignOut = async () => {
    await navigate({ to: routeTo(lang, "/") });
    await signOut();
  };

  return (
    <div className="flex flex-col gap-5">
      <h1 className="h2-display text-foreground">{t.title}</h1>

      {isOrganizer ? (
        <Link
          to="/organizer/plan"
          data-testid="settings-plan"
          className="flex items-center gap-3 rounded-[16px] border-[1.5px] border-[var(--plan-border)] bg-[var(--plan-bg)] p-4 text-[var(--plan-ink)] transition-colors duration-150 hover:bg-[var(--plan-bg-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--plan-accent)]"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-[var(--plan-accent)] text-[var(--plan-on-accent)]">
            <Crown className="h-5 w-5" aria-hidden />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[16px] font-bold">{t.plan}</span>
            <span className="mt-0.5 block text-[13px]">
              {t.planNow.replace("{name}", dict.cabinet.organizer.plan.name)}
            </span>
          </span>
          <span className="inline-flex h-8 shrink-0 items-center rounded-[10px] bg-[var(--plan-accent)] px-3 text-[13px] font-bold text-[var(--plan-on-accent)]">
            {t.planGo}
          </span>
        </Link>
      ) : null}

      <Group title={t.account}>
        <Row to={profilePage} icon={UserRound}>
          {t.personal}
        </Row>
        <Row to={profilePage} hash="password" icon={Lock}>
          {t.password}
        </Row>
      </Group>

      <Group title={t.connect}>
        <Row to={profilePage} hash="telegram" icon={Bot} value={t.telegramHint}>
          {t.telegram}
        </Row>
        <PushRow />
        {social ? (
          <Row to={accountPath(lang, "notifications")} icon={Bell}>
            {dict.cabinet.account.nav.notifications}
          </Row>
        ) : null}
        {social && profile?.username ? (
          <Row
            to={routeTo(lang, "/u/$username")}
            params={{ username: profile.username }}
            icon={Eye}
          >
            {t.privacy}
          </Row>
        ) : null}
      </Group>

      <Group title={t.site}>
        <LanguageRow />
        <InstallRow />
        <Row to={routeTo(lang, "/tutorials")} icon={Video}>
          {t.tutorials}
        </Row>
      </Group>

      <button
        type="button"
        onClick={() => void onSignOut()}
        className="flex h-12 items-center justify-center gap-2 rounded-[14px] border border-border bg-card text-[15px] font-bold text-destructive transition-colors duration-150 hover:bg-destructive/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-destructive"
      >
        <LogOut className="h-5 w-5" aria-hidden />
        {dict.nav.logout}
      </button>
    </div>
  );
}

/**
 * «Уведомления на этом устройстве» (docs/push.md): on or off in this browser;
 * the switch and the categories are on the profile page. Behind the flag
 * web_push, not inside Telegram.
 */
function PushRow() {
  const dict = useT();
  const lang = useLang();
  const on = useFlag("web_push");
  const support = usePushSupport();
  const shown = on && support !== null && support !== "telegram" && support !== "ios-app";
  const status = usePushStatus(shown).data;
  if (!shown || (status && !status.available)) return null;
  return (
    <Row
      to={accountPath(lang, "profile")}
      hash="push"
      icon={BellRing}
      value={status ? (status.this_device ? dict.push.on : dict.push.off) : undefined}
    >
      {dict.push.title}
    </Row>
  );
}

/** «Язык»: the three languages side by side, each the same page in it. */
function LanguageRow() {
  const lang = useLang();
  const t = useT().cabinet.account.settings;
  const { href, go } = useLanguageLinks();
  return (
    <li className="flex min-h-12 items-center gap-3 px-4 py-2">
      <Globe className="h-5 w-5 shrink-0 text-primary" aria-hidden />
      <span className="flex-1 text-[15px] font-medium text-foreground">{t.language}</span>
      <span
        className="flex gap-1 rounded-[12px] bg-secondary p-1"
        role="group"
        aria-label={t.language}
      >
        {SITE_LANGS.map((target) =>
          target === lang ? (
            <span
              key={target}
              aria-current="true"
              lang={target}
              title={LANGUAGE_LABELS[target].name}
              className="inline-flex h-8 min-w-10 items-center justify-center rounded-[9px] bg-primary px-2 text-[13px] font-bold text-primary-foreground"
            >
              {LANGUAGE_LABELS[target].short}
            </span>
          ) : (
            <a
              key={target}
              href={href(target)}
              hrefLang={target}
              lang={target}
              title={LANGUAGE_LABELS[target].name}
              aria-label={LANGUAGE_LABELS[target].name}
              onClick={(e) => go(e, target)}
              className="inline-flex h-8 min-w-10 items-center justify-center rounded-[9px] px-2 text-[13px] font-bold text-primary transition-colors duration-150 hover:bg-card"
            >
              {LANGUAGE_LABELS[target].short}
            </a>
          ),
        )}
      </span>
    </li>
  );
}

/**
 * «Установить на телефон»: Chrome's own install window; on iPhone Safari the
 * three steps under the row; already installed — said so. Nothing where
 * neither works (other browsers, inside Telegram) and in the iOS app. On
 * Android, once the flag «android_app» is on, the way to the app itself (/app).
 */
function InstallRow() {
  const dict = useT();
  const t = dict.cabinet.account.settings;
  const steps = dict.appShell.install;
  const lang = useLang();
  const appOn = useFlag("android_app");
  const { installEvent, installed } = usePwa();
  const [where, setWhere] = useState<"app" | "installed" | "prompt" | "ios" | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (isMiniApp() || isIosApp()) return setWhere(null);
    if (appOn && isAndroid()) return setWhere("app");
    if (installed || isStandalone()) return setWhere("installed");
    if (installEvent) return setWhere("prompt");
    setWhere(isIosSafari() ? "ios" : null);
  }, [appOn, installEvent, installed]);

  if (!where) return null;
  if (where === "app") {
    return (
      <li>
        <Link to={routeTo(lang, "/app")} className={settingsRow}>
          <Smartphone className="h-5 w-5 shrink-0 text-primary" aria-hidden />
          <span className="flex-1">{t.androidApp}</span>
          <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
        </Link>
      </li>
    );
  }
  if (where === "installed") {
    return (
      <li className="flex min-h-12 items-center gap-3 px-4 py-2.5 text-[15px] font-medium text-foreground">
        <Smartphone className="h-5 w-5 shrink-0 text-primary" aria-hidden />
        <span className="flex-1">{t.install}</span>
        <span className="inline-flex items-center gap-1 text-[14px] font-semibold text-success">
          <Check className="h-4 w-4" aria-hidden />
          {t.installed}
        </span>
      </li>
    );
  }
  return (
    <li>
      <button
        type="button"
        aria-expanded={where === "ios" ? open : undefined}
        onClick={() => {
          if (where === "prompt") void installEvent?.prompt();
          else setOpen((o) => !o);
        }}
        className={settingsRow}
      >
        <Smartphone className="h-5 w-5 shrink-0 text-primary" aria-hidden />
        <span className="flex-1">{t.install}</span>
        <ChevronRight
          className={cn(
            "h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-150",
            open && "rotate-90",
          )}
          aria-hidden
        />
      </button>
      {where === "ios" && open ? (
        <ol className="flex flex-col gap-2 px-4 pb-4 text-[14px] text-foreground">
          {[
            { icon: Share, text: steps.iosShare },
            { icon: SquarePlus, text: steps.iosAddToHome },
            { icon: Check, text: steps.iosAdd },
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
      ) : null}
    </li>
  );
}

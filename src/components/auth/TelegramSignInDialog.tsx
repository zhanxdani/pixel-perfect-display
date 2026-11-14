import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { TELEGRAM_BLUE, TELEGRAM_PLANE_PATH, TelegramLogo } from "@/components/auth/TelegramLogo";
import { RAM_MARK_PATHS, RAM_MARK_VIEWBOX } from "@/components/ramMarkPaths";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useLang, useT } from "@/i18n";
import { supabase } from "@/integrations/supabase/client";
import { startTelegramSignIn, type TelegramIntentMode } from "@/lib/telegram";

/**
 * What happens after «Войти через Telegram» (docs/telegram.md, «Подсказка
 * перед входом»): the sign-in leaves the site for Telegram's page and the
 * messenger, and people who had not seen it before stopped half-way. Three
 * drawn steps, the QR way for a computer without Telegram, the bot with the
 * Mini App as another door, and only then the trip itself.
 */
export function TelegramSignInDialog({
  open,
  onOpenChange,
  mode,
  redirect,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode?: TelegramIntentMode | undefined;
  redirect?: string | undefined;
}) {
  const dict = useT();
  const lang = useLang();
  const t = dict.auth.telegram.signIn;
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The bot's name is public (the function is open to visitors). Without it
  // the paragraph about the bot is simply not shown.
  const bot = useQuery({
    queryKey: ["telegram-bot-username"],
    queryFn: async () => {
      const { data, error: failed } = await supabase.rpc("telegram_bot_username");
      if (failed) throw failed;
      return (data as string | null) ?? null;
    },
    enabled: open,
    staleTime: 60 * 60 * 1000,
    retry: false,
  });

  const go = async () => {
    setError(null);
    setPending(true);
    const result = await startTelegramSignIn({ ...(mode ? { mode } : {}), redirect, lang });
    // Redirected: the browser is on its way to Telegram.
    if (result.status === "redirected") return;
    setPending(false);
    setError(
      result.status === "not_configured"
        ? dict.auth.telegram.notConfigured
        : dict.auth.telegram.failed,
    );
  };

  const steps: { key: string; art: ReactNode; title: string; text: string }[] = [
    { key: "open", art: <TelegramPageArt />, ...t.steps.open },
    { key: "confirm", art: <TelegramAppArt />, ...t.steps.confirm },
    { key: "back", art: <SiteProfileArt />, ...t.steps.back },
  ];
  const [beforeBot, afterBot] = t.botText.split("{bot}");

  return (
    <Dialog open={open} onOpenChange={(next) => (pending ? undefined : onOpenChange(next))}>
      <DialogContent className="max-h-[calc(100dvh-1.5rem)] max-w-[600px] overflow-y-auto rounded-[16px]">
        <DialogHeader>
          <DialogTitle className="flex items-center justify-center gap-2 text-[20px] sm:justify-start">
            <TelegramLogo />
            {t.title}
          </DialogTitle>
          <DialogDescription className="text-[15px]">{t.subtitle}</DialogDescription>
        </DialogHeader>

        <ol className="flex flex-col gap-4 sm:grid sm:grid-cols-3 sm:gap-4">
          {steps.map((step, i) => (
            <li
              key={step.key}
              className="flex items-center gap-4 sm:flex-col sm:items-stretch sm:gap-3"
            >
              <div className="w-[88px] shrink-0 sm:mx-auto sm:w-[128px]">{step.art}</div>
              <div className="min-w-0 sm:text-center">
                <span className="block text-[12px] font-semibold uppercase tracking-wide text-primary">
                  {t.stepLabel.replace("{n}", String(i + 1))}
                </span>
                <span className="mt-0.5 block text-[15px] font-semibold leading-snug text-foreground">
                  {step.title}
                </span>
                <span className="mt-1 block text-[13px] leading-snug text-muted-foreground">
                  {step.text}
                </span>
              </div>
            </li>
          ))}
        </ol>

        <p className="text-[13px] leading-relaxed text-muted-foreground">{t.tip}</p>

        {bot.data ? (
          <div className="flex flex-col gap-3 rounded-[12px] border border-border bg-secondary px-4 py-3 sm:flex-row sm:items-center">
            <p className="flex-1 text-[14px] leading-snug text-foreground">
              <span className="font-semibold">{t.botTitle}.</span> {beforeBot}
              <span className="font-semibold">@{bot.data}</span>
              {afterBot}
            </p>
            <a
              href={`https://t.me/${bot.data}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-10 shrink-0 items-center justify-center rounded-[10px] border border-border bg-card px-4 text-[14px] font-semibold text-foreground transition-colors duration-150 hover:bg-background"
            >
              {t.openBot}
            </a>
          </div>
        ) : null}

        {error ? (
          <p role="alert" className="text-[14px] text-destructive">
            {error}
          </p>
        ) : null}

        {/* On a phone the steps are taller than the screen: the way on stays in sight. */}
        <div className="sticky bottom-0 -mx-6 -mb-6 flex gap-2 border-t border-border bg-background px-6 py-4 sm:static sm:m-0 sm:border-0 sm:p-0">
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            disabled={pending}
            className="hidden h-12 items-center justify-center rounded-[12px] border border-border bg-card px-5 text-[15px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-60 sm:inline-flex"
          >
            {t.cancel}
          </button>
          <button
            type="button"
            onClick={() => void go()}
            disabled={pending}
            className="inline-flex h-12 flex-1 items-center justify-center gap-3 rounded-[12px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {pending ? <Loader2 className="h-5 w-5 animate-spin" /> : null}
            {t.continue}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ---------------- the three drawings ---------------- */

/*
 * Small pictures of the three screens, drawn rather than photographed: they
 * stay sharp at any size, weigh nothing and do not go stale with a word on
 * Telegram's page. Telegram's own screens keep Telegram's colours; the site's
 * screen takes the theme's.
 */

const INK = "#1F2937";
const LINE = "#C5CDD6";
const TAP = "#F59E0B";

/** A phone with the screen clipped to its rounded corners. */
function Phone({ children }: { children: ReactNode }) {
  const clip = `tg-guide-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  return (
    <svg viewBox="0 0 120 180" className="h-auto w-full" aria-hidden="true">
      <defs>
        <clipPath id={clip}>
          <rect x="8" y="8" width="104" height="164" rx="13" />
        </clipPath>
      </defs>
      <rect x="3" y="3" width="114" height="174" rx="18" fill="#111827" />
      <g clipPath={`url(#${clip})`}>{children}</g>
      <rect x="49" y="11" width="22" height="5" rx="2.5" fill="#111827" />
    </svg>
  );
}

/** Where to press: a finger-sized dot with a ring. */
function Tap({ x, y }: { x: number; y: number }) {
  return (
    <g>
      <circle cx={x} cy={y} r="11" fill={TAP} opacity="0.28" />
      <circle cx={x} cy={y} r="5.5" fill={TAP} stroke="#fff" strokeWidth="1.6" />
    </g>
  );
}

/** Step 1: Telegram's page in the browser with its blue button. */
function TelegramPageArt() {
  return (
    <Phone>
      <rect x="8" y="8" width="104" height="164" fill="#fff" />
      <rect x="18" y="24" width="84" height="12" rx="6" fill="#EEF1F4" />
      <circle cx="26" cy="30" r="2.2" fill="#9AA5B1" />
      <rect x="32" y="28" width="46" height="4" rx="2" fill={LINE} />
      <circle cx="60" cy="68" r="17" fill={TELEGRAM_BLUE} />
      <path d={TELEGRAM_PLANE_PATH} fill="#fff" transform="translate(43 51) scale(1.4167)" />
      <rect x="30" y="94" width="60" height="5" rx="2.5" fill={INK} opacity="0.85" />
      <rect x="38" y="104" width="44" height="4" rx="2" fill={LINE} />
      <rect x="16" y="120" width="88" height="22" rx="11" fill={TELEGRAM_BLUE} />
      <text
        x="60"
        y="133.4"
        textAnchor="middle"
        fontSize="6.6"
        fontWeight="700"
        fill="#fff"
        fontFamily="inherit"
      >
        Continue with Telegram
      </text>
      <Tap x={97} y={147} />
    </Phone>
  );
}

/** Step 2: the messenger asks whether to let the site in. */
function TelegramAppArt() {
  return (
    <Phone>
      <rect x="8" y="8" width="104" height="164" fill="#EAF1F7" />
      <rect x="8" y="8" width="104" height="36" fill={TELEGRAM_BLUE} />
      <path d={TELEGRAM_PLANE_PATH} fill="#fff" transform="translate(15 20) scale(0.8)" />
      <rect x="38" y="27" width="42" height="5" rx="2.5" fill="#fff" opacity="0.95" />
      <rect x="18" y="56" width="84" height="96" rx="10" fill="#fff" stroke="#DCE3EA" />
      <circle cx="60" cy="78" r="12" className="fill-primary" />
      <svg x="52" y="70" width="16" height="16" viewBox={RAM_MARK_VIEWBOX} fill="#fff">
        {RAM_MARK_PATHS.map((d) => (
          <path key={d} d={d} />
        ))}
      </svg>
      <text
        x="60"
        y="103"
        textAnchor="middle"
        fontSize="8.4"
        fontWeight="700"
        fill={INK}
        fontFamily="inherit"
      >
        Tourricon
      </text>
      <rect x="36" y="109" width="48" height="4" rx="2" fill={LINE} />
      <rect x="28" y="122" width="64" height="20" rx="10" fill={TELEGRAM_BLUE} />
      <path
        d="M54 132l4.2 4.2 8-9"
        fill="none"
        stroke="#fff"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Tap x={87} y={146} />
    </Phone>
  );
}

/** Step 3: back on the site, the profile is there. */
function SiteProfileArt() {
  return (
    <Phone>
      <rect x="8" y="8" width="104" height="164" className="fill-background" />
      <rect x="8" y="8" width="104" height="30" className="fill-card" />
      <rect x="8" y="37.5" width="104" height="1" className="fill-border" />
      <svg x="16" y="20" width="13" height="13" viewBox={RAM_MARK_VIEWBOX} className="fill-primary">
        {RAM_MARK_PATHS.map((d) => (
          <path key={d} d={d} />
        ))}
      </svg>
      <rect
        x="33"
        y="24"
        width="34"
        height="5"
        rx="2.5"
        className="fill-foreground"
        opacity="0.8"
      />
      <circle cx="99" cy="26.5" r="6" className="fill-primary" opacity="0.25" />
      <rect x="18" y="50" width="84" height="104" rx="10" className="fill-card stroke-border" />
      <circle cx="60" cy="80" r="17" className="fill-secondary stroke-border" />
      <circle cx="60" cy="75" r="6" className="fill-muted-foreground" opacity="0.55" />
      <path
        d="M48.5 91.5c1.8-5.2 6-7.6 11.5-7.6s9.700 2.400 11.500 7.600a17 17 0 0 1-23 0z"
        className="fill-muted-foreground"
        opacity="0.55"
      />
      <circle cx="74" cy="93" r="8" fill="#22C55E" stroke="#fff" strokeWidth="1.6" />
      <path
        d="M70.200 93.200l2.700 2.700 4.900-5.600"
        fill="none"
        stroke="#fff"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect
        x="38"
        y="110"
        width="44"
        height="5"
        rx="2.5"
        className="fill-foreground"
        opacity="0.8"
      />
      <rect
        x="32"
        y="120"
        width="56"
        height="4"
        rx="2"
        className="fill-muted-foreground"
        opacity="0.4"
      />
      <rect x="30" y="134" width="60" height="12" rx="6" className="fill-primary" />
    </Phone>
  );
}

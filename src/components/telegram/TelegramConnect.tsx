import { CheckCircle2, CircleHelp, ExternalLink, Loader2 } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { TelegramLogo } from "@/components/auth/TelegramButton";
import { FormAlert } from "@/components/auth/AuthForm";
import { TelegramGuideDialog } from "@/components/telegram/TelegramGuideDialog";
import { useLang, useT } from "@/i18n";
import { cn } from "@/lib/utils";
import { miniAppOpenLink, miniAppRequestWriteAccess, useMiniApp } from "@/lib/tma";
import {
  startTelegramSignIn,
  telegramConnected,
  telegramStartLink,
  useCreateTelegramLinkToken,
  useMyTelegramStatus,
} from "@/lib/telegram";

/**
 * «Подключите Telegram» (docs/telegram.md): the link of the account (sign in
 * through Telegram once) and the bot's chat (open t.me/<bot>?start=<token>
 * and press Start). Polls the status while the person is away at Telegram
 * and turns green when the bot can write. Used by the profile page, the
 * organizer's onboarding and the «Подключите Telegram» window.
 *
 * Inside the Telegram Mini App (docs/telegram-mini-app.md) it is one button:
 * the account gets this Telegram on the spot, and Telegram itself asks «let
 * the bot write to you?» — no trip to the chat, no Start.
 */
export function TelegramConnect({
  returnTo,
  children,
  className,
}: {
  /** Where the OIDC link brings the person back to. */
  returnTo: string;
  /** What the card says under the title (why the person needs it). */
  children?: ReactNode;
  className?: string;
}) {
  const dict = useT();
  const lang = useLang();
  const t = dict.auth.telegram.profile;
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const inTelegram = useMiniApp().active;
  const mini = dict.auth.telegram.miniApp;
  const guide = dict.auth.telegram.guide;
  const status = useMyTelegramStatus(waiting);
  const token = useCreateTelegramLinkToken();
  const s = status.data;
  const connected = telegramConnected(s);

  useEffect(() => {
    if (connected) setWaiting(false);
  }, [connected]);

  const link = async () => {
    setError(null);
    const result = await startTelegramSignIn({ link: true, lang, redirect: returnTo });
    if (result.status === "redirected") return;
    if (result.status === "linked") {
      await status.refetch();
      return;
    }
    setError(
      result.status === "not_configured"
        ? dict.auth.telegram.notConfigured
        : dict.auth.telegram.failed,
    );
  };

  const openBot = async () => {
    setError(null);
    if (!s?.bot_username) {
      setError(t.noBot);
      return;
    }
    try {
      const value = await token.mutateAsync();
      setWaiting(true);
      const url = telegramStartLink(s.bot_username, value);
      if (!miniAppOpenLink(url)) window.open(url, "_blank", "noopener");
    } catch {
      setError(dict.auth.errors.generic);
    }
  };

  /** Inside Telegram: link this Telegram, then Telegram's own «let the bot write?». */
  const connectHere = async () => {
    setError(null);
    setBusy(true);
    try {
      const linked = await startTelegramSignIn({ link: true, lang, redirect: returnTo });
      // Another account's Telegram: the browser is on its way to the page that says so.
      if (linked.status === "redirected") return;
      if (linked.status !== "linked") {
        setError(
          linked.status === "not_configured"
            ? dict.auth.telegram.notConfigured
            : dict.auth.telegram.failed,
        );
        return;
      }
      // The bot may write already (the person opened the app from its chat): done.
      const fresh = await status.refetch();
      if (telegramConnected(fresh.data)) return;
      setWaiting(true);
      if (!(await miniAppRequestWriteAccess())) {
        setWaiting(false);
        setError(mini.writeDenied);
      }
    } finally {
      setBusy(false);
    }
  };

  const button =
    "inline-flex h-11 items-center justify-center gap-2 rounded-[12px] px-4 text-[15px] font-semibold transition-colors duration-150 disabled:opacity-60";

  return (
    <div className={cn("flex flex-col gap-4", className)}>
      {children}
      {error ? <FormAlert>{error}</FormAlert> : null}
      {status.isPending ? (
        <div className="flex items-center gap-2 text-[15px] text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
        </div>
      ) : connected ? (
        <p className="flex items-start gap-2 text-[15px] text-foreground">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
          <span>
            {t.connected}
            {s?.telegram_username ? (
              <span className="text-muted-foreground"> · @{s.telegram_username}</span>
            ) : null}
          </span>
        </p>
      ) : (
        <>
          {s?.linked ? (
            <div className="flex flex-col gap-1">
              <p className="text-[15px] font-semibold text-foreground">
                {t.linked}
                {s.telegram_username ? (
                  <span className="font-normal text-muted-foreground">
                    {" "}
                    · @{s.telegram_username}
                  </span>
                ) : null}
              </p>
              <p className="text-[15px] text-muted-foreground">
                {s.bot_blocked ? t.botBlocked : t.botNotConnected}
              </p>
            </div>
          ) : (
            <p className="text-[15px] text-muted-foreground">{t.notLinked}</p>
          )}
          <div className="flex flex-wrap gap-2">
            {inTelegram ? (
              <button
                type="button"
                onClick={() => void connectHere()}
                disabled={busy}
                className={cn(button, "bg-primary text-primary-foreground hover:bg-primary/90")}
              >
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <TelegramLogo />}
                {mini.connect}
              </button>
            ) : null}
            {!s?.linked && !inTelegram ? (
              <button
                type="button"
                onClick={() => void link()}
                className={cn(
                  button,
                  "border border-border bg-card text-foreground hover:bg-secondary",
                )}
              >
                <TelegramLogo />
                {t.link}
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => void openBot()}
              disabled={token.isPending}
              className={cn(
                button,
                inTelegram
                  ? "border border-border bg-card text-foreground hover:bg-secondary"
                  : "bg-primary text-primary-foreground hover:bg-primary/90",
                // Inside Telegram the chat is the fallback, once the account has this Telegram.
                inTelegram && !s?.linked && "hidden",
              )}
            >
              {token.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ExternalLink className="h-4 w-4" />
              )}
              {s?.linked ? t.openBot : t.connectBot}
            </button>
          </div>
          {waiting ? (
            <p className="flex items-center gap-2 text-[14px] text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              {inTelegram ? mini.connecting : t.waiting}
            </p>
          ) : null}
        </>
      )}
      <button
        type="button"
        onClick={() => setGuideOpen(true)}
        className="inline-flex items-center gap-1.5 self-start text-[14px] font-semibold text-primary hover:underline"
      >
        <CircleHelp className="h-4 w-4" />
        {guide.button}
      </button>
      <TelegramGuideDialog open={guideOpen} onOpenChange={setGuideOpen} status={s} />
    </div>
  );
}

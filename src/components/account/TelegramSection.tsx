import { Loader2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { FormAlert, FormCard } from "@/components/auth/AuthForm";
import { accountPath } from "@/components/account/paths";
import { TelegramConnect } from "@/components/telegram/TelegramConnect";
import { Switch } from "@/components/ui/switch";
import { useLang, useT } from "@/i18n";
import { dbErrorMessage } from "@/i18n/errors";
import {
  telegramConnected,
  useMyTelegramStatus,
  useSendTelegramTest,
  useSetEmailNotifications,
  useSetTelegramNotifications,
  useUnlinkTelegram,
  useSetTelegramSocialNotifications,
  useSetTelegramOpsNotifications,
} from "@/lib/telegram";

/** «Telegram» on the profile page: the link, the bot, both channels, a test message (docs/telegram.md). */
export function TelegramSection({ social = false }: { social?: boolean } = {}) {
  const dict = useT();
  const lang = useLang();
  const t = dict.auth.telegram.profile;
  const status = useMyTelegramStatus();
  const s = status.data;
  const unlink = useUnlinkTelegram();
  const setTelegram = useSetTelegramNotifications();
  const setEmail = useSetEmailNotifications();
  const setSocial = useSetTelegramSocialNotifications();
  const setOps = useSetTelegramOpsNotifications();
  const sendTest = useSendTelegramTest();
  const [error, setError] = useState<string | null>(null);
  const connected = telegramConnected(s);

  const fail = (e: unknown) =>
    setError(
      dbErrorMessage(e, lang, { telegram_only_login: t.unlinkOnly }, dict.auth.errors.generic),
    );

  return (
    <FormCard id="telegram" className="flex scroll-mt-24 flex-col gap-5">
      <h2 className="h3-display text-foreground">{t.title}</h2>
      {error ? <FormAlert>{error}</FormAlert> : null}
      <TelegramConnect returnTo={accountPath(lang, "profile")} />

      {s?.linked ? (
        <div className="flex flex-col gap-4 border-t border-border pt-5">
          <h3 className="text-[15px] font-semibold text-foreground">{t.notifications}</h3>
          <label className="flex items-center justify-between gap-4 text-[15px] text-foreground">
            {t.notifyTelegram}
            <Switch
              checked={s.notify_bookings}
              disabled={!connected || setTelegram.isPending}
              onCheckedChange={(v) => {
                setError(null);
                setTelegram.mutate(v, { onError: fail });
              }}
            />
          </label>
          <label className="flex items-center justify-between gap-4 text-[15px] text-foreground">
            {t.notifyEmail}
            <Switch
              checked={s.notify_email}
              disabled={s.telegram_only_login || setEmail.isPending}
              onCheckedChange={(v) => {
                setError(null);
                setEmail.mutate(v, { onError: fail });
              }}
            />
          </label>
          {/* Friends and group trips (docs/social.md): not about bookings, its own heading. */}
          {social && s.notify_social !== undefined ? (
            <div className="flex flex-col gap-4 border-t border-border pt-4">
              <h3 className="text-[15px] font-semibold text-foreground">{t.socialHeading}</h3>
              <label className="flex items-center justify-between gap-4 text-[15px] text-foreground">
                {t.notifySocial}
                <Switch
                  checked={s.notify_social}
                  disabled={!connected || setSocial.isPending}
                  onCheckedChange={(v) => {
                    setError(null);
                    setSocial.mutate(v, { onError: fail });
                  }}
                />
              </label>
            </div>
          ) : null}
          {/* Administrators only: alerts of site failures (docs/errors.md, «Оповещения админам»). */}
          {typeof s.notify_ops === "boolean" ? (
            <div
              className="flex flex-col gap-2 border-t border-border pt-4"
              data-testid="telegram-ops"
            >
              <h3 className="text-[15px] font-semibold text-foreground">{t.opsHeading}</h3>
              <label className="flex items-center justify-between gap-4 text-[15px] text-foreground">
                {t.notifyOps}
                <Switch
                  checked={s.notify_ops}
                  disabled={!connected || setOps.isPending}
                  onCheckedChange={(v) => {
                    setError(null);
                    setOps.mutate(v, { onError: fail });
                  }}
                />
              </label>
              <p className="text-[14px] text-muted-foreground">{t.opsHint}</p>
            </div>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!connected || sendTest.isPending}
              onClick={() => {
                setError(null);
                sendTest.mutate(undefined, {
                  onSuccess: () => toast.success(t.testSent),
                  onError: fail,
                });
              }}
              className="inline-flex h-11 items-center gap-2 rounded-[12px] border border-border bg-card px-4 text-[15px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary disabled:opacity-60"
            >
              {sendTest.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {t.sendTest}
            </button>
            {s.telegram_only_login ? (
              <p className="self-center text-[14px] text-muted-foreground">{t.unlinkOnly}</p>
            ) : (
              <button
                type="button"
                disabled={unlink.isPending}
                onClick={() => {
                  setError(null);
                  unlink.mutate(undefined, {
                    onSuccess: () => toast.success(t.unlinked),
                    onError: fail,
                  });
                }}
                className="inline-flex h-11 items-center gap-2 rounded-[12px] border border-destructive/40 bg-card px-4 text-[15px] font-semibold text-destructive transition-colors duration-150 hover:bg-destructive/5 disabled:opacity-60"
              >
                {unlink.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                {t.unlink}
              </button>
            )}
          </div>
        </div>
      ) : null}
    </FormCard>
  );
}

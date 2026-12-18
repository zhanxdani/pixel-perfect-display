import { BellRing, Check, Loader2, Share, SquarePlus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { FormAlert, FormCard } from "@/components/auth/AuthForm";
import { Switch } from "@/components/ui/switch";
import { useLang, useT } from "@/i18n";
import { dbErrorMessage } from "@/i18n/errors";
import {
  PushDenied,
  usePushStatus,
  usePushSupport,
  useSendTestPush,
  useSetPushOnThisDevice,
  useSetPushPrefs,
} from "@/lib/push";
import { useFlag } from "@/lib/siteFlags";

/** The three steps of «На экран „Домой“» on iPhone (the same as the install card's). */
export function IosInstallSteps() {
  const steps = useT().appShell.install;
  return (
    <ol className="flex flex-col gap-2 text-[14px] text-foreground" data-testid="push-ios-steps">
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
  );
}

/**
 * «Уведомления на этом устройстве» on the profile page (docs/push.md): the
 * switch for this browser, the account's categories, «Проверить». Behind the
 * flag web_push; not inside Telegram (the bot writes there) or the iOS app.
 */
export function PushSection() {
  const dict = useT();
  const t = dict.push;
  const lang = useLang();
  const on = useFlag("web_push");
  const support = usePushSupport();
  const status = usePushStatus(
    on && support !== null && support !== "telegram" && support !== "ios-app",
  );
  const setDevice = useSetPushOnThisDevice(lang);
  const setPrefs = useSetPushPrefs();
  const sendTest = useSendTestPush();
  const [error, setError] = useState<string | null>(null);

  if (!on || support === null || support === "telegram" || support === "ios-app") return null;
  const s = status.data;
  if (s && !s.available) return null;

  const fail = (e: unknown) =>
    setError(e instanceof PushDenied ? t.denied : dbErrorMessage(e, lang, t.errors, t.failed));

  return (
    <FormCard id="push" className="flex scroll-mt-24 flex-col gap-5">
      <div className="flex flex-col gap-1.5">
        <h2 className="h3-display text-foreground">{t.title}</h2>
        <p className="text-[15px] text-muted-foreground">{t.intro}</p>
      </div>
      {error ? <FormAlert>{error}</FormAlert> : null}

      {support === "unsupported" ? (
        <p className="text-[15px] text-foreground">{t.unsupported}</p>
      ) : support === "ios-install" ? (
        <div className="flex flex-col gap-3">
          <p className="text-[15px] text-foreground">{t.iosInstall}</p>
          <IosInstallSteps />
        </div>
      ) : support === "denied" && !s?.this_device ? (
        <p className="text-[15px] text-foreground">{t.denied}</p>
      ) : (
        <>
          <label className="flex items-center justify-between gap-4 text-[15px] font-medium text-foreground">
            {t.thisDevice}
            <Switch
              data-testid="push-this-device"
              checked={!!s?.this_device}
              disabled={!s || setDevice.isPending}
              onCheckedChange={(v) => {
                setError(null);
                setDevice.mutate(v, {
                  onSuccess: () => toast.success(v ? t.enabled : t.disabled),
                  onError: fail,
                });
              }}
            />
          </label>

          {s?.this_device ? (
            <div className="flex flex-col gap-4 border-t border-border pt-5">
              <h3 className="text-[15px] font-semibold text-foreground">{t.categories}</h3>
              {(
                [
                  ["bookings", t.bookings],
                  ["chat", t.chat],
                  ["trips", t.trips],
                ] as const
              ).map(([key, label]) => (
                <label
                  key={key}
                  className="flex items-center justify-between gap-4 text-[15px] text-foreground"
                >
                  {label}
                  <Switch
                    data-testid={`push-${key}`}
                    checked={s[key]}
                    disabled={setPrefs.isPending}
                    onCheckedChange={(v) => {
                      setError(null);
                      setPrefs.mutate({ [key]: v }, { onError: fail });
                    }}
                  />
                </label>
              ))}
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={sendTest.isPending}
                  onClick={() => {
                    setError(null);
                    sendTest.mutate(undefined, {
                      onSuccess: () => toast.success(t.testSent),
                      onError: fail,
                    });
                  }}
                  className="inline-flex h-11 items-center gap-2 rounded-[12px] border border-border bg-card px-4 text-[15px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary disabled:opacity-60"
                >
                  {sendTest.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <BellRing className="h-4 w-4" aria-hidden />
                  )}
                  {t.test}
                </button>
                {s.devices > 1 ? (
                  <span className="text-[14px] text-muted-foreground">
                    {t.devices.replace("{n}", String(s.devices))}
                  </span>
                ) : null}
              </div>
            </div>
          ) : null}
        </>
      )}
    </FormCard>
  );
}

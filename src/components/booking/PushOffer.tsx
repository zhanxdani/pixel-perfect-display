import { BellRing, Check, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useLang, useT } from "@/i18n";
import {
  markPushOffered,
  pushOffered,
  usePushStatus,
  usePushSupport,
  useSetPushOnThisDevice,
} from "@/lib/push";
import { useFlag } from "@/lib/siteFlags";

/**
 * «Сообщить, когда организатор ответит?» on the «Заявка отправлена» screen
 * (docs/push.md, «Предложение»): once per browser, after the first request sent
 * from it — never on entering the site. Not inside Telegram, not where the
 * browser cannot; on iPhone outside the home screen — how to add it there.
 */
export function PushOffer() {
  const t = useT().push;
  const lang = useLang();
  const on = useFlag("web_push");
  const support = usePushSupport();
  const eligible = on && (support === "ok" || support === "ios-install");
  const status = usePushStatus(eligible && support === "ok");
  const enable = useSetPushOnThisDevice(lang);
  // Decided once, when the screen opens: marking it offered must not hide it at once.
  const [show, setShow] = useState<boolean | null>(null);
  const [done, setDone] = useState(false);
  const [failed, setFailed] = useState(false);

  const ready = eligible && (support === "ios-install" || status.data !== undefined);
  useEffect(() => {
    if (show !== null || !ready) return;
    const offer =
      !pushOffered() &&
      (support === "ios-install" ||
        (!!status.data?.available &&
          !status.data.this_device &&
          Notification.permission !== "denied"));
    setShow(offer);
    if (offer) markPushOffered();
  }, [ready, show, support, status.data]);

  if (!show) return null;
  return (
    <div
      data-testid="push-offer"
      className="flex w-full flex-col gap-3 rounded-[16px] border border-border bg-secondary/60 p-4"
    >
      <div className="flex items-start gap-3">
        <BellRing className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />
        <div className="flex flex-col gap-1">
          <p className="text-[16px] font-bold text-foreground">{t.offer.title}</p>
          <p className="text-[14px] text-muted-foreground">
            {support === "ios-install" ? t.offer.ios : t.offer.text}
          </p>
          {failed ? <p className="text-[14px] text-destructive">{t.failed}</p> : null}
        </div>
      </div>
      {done ? (
        <p className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-success">
          <Check className="h-4 w-4" aria-hidden />
          {t.enabled}
        </p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {support === "ok" ? (
            <button
              type="button"
              disabled={enable.isPending}
              onClick={() => {
                setFailed(false);
                enable.mutate(true, {
                  onSuccess: () => setDone(true),
                  onError: () => setFailed(true),
                });
              }}
              className="inline-flex h-10 items-center gap-2 rounded-[12px] bg-primary px-4 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90 disabled:opacity-60"
            >
              {enable.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {t.offer.enable}
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => setShow(false)}
            className="inline-flex h-10 items-center rounded-[12px] border border-border bg-card px-4 text-[15px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary"
          >
            {t.offer.later}
          </button>
        </div>
      )}
    </div>
  );
}

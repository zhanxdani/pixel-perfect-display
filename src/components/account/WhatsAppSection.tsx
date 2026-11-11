import { useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { FormAlert, FormCard } from "@/components/auth/AuthForm";
import { SoonBadge, WhatsAppFlow, WhatsAppLogo } from "@/components/auth/WhatsAppSignIn";
import { useLang, useT } from "@/i18n";
import { dbErrorMessage } from "@/i18n/errors";
import { useAuth } from "@/lib/auth";
import {
  formatPhone,
  storedWhatsAppRequest,
  useMyWhatsAppStatus,
  useUnlinkWhatsApp,
  WHATSAPP_LOGIN_ENABLED,
  whatsappKeys,
} from "@/lib/whatsapp";

/**
 * «WhatsApp» on the profile page: the linked number, link one, unlink
 * (docs/whatsapp.md). While the login is off (WHATSAPP_LOGIN_ENABLED), a
 * number cannot be linked yet: the card says it is coming in the mobile app.
 */
export function WhatsAppSection() {
  const dict = useT();
  const lang = useLang();
  const t = dict.auth.whatsapp.profile;
  const { user } = useAuth();
  const qc = useQueryClient();
  const status = useMyWhatsAppStatus();
  const unlink = useUnlinkWhatsApp();
  const [linking, setLinking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Still waiting on a message (the way back from WhatsApp): the step stays open.
  useEffect(() => {
    if (WHATSAPP_LOGIN_ENABLED && storedWhatsAppRequest()?.link) setLinking(true);
  }, []);

  // Not there yet (before the migration): nothing to show.
  if (status.isError) return null;
  const s = status.data;

  return (
    <FormCard className="flex flex-col gap-4">
      <div className="flex items-center gap-3" data-testid="whatsapp-section">
        <WhatsAppLogo className="h-7 w-7" />
        <h2 className="h3-display text-foreground">{t.title}</h2>
        {!WHATSAPP_LOGIN_ENABLED && !s?.linked ? (
          <SoonBadge>{dict.auth.whatsapp.soonBadge}</SoonBadge>
        ) : null}
      </div>
      {error ? <FormAlert>{error}</FormAlert> : null}
      {s?.linked ? (
        <div className="flex flex-col gap-3">
          <p className="text-[15px] text-foreground">
            {s.phone ? t.linked.replace("{phone}", formatPhone(s.phone)) : t.linkedHidden}
          </p>
          {s.whatsapp_only_login ? (
            <p className="text-[14px] text-muted-foreground">{t.unlinkOnly}</p>
          ) : (
            <button
              type="button"
              disabled={unlink.isPending}
              onClick={() => {
                setError(null);
                unlink.mutate(undefined, {
                  onSuccess: () => toast.success(t.unlinked),
                  onError: (e) =>
                    setError(
                      dbErrorMessage(
                        e,
                        lang,
                        { whatsapp_only_login: t.unlinkOnly },
                        dict.auth.errors.generic,
                      ),
                    ),
                });
              }}
              className="inline-flex h-11 w-fit items-center gap-2 rounded-[12px] border border-destructive/40 bg-card px-4 text-[15px] font-semibold text-destructive transition-colors duration-150 hover:bg-destructive/5 disabled:opacity-60"
            >
              {unlink.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {t.unlink}
            </button>
          )}
        </div>
      ) : !WHATSAPP_LOGIN_ENABLED ? (
        <p className="text-[15px] text-muted-foreground" data-testid="whatsapp-soon">
          {t.soon}
        </p>
      ) : linking ? (
        <WhatsAppFlow
          link
          onLinked={() => {
            setLinking(false);
            toast.success(t.linkedToast);
            void qc.invalidateQueries({ queryKey: whatsappKeys.status(user?.id ?? null) });
            void qc.invalidateQueries({ queryKey: ["telegram", "status", user?.id ?? null] });
          }}
          onCancel={() => setLinking(false)}
        />
      ) : (
        <div className="flex flex-col gap-3">
          <p className="text-[15px] text-muted-foreground">{t.text}</p>
          <button
            type="button"
            onClick={() => {
              setError(null);
              setLinking(true);
            }}
            className="inline-flex h-11 w-fit items-center gap-2 rounded-[12px] border border-border bg-card px-4 text-[15px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary"
          >
            <WhatsAppLogo />
            {t.link}
          </button>
        </div>
      )}
    </FormCard>
  );
}

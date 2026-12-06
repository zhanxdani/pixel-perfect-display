import { Trophy } from "lucide-react";
import { toast } from "sonner";
import { FormCard } from "@/components/auth/AuthForm";
import { Switch } from "@/components/ui/switch";
import { useLang, useT } from "@/i18n";
import { dbErrorMessage } from "@/i18n/errors";
import { useFlag } from "@/lib/siteFlags";
import { useSetXpNotify, useXpNotify } from "@/lib/xpSocial";

/**
 * «Батл и опыт» in the notification settings (docs/xp.md, «Уведомления»): one
 * switch for the bell, Telegram and browser notifications about achievements,
 * leagues, hike claims and the battle. Hidden while the battle is off for this
 * visitor and before the migration.
 */
export function XpNotifySection() {
  const lang = useLang();
  const t = useT().xpSocial.notify;
  const battle = useFlag("battle");
  const value = useXpNotify();
  const set = useSetXpNotify();
  if (!battle || typeof value.data !== "boolean") return null;
  return (
    <FormCard id="xp-notify" className="flex scroll-mt-24 flex-col gap-4">
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-secondary text-primary">
          <Trophy className="h-5 w-5" aria-hidden />
        </span>
        <h2 className="h3-display text-foreground">{t.title}</h2>
      </div>
      <p className="text-[15px] text-muted-foreground">{t.text}</p>
      <label className="flex items-center justify-between gap-4 text-[15px] font-medium text-foreground">
        {t.label}
        <Switch
          data-testid="xp-notify"
          checked={value.data}
          disabled={set.isPending}
          onCheckedChange={(v) =>
            set.mutate(v, {
              onSuccess: (on) => toast.success(on ? t.on : t.off),
              onError: (e) => toast.error(dbErrorMessage(e, lang, {})),
            })
          }
        />
      </label>
    </FormCard>
  );
}

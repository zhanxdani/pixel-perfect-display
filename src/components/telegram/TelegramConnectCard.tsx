import { TelegramLogo } from "@/components/auth/TelegramButton";
import { TelegramConnect } from "@/components/telegram/TelegramConnect";
import { useT } from "@/i18n";
import { telegramConnected, useMyTelegramStatus } from "@/lib/telegram";

/**
 * «Подключите Telegram, чтобы получать заявки» (docs/telegram.md): the
 * organizer's onboarding. (The cabinet has a quiet line instead, and the tour
 * editor asks only on «Опубликовать» — TelegramConnectDialog.) Gone once the
 * bot can write; nothing while the status is loading.
 */
export function TelegramConnectCard({ returnTo }: { returnTo: string }) {
  const t = useT().auth.telegram.profile;
  const status = useMyTelegramStatus();
  if (!status.data || telegramConnected(status.data)) return null;
  return (
    <section className="rounded-[16px] border border-primary/30 bg-card p-5 shadow-[var(--shadow-card)] md:p-6">
      <h2 className="flex items-center gap-2 text-[18px] font-bold text-foreground">
        <TelegramLogo />
        {t.title}
      </h2>
      <TelegramConnect returnTo={returnTo} className="mt-3">
        <p className="text-[15px] text-foreground">{t.organizerHint}</p>
      </TelegramConnect>
    </section>
  );
}

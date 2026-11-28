import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Megaphone } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { NEXT_EDITION } from "@/lib/legalEdition";
import { rpc } from "@/lib/rpc";
import { kickTelegramNotifications } from "@/lib/telegram";

/*
 * «Рассылка о новой Политике» on the administrator's overview
 * (docs/chat-safety.md, «Новая редакция»): one Telegram message per person
 * about the edition that comes into force on NEXT_EDITION — to whoever the
 * bot can write to and has notifications on. The count first, then «Точно?».
 * While messages wait, the page starts the bot every 15 seconds.
 */

type Stats = {
  recipients: number;
  queued: number;
  sent: number;
  pending: number;
  failed: number;
};

const KEY = ["admin", "legal-notice", NEXT_EDITION] as const;

const DATE = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric",
  month: "long",
  timeZone: "Asia/Bishkek",
}).format(new Date(`${NEXT_EDITION}T00:00:00+06:00`));

export function LegalNoticeCard() {
  const qc = useQueryClient();
  const stats = useQuery({
    queryKey: KEY,
    queryFn: () => rpc<Stats>("admin_legal_notice_stats", { p_edition: NEXT_EDITION }),
    refetchInterval: (q) => ((q.state.data?.pending ?? 0) > 0 ? 5_000 : false),
  });
  const [confirm, setConfirm] = useState(false);
  const send = useMutation({
    mutationFn: () => rpc<number>("admin_send_legal_notice", { p_edition: NEXT_EDITION }),
    onSuccess: (n) => {
      toast.success(`В очереди: ${n}`);
      kickTelegramNotifications();
    },
    onError: () => toast.error("Не получилось. Попробуйте ещё раз."),
    onSettled: () => {
      setConfirm(false);
      void qc.invalidateQueries({ queryKey: KEY });
    },
  });

  // Messages waiting: start the bot again, as long as the page is open.
  const pending = stats.data?.pending ?? 0;
  useEffect(() => {
    if (pending <= 0) return;
    const timer = setInterval(kickTelegramNotifications, 15_000);
    return () => clearInterval(timer);
  }, [pending]);

  if (stats.isError) return null; // the migration is not applied yet
  const s = stats.data;
  const fresh = s ? Math.max(s.recipients - s.queued, 0) : 0;

  return (
    <section
      data-testid="legal-notice"
      className="rounded-[16px] border border-border bg-card p-5 shadow-[var(--shadow-card)] md:col-span-2 xl:col-span-6"
    >
      <h2 className="flex items-center gap-2 text-[17px] font-bold text-foreground">
        <Megaphone className="h-5 w-5 text-primary" />
        Рассылка о новой Политике
      </h2>
      <p className="mt-1 text-[14px] text-muted-foreground">
        Сообщение в Telegram о Политике конфиденциальности и Соглашении, которые действуют с {DATE},
        — каждому, кому бот может писать и у кого включены уведомления. Один раз на человека, на его
        языке.
      </p>
      {!s ? (
        <Loader2 className="mt-3 h-5 w-5 animate-spin text-muted-foreground" />
      ) : (
        <>
          <p className="mt-3 text-[15px] text-foreground" data-testid="legal-notice-stats">
            Получателей: {s.recipients} · поставлено: {s.queued} · отправлено: {s.sent}
            {s.pending ? ` · ждёт: ${s.pending}` : ""}
            {s.failed ? ` · не дошло: ${s.failed}` : ""}
          </p>
          {fresh > 0 ? (
            <button
              type="button"
              disabled={send.isPending}
              onClick={() => (confirm ? send.mutate() : setConfirm(true))}
              className="mt-3 inline-flex h-11 items-center justify-center gap-2 rounded-[12px] bg-primary px-4 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90 disabled:opacity-60"
            >
              {send.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {confirm
                ? `Точно отправить ${fresh}?`
                : s.queued > 0
                  ? `Дослать новым: ${fresh}`
                  : `Разослать: ${fresh}`}
            </button>
          ) : null}
          {s.pending > 0 ? (
            <p className="mt-2 text-[13px] text-muted-foreground">
              Отправляется… Не закрывайте страницу, пока «ждёт» не станет 0.
            </p>
          ) : null}
        </>
      )}
    </section>
  );
}

import { Link } from "@tanstack/react-router";
import { ChevronDown, Loader2, MessageSquareWarning } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import {
  useResolveChatReport,
  useStaffChatReports,
  type ChatReportAction,
  type StaffChatReport,
} from "@/lib/chatReports";
import { cn } from "@/lib/utils";

/*
 * «Жалобы на переписку» on /admin/chat (docs/chat-safety.md, шаг 2): for the
 * administrator and the moderator. Each report: the reason, who about whom,
 * the chat (a tour or «друзья»), the last 50 messages the database attached
 * with their risk flags, and the decision. A decision is about the person:
 * it closes every open report on them.
 */

const REASONS: Record<StaffChatReport["reason"], string> = {
  fraud: "Мошенничество",
  drugs: "Наркотики или запрещённое",
  harassment: "Домогательства или угрозы",
  spam: "Спам или реклама",
  offensive: "Оскорбления",
  other: "Другое",
};

const FLAGS: Record<string, string> = {
  link: "ссылка",
  card: "карта",
  crypto: "крипта",
  code: "код",
  money: "деньги",
  away: "другой мессенджер",
  staff: "«поддержка»",
};

const ACTIONS: { action: ChatReportAction; label: string; danger?: boolean }[] = [
  { action: "dismiss", label: "Нарушения нет" },
  { action: "warn", label: "Предупредить" },
  { action: "mute_7", label: "Запретить писать 7 дней" },
  { action: "mute_30", label: "Запретить писать 30 дней" },
  { action: "block", label: "Заблокировать аккаунт", danger: true },
];

const dateTime = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric",
  month: "long",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Bishkek",
});

export function ChatReports() {
  const reports = useStaffChatReports("new");
  const list = reports.data ?? [];
  if (reports.isPending) return null;
  if (list.length === 0)
    return (
      <p className="rounded-[16px] border border-border bg-card p-5 text-[15px] text-muted-foreground">
        Открытых жалоб на переписку нет.
      </p>
    );
  return (
    <section
      data-testid="chat-reports"
      className="rounded-[16px] border border-destructive/30 bg-card p-4 shadow-[var(--shadow-card)] md:p-5"
    >
      <h2 className="flex items-center gap-2 text-[17px] font-bold text-foreground">
        <MessageSquareWarning className="h-5 w-5 text-destructive" />
        Жалобы на переписку · {list.length}
      </h2>
      <p className="mt-1 text-[14px] text-muted-foreground">
        Переписку видно только по жалобе её участника. Решение касается человека и закрывает все его
        открытые жалобы.
      </p>
      <ul className="mt-3 flex flex-col divide-y divide-border">
        {list.map((r) => (
          <ReportRow key={r.id} report={r} />
        ))}
      </ul>
    </section>
  );
}

function ReportRow({ report: r }: { report: StaffChatReport }) {
  const resolve = useResolveChatReport();
  const [open, setOpen] = useState(false);
  return (
    <li className="flex flex-col gap-3 py-4" data-testid="chat-report-row">
      <div className="text-[15px]">
        <p className="font-semibold text-foreground">
          {REASONS[r.reason]} · {r.context ?? (r.kind === "booking" ? "Чат по заявке" : "Друзья")}
        </p>
        <p className="text-foreground">
          На: <span className="font-semibold">{r.target.name ?? "аккаунт удалён"}</span>
          {r.reports > 1 ? ` · открытых жалоб: ${r.reports}` : ""}
          {r.target.status === "blocked" ? " · заблокирован" : ""}
          {r.target.id ? (
            <>
              {" · "}
              <Link
                to="/admin/users"
                search={{ card: r.target.id }}
                className="font-semibold text-primary hover:underline"
                data-testid="user-card-link"
              >
                Карточка
              </Link>
            </>
          ) : null}
          {r.muted_until ? (r.muted_auto ? " · отправка приостановлена" : " · писать нельзя") : ""}
        </p>
        <p className="text-[13px] text-muted-foreground">
          От {r.reporter.name ?? "аккаунт удалён"}, {dateTime.format(new Date(r.created_at))}
        </p>
        {r.comment ? <p className="mt-1 text-muted-foreground">«{r.comment}»</p> : null}
      </div>

      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="inline-flex w-fit items-center gap-1 text-[14px] font-semibold text-primary"
      >
        Переписка · {r.messages.length}
        <ChevronDown className={cn("h-4 w-4 transition-transform", open && "rotate-180")} />
      </button>
      {open ? (
        <ol
          data-testid="chat-report-messages"
          className="flex max-h-[420px] flex-col gap-2 overflow-y-auto rounded-[12px] bg-secondary/50 p-3"
        >
          {r.messages.map((m, i) => (
            <li
              key={i}
              className={cn(
                "max-w-[85%] rounded-[12px] px-3 py-2 text-[14px]",
                m.from === "target"
                  ? "self-start bg-card text-foreground"
                  : "self-end bg-primary/10 text-foreground",
              )}
            >
              <p className="text-[12px] font-semibold text-muted-foreground">
                {m.from === "target" ? "На кого жалоба" : "Пожаловался"} ·{" "}
                {dateTime.format(new Date(m.created_at))}
              </p>
              <p className="whitespace-pre-wrap break-words">{m.body}</p>
              {m.flags.length ? (
                <p className="mt-1 flex flex-wrap gap-1">
                  {m.flags.map((f) => (
                    <span
                      key={f}
                      className="rounded-full bg-warning/15 px-2 py-0.5 text-[11px] font-semibold text-warning"
                    >
                      {FLAGS[f] ?? f}
                    </span>
                  ))}
                </p>
              ) : null}
            </li>
          ))}
        </ol>
      ) : null}

      <Decision
        pending={resolve.isPending ? (resolve.variables?.action ?? null) : null}
        onDecide={(action, note) => resolve.mutateAsync({ id: r.id, action, note })}
      />
    </li>
  );
}

/**
 * The decision about a person, for a report and for a signal alike: a note
 * (for a block — the reason) and five buttons; «Заблокировать» asks twice.
 */
export function Decision({
  pending,
  onDecide,
}: {
  pending: ChatReportAction | null;
  onDecide: (action: ChatReportAction, note: string | null) => Promise<unknown>;
}) {
  const [note, setNote] = useState("");
  const [confirm, setConfirm] = useState(false);
  const decide = (action: ChatReportAction) => {
    if (action === "block" && !confirm) {
      setConfirm(true);
      return;
    }
    onDecide(action, note.trim() || null).then(
      () => toast.success("Решение сохранено"),
      (e: unknown) =>
        toast.error(
          String((e as Error)?.message ?? "").includes("moderator_target_forbidden")
            ? "Решение об этом человеке принимает администратор"
            : "Не получилось. Попробуйте ещё раз.",
        ),
    );
    setConfirm(false);
  };
  return (
    <>
      <label className="flex flex-col gap-1 text-[14px] font-semibold text-foreground">
        Заметка (увидит команда; для блокировки — причина)
        <input
          value={note}
          maxLength={1000}
          onChange={(e) => setNote(e.target.value)}
          className="h-11 lg:h-10 rounded-[10px] border border-input bg-card px-3 text-[15px] font-normal"
        />
      </label>
      <div className="flex flex-wrap gap-2">
        {ACTIONS.map((a) => (
          <button
            key={a.action}
            type="button"
            disabled={pending !== null}
            onClick={() => decide(a.action)}
            className={cn(
              "inline-flex h-11 lg:h-10 items-center gap-2 rounded-[12px] border px-4 text-[14px] font-semibold transition-colors duration-150 disabled:opacity-60",
              a.danger
                ? "border-destructive/40 text-destructive hover:bg-destructive/10"
                : "border-border bg-card text-foreground hover:bg-secondary",
            )}
          >
            {pending === a.action ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {a.action === "block" && confirm ? "Точно заблокировать?" : a.label}
          </button>
        ))}
      </div>
    </>
  );
}

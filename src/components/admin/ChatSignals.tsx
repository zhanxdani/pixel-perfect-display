import { Link } from "@tanstack/react-router";
import { ShieldAlert } from "lucide-react";
import { Decision } from "@/components/admin/ChatReports";
import {
  CHAT_FILTER_CATEGORIES as CATEGORIES,
  useResolveChatSignal,
  useStaffChatSignals,
  type StaffChatSignal,
} from "@/lib/chatReports";

/*
 * «Сигналы» on /admin/chat (docs/chat-safety.md, шаг 3): what the automatic
 * filter noticed about a person — attempts to send a forbidden word, many
 * ambiguous words, one text to many people, blocked by three people in a
 * week. Never the text: the team reads a chat only when its participant
 * reports it. A decision closes every open signal about the person.
 */

const KINDS: Record<StaffChatSignal["kind"], string> = {
  banned: "Пытался отправить запрещённое",
  suspicious: "Много двусмысленных слов",
  mass: "Один текст многим людям",
  blocked_often: "Заблокировали трое за неделю",
};

/** «1 раз», «3 раза», «5 раз», «12 раз». */
const times = (n: number) => {
  const tens = n % 100;
  const ones = n % 10;
  if (tens >= 11 && tens <= 14) return `${n} раз`;
  if (ones >= 2 && ones <= 4) return `${n} раза`;
  return `${n} раз`;
};

const dateTime = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric",
  month: "long",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Bishkek",
});

export function ChatSignals() {
  const signals = useStaffChatSignals("new");
  const list = signals.data ?? [];
  if (signals.isPending) return null;
  if (list.length === 0)
    return (
      <p className="rounded-[16px] border border-border bg-card p-5 text-[15px] text-muted-foreground">
        Открытых сигналов нет.
      </p>
    );
  return (
    <section
      data-testid="chat-signals"
      className="rounded-[16px] border border-warning/40 bg-card p-4 shadow-[var(--shadow-card)] md:p-5"
    >
      <h2 className="flex items-center gap-2 text-[17px] font-bold text-foreground">
        <ShieldAlert className="h-5 w-5 text-warning" />
        Сигналы фильтра · {list.length}
      </h2>
      <p className="mt-1 text-[14px] text-muted-foreground">
        Без текста сообщений: только что заметил фильтр и сколько раз. Решение касается человека и
        закрывает все его открытые сигналы.
      </p>
      <ul className="mt-3 flex flex-col divide-y divide-border">
        {list.map((s) => (
          <SignalRow key={s.id} signal={s} />
        ))}
      </ul>
    </section>
  );
}

function SignalRow({ signal: s }: { signal: StaffChatSignal }) {
  const resolve = useResolveChatSignal();
  return (
    <li className="flex flex-col gap-3 py-4" data-testid="chat-signal-row">
      <div className="text-[15px]">
        <p className="font-semibold text-foreground">
          {KINDS[s.kind]}
          {s.categories.length
            ? ` · ${s.categories.map((c) => CATEGORIES[c] ?? c).join(", ")}`
            : ""}
          {` · ${times(s.count)}`}
        </p>
        <p className="text-foreground">
          Кто: <span className="font-semibold">{s.user.name ?? "аккаунт удалён"}</span>
          {s.user.status === "blocked" ? " · заблокирован" : ""}
          {s.user.id ? (
            <>
              {" · "}
              <Link
                to="/admin/users"
                search={{ card: s.user.id }}
                className="font-semibold text-primary hover:underline"
                data-testid="user-card-link"
              >
                Карточка
              </Link>
            </>
          ) : null}
          {s.muted_until ? (s.muted_auto ? " · отправка приостановлена" : " · писать нельзя") : ""}
        </p>
        <p className="text-[13px] text-muted-foreground">
          {s.count > 1
            ? `С ${dateTime.format(new Date(s.first_at))} по ${dateTime.format(new Date(s.last_at))}`
            : dateTime.format(new Date(s.last_at))}
        </p>
      </div>
      <Decision
        pending={resolve.isPending ? (resolve.variables?.action ?? null) : null}
        onDecide={(action, note) => resolve.mutateAsync({ id: s.id, action, note })}
      />
    </li>
  );
}

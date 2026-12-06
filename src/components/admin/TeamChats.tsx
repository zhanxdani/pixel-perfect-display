import { ArrowLeft, BriefcaseBusiness, Loader2, Search, Shield } from "lucide-react";
import { useState } from "react";
import { ChatThread } from "@/components/chat/ChatThread";
import { PersonAvatar, TimeAgo } from "@/components/social/SocialBits";
import {
  staffTeamChatErrorMessage,
  useMarkStaffTeamRead,
  useStaffFindPeople,
  useStaffSendTeamMessage,
  useStaffTeamChat,
  useStaffTeamChats,
  type TeamPerson,
} from "@/lib/teamChat";
import { cn } from "@/lib/utils";

/*
 * «Чаты» on /admin/chat (docs/team-chat.md): the chats of people with the
 * Tourricon team. On the left — a search (a person by @nickname, name or
 * email, to write first) and the chats, those waiting for an answer on top;
 * on the right — the open chat with the person's card. The person sees every
 * answer as «Команда Tourricon»; here each one is signed with who wrote it.
 * The panel is in Russian.
 */

const fullName = (p: TeamPerson) =>
  p.name?.trim() || p.first_name?.trim() || (p.username ? `@${p.username}` : "Без имени");

/** «Организатор · Алтын Тоо»: a teal mark (docs/team-chat.md). */
export function OrganizerMark({ person, link = false }: { person: TeamPerson; link?: boolean }) {
  if (!person.organizer) return null;
  const className =
    "inline-flex h-5 max-w-full items-center gap-1 truncate rounded-full bg-secondary px-2 text-[11px] font-semibold leading-none text-primary";
  const body = (
    <>
      <BriefcaseBusiness className="h-3 w-3 shrink-0" aria-hidden />
      <span className="truncate">Организатор · {person.organizer.name}</span>
    </>
  );
  return link ? (
    <a
      href={`/organizers/${person.organizer.slug}`}
      target="_blank"
      rel="noreferrer"
      className={cn(className, "hover:underline")}
      data-testid="team-organizer"
    >
      {body}
    </a>
  ) : (
    <span className={className} data-testid="team-organizer">
      {body}
    </span>
  );
}

export function TeamChats({
  open,
  onOpen,
}: {
  /** The person whose chat is open (their id). */
  open: string | null;
  onOpen: (user: string | null) => void;
}) {
  const [query, setQuery] = useState("");
  const chats = useStaffTeamChats(query);
  const people = useStaffFindPeople(query);
  const searching = query.trim().replace(/^@/, "").length >= 2;
  const list = chats.data ?? [];

  return (
    <div className="md:grid md:grid-cols-[320px_minmax(0,1fr)] md:gap-6" data-testid="team-chats">
      <div className={cn("flex flex-col gap-3", open ? "hidden md:flex" : "flex")}>
        <label className="relative block">
          <span className="sr-only">Найти человека</span>
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="@ник, имя или email"
            aria-label="Найти человека"
            className="h-11 w-full rounded-[12px] border border-input bg-card pl-9 pr-3 text-[15px] text-foreground placeholder:text-muted-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20"
          />
        </label>

        {searching ? (
          <section aria-label="Люди" data-testid="team-people">
            <h3 className="px-1 text-[13px] font-semibold uppercase tracking-wide text-muted-foreground">
              Написать первым
            </h3>
            {people.isPending ? (
              <Loader2 className="m-3 h-5 w-5 animate-spin text-muted-foreground" />
            ) : (people.data ?? []).length === 0 ? (
              <p className="px-1 py-2 text-[14px] text-muted-foreground">Никого не нашли.</p>
            ) : (
              <ul className="mt-1 flex flex-col gap-1">
                {(people.data ?? []).map((p) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      onClick={() => onOpen(p.id)}
                      data-testid="team-person"
                      className="flex w-full items-center gap-3 rounded-[12px] px-3 py-2 text-left hover:bg-secondary"
                    >
                      <PersonAvatar person={p} className="h-9 w-9" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[14px] font-semibold text-foreground">
                          {fullName(p)}
                        </span>
                        <span className="block truncate text-[12px] text-muted-foreground">
                          {[p.username ? `@${p.username}` : null, p.email]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                        <OrganizerMark person={p} />
                      </span>
                      <span className="shrink-0 text-[13px] font-semibold text-primary">
                        {p.has_chat ? "Открыть" : "Написать"}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : null}

        <section aria-label="Переписки">
          <h3 className="px-1 text-[13px] font-semibold uppercase tracking-wide text-muted-foreground">
            Переписки
          </h3>
          {chats.isPending ? (
            <Loader2 className="m-3 h-5 w-5 animate-spin text-muted-foreground" />
          ) : list.length === 0 ? (
            <p className="px-1 py-2 text-[14px] text-muted-foreground">
              {searching ? "Переписок с таким человеком нет." : "Пока никто не писал команде."}
            </p>
          ) : (
            <ul className="mt-1 flex flex-col gap-1">
              {list.map((c) => (
                <li key={c.person.id}>
                  <button
                    type="button"
                    onClick={() => onOpen(c.person.id)}
                    data-testid="team-chat-item"
                    aria-current={open === c.person.id ? "true" : undefined}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-[12px] px-3 py-2.5 text-left transition-colors duration-150 hover:bg-secondary",
                      open === c.person.id && "bg-secondary",
                    )}
                  >
                    <PersonAvatar person={c.person} className="h-10 w-10" />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="truncate text-[15px] font-semibold text-foreground">
                          {fullName(c.person)}
                        </span>
                        <TimeAgo iso={c.last_at} className="shrink-0 text-[12px]" />
                      </span>
                      <OrganizerMark person={c.person} />
                      <span className="flex items-center justify-between gap-2">
                        <span
                          className={cn(
                            "truncate text-[13px]",
                            c.unread ? "font-semibold text-foreground" : "text-muted-foreground",
                          )}
                        >
                          {c.last ? `${c.last.team ? "Команда: " : ""}${c.last.body}` : ""}
                        </span>
                        {c.unread > 0 ? (
                          <span
                            data-testid="team-chat-item-unread"
                            aria-label={`Непрочитанных: ${c.unread}`}
                            className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-destructive px-1.5 text-[12px] font-bold leading-none text-white tabular-nums"
                          >
                            {c.unread}
                          </span>
                        ) : null}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <div
        className={cn(
          "flex h-[calc(100dvh-14rem)] min-h-[480px] flex-col overflow-hidden rounded-[16px] border border-border bg-card md:h-[680px]",
          open ? "flex" : "hidden md:flex",
        )}
      >
        {open ? (
          <StaffConversation key={open} user={open} onBack={() => onOpen(null)} />
        ) : (
          <p className="m-auto max-w-[360px] px-6 text-center text-[15px] text-muted-foreground">
            Выберите переписку слева или найдите человека, чтобы написать первым.
          </p>
        )}
      </div>
    </div>
  );
}

function StaffConversation({ user, onBack }: { user: string; onBack: () => void }) {
  const chat = useStaffTeamChat(user);
  useMarkStaffTeamRead(user, chat.data);
  const send = useStaffSendTeamMessage(user);
  const person = chat.data?.person;

  return (
    <>
      <div
        className="flex items-start gap-3 border-b border-border p-3"
        data-testid="team-person-card"
      >
        <button
          type="button"
          onClick={onBack}
          aria-label="Все переписки"
          className="inline-flex h-11 lg:h-10 w-11 lg:w-10 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary md:hidden"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        {person ? (
          <>
            <PersonAvatar person={person} className="h-11 w-11" />
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-2">
                <span className="truncate text-[16px] font-semibold text-foreground">
                  {fullName(person)}
                </span>
                {person.status !== "active" ? (
                  <span className="inline-flex h-5 shrink-0 items-center rounded-full bg-destructive/10 px-2 text-[11px] font-semibold text-destructive">
                    Заблокирован
                  </span>
                ) : null}
              </p>
              <p className="truncate text-[13px] text-muted-foreground">
                {[person.username ? `@${person.username}` : null, person.email]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              <OrganizerMark person={person} link />
              <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[13px]">
                {person.username ? (
                  <a
                    href={`/u/${person.username}`}
                    target="_blank"
                    rel="noreferrer"
                    className="font-semibold text-primary hover:underline"
                  >
                    Профиль
                  </a>
                ) : null}
                {person.email ? (
                  <a
                    href={`/admin/users?q=${encodeURIComponent(person.email)}`}
                    className="font-semibold text-primary hover:underline"
                  >
                    В «Пользователях»
                  </a>
                ) : null}
              </p>
            </div>
            <span
              className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--plan-bg)] px-2 py-1 text-[12px] font-semibold text-[var(--plan-ink)]"
              title="Человек видит ответы от имени «Команда Tourricon»"
            >
              <Shield className="h-3.5 w-3.5 text-[var(--plan-accent)]" aria-hidden />
              Команда
            </span>
          </>
        ) : null}
      </div>
      {chat.isPending ? (
        <div className="flex flex-1 items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : chat.isError ? (
        <p className="m-auto px-6 text-center text-[15px] text-muted-foreground">
          {staffTeamChatErrorMessage(chat.error)}
        </p>
      ) : (
        <ChatThread
          kind="team"
          messages={chat.data.messages}
          otherReadAt={chat.data.user_read_at}
          canWrite
          sending={send.isPending}
          onSend={(body) =>
            send.mutateAsync(body).then(
              () => undefined,
              (err: unknown) => Promise.reject(new Error(staffTeamChatErrorMessage(err))),
            )
          }
          labels={{
            empty: "Сообщений пока нет. Напишите первым: человек получит уведомление в Telegram.",
            placeholder: "Ответ от команды…",
            send: "Отправить",
            hint: "Enter — отправить, Shift+Enter — новая строка",
            read: "Прочитано",
            closed: "",
            line: "Человек видит ваши ответы от имени «Команда Tourricon». Не просите пароли, коды из SMS и оплату.",
          }}
        />
      )}
    </>
  );
}

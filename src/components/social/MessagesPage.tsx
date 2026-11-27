import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { ArrowLeft, Loader2, MessagesSquare } from "lucide-react";
import { EmptyState, SectionTitle } from "@/components/account/EmptyState";
import { accountPath } from "@/components/account/paths";
import { ChatReportButton } from "@/components/chat/ChatReportDialog";
import { ChatThread } from "@/components/chat/ChatThread";
import { ErrorBlock } from "@/components/LoadingBlock";
import { PersonAvatar, TimeAgo, nameOf } from "@/components/social/SocialBits";
import { routeTo, useLang, useT } from "@/i18n";
import {
  friendChatErrorMessage,
  useFriendChat,
  useFriendChats,
  useMarkFriendChatRead,
  useSendFriendMessage,
  type FriendChatItem,
} from "@/lib/friendChat";
import { cn } from "@/lib/utils";

/*
 * «Сообщения» — messages between friends (docs/friend-chat.md):
 * /account/messages and /en, /ky. On a computer the conversations on the left
 * and the open one on the right; on a phone one after the other. ?with=<ник>
 * opens a conversation: «Написать» on a friend's profile and in «Друзья», and
 * the Telegram button, come here.
 */
export function MessagesPage() {
  const lang = useLang();
  const t = useT().social.messages;
  const { with: peer } = useSearch({ strict: false }) as { with?: string };
  const navigate = useNavigate();
  const chats = useFriendChats();
  const open = (username: string | null) =>
    void navigate({
      to: accountPath(lang, "messages"),
      search: username ? { with: username } : {},
      replace: !!peer,
    });

  const list = chats.isPending ? (
    <div className="flex justify-center p-8">
      <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
    </div>
  ) : chats.isError ? (
    <ErrorBlock onRetry={() => void chats.refetch()} />
  ) : chats.data.length === 0 && !peer ? (
    <EmptyState icon={MessagesSquare} title={t.title} text={t.empty} />
  ) : (
    <ul className="flex flex-col gap-1" data-testid="friend-chats">
      {chats.data.map((c) => (
        <li key={c.other.id}>
          <ChatRow
            item={c}
            active={!!peer && c.other.username?.toLowerCase() === peer.toLowerCase()}
            onOpen={() => open(c.other.username)}
          />
        </li>
      ))}
    </ul>
  );

  return (
    <div>
      <SectionTitle>{t.title}</SectionTitle>
      <div className="mt-6 md:grid md:grid-cols-[300px_minmax(0,1fr)] md:gap-6">
        <div className={cn(peer ? "hidden md:block" : "block")}>{list}</div>
        <div
          className={cn(
            "flex h-[calc(100dvh-14rem)] min-h-[420px] flex-col overflow-hidden rounded-[16px] border border-border bg-card md:h-[640px]",
            peer ? "flex" : "hidden md:flex",
          )}
        >
          {peer ? (
            <Conversation key={peer.toLowerCase()} username={peer} onBack={() => open(null)} />
          ) : (
            <p className="m-auto px-6 text-center text-[15px] text-muted-foreground">{t.choose}</p>
          )}
        </div>
      </div>
    </div>
  );
}

function ChatRow({
  item: c,
  active,
  onOpen,
}: {
  item: FriendChatItem;
  active: boolean;
  onOpen: () => void;
}) {
  const t = useT().social.messages;
  return (
    <button
      type="button"
      onClick={onOpen}
      data-testid="friend-chat-row"
      aria-current={active ? "true" : undefined}
      className={cn(
        "flex w-full items-center gap-3 rounded-[12px] px-3 py-2.5 text-left transition-colors duration-150 hover:bg-secondary",
        active && "bg-secondary",
      )}
    >
      <PersonAvatar person={c.other} className="h-11 w-11" />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-2">
          <span className="truncate text-[15px] font-semibold text-foreground">
            {nameOf(c.other)}
          </span>
          <TimeAgo iso={c.last_at} className="shrink-0 text-[12px]" />
        </span>
        <span className="flex items-center justify-between gap-2">
          <span
            className={cn(
              "truncate text-[14px]",
              c.unread ? "font-semibold text-foreground" : "text-muted-foreground",
            )}
          >
            {c.last ? `${c.last.mine ? t.you : ""}${c.last.body}` : ""}
          </span>
          {c.unread > 0 ? (
            <span
              data-testid="friend-chat-unread"
              aria-label={t.unread.replace("{n}", String(c.unread))}
              className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-destructive px-1.5 text-[12px] font-bold leading-none text-white tabular-nums"
            >
              {c.unread}
            </span>
          ) : null}
        </span>
      </span>
    </button>
  );
}

function Conversation({ username, onBack }: { username: string; onBack: () => void }) {
  const lang = useLang();
  const t = useT().social.messages;
  const chat = useFriendChat(username);
  useMarkFriendChatRead(username, chat.data);
  const send = useSendFriendMessage(username);
  const other = chat.data?.other;

  return (
    <>
      <div className="flex items-center gap-3 border-b border-border p-3">
        <button
          type="button"
          onClick={onBack}
          aria-label={t.back}
          className="inline-flex h-10 w-10 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary md:hidden"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        {other ? (
          <Link
            to={routeTo(lang, "/u/$username")}
            params={{ username: other.username ?? username }}
            className="flex min-w-0 items-center gap-3 rounded-[10px] pr-2 hover:bg-secondary"
            data-testid="friend-chat-peer"
          >
            <PersonAvatar person={other} className="h-10 w-10" />
            <span className="truncate text-[16px] font-semibold text-foreground">
              {nameOf(other)}
            </span>
          </Link>
        ) : null}
        {other && chat.data?.messages.some((m) => !m.mine) ? (
          <span className="ml-auto">
            <ChatReportButton
              kind="friend"
              reference={other.username ?? username}
              name={nameOf(other)}
              blockId={other.id}
            />
          </span>
        ) : null}
      </div>
      {chat.isPending ? (
        <div className="flex flex-1 items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : chat.isError ? (
        <p className="m-auto px-6 text-center text-[15px] text-muted-foreground">
          {friendChatErrorMessage(chat.error, lang)}
        </p>
      ) : (
        <ChatThread
          kind="friend"
          messages={chat.data.messages}
          otherReadAt={chat.data.other_read_at}
          canWrite={chat.data.can_write}
          sending={send.isPending}
          onSend={(body) =>
            send.mutateAsync(body).then(
              () => undefined,
              (err: unknown) => Promise.reject(new Error(friendChatErrorMessage(err, lang))),
            )
          }
          labels={{
            empty: t.emptyChat,
            placeholder: t.placeholder,
            send: t.send,
            hint: t.hint,
            read: t.read,
            closed: t.closed,
          }}
        />
      )}
    </>
  );
}

import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { ArrowLeft, Loader2, Shield } from "lucide-react";
import { SectionTitle } from "@/components/account/EmptyState";
import { accountPath } from "@/components/account/paths";
import { ChatReportButton } from "@/components/chat/ChatReportDialog";
import { ChatThread } from "@/components/chat/ChatThread";
import { ErrorBlock } from "@/components/LoadingBlock";
import { OrganizerBadge, PersonAvatar, TimeAgo, nameOf } from "@/components/social/SocialBits";
import {
  TEAM_CHAT,
  teamChatErrorMessage,
  useMarkTeamChatRead,
  useSendTeamMessage,
  useTeamChat,
  useTeamUnread,
} from "@/lib/teamChat";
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
import type { LeagueCode } from "@/lib/leagues";
import { useXpLeagues, type LeagueMap } from "@/lib/xp";
import { LeagueFrameIf } from "@/components/xp/LeagueFrameIf";

/*
 * «Сообщения» — messages between friends (docs/friend-chat.md):
 * /account/messages and /en, /ky. On a computer the conversations on the left
 * and the open one on the right; on a phone one after the other. ?with=<ник>
 * opens a conversation: «Написать» on a friend's profile and in «Друзья», and
 * the Telegram button, come here.
 *
 * On top, always, the gold chat with the Tourricon team (docs/team-chat.md):
 * ?with=team. The organizer's cabinet shows the same page at
 * /organizer/messages (`base`): one account, one chat with the team.
 */
export function MessagesPage({ base = "account" }: { base?: "account" | "organizer" }) {
  const lang = useLang();
  const t = useT().social.messages;
  const { with: peer } = useSearch({ strict: false }) as { with?: string };
  const navigate = useNavigate();
  const chats = useFriendChats();
  const team = useTeamUnread(true, 15_000).data;
  // The friends' league frames (docs/xp.md), one request for the list.
  const leagues = useXpLeagues((chats.data ?? []).map((c) => c.other.id));
  const open = (username: string | null) =>
    void navigate({
      to: base === "organizer" ? "/organizer/messages" : accountPath(lang, "messages"),
      search: username ? { with: username } : {},
      replace: !!peer,
    });

  const friends = chats.isPending ? (
    <div className="flex justify-center p-8">
      <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
    </div>
  ) : chats.isError ? (
    <ErrorBlock onRetry={() => void chats.refetch()} />
  ) : chats.data.length === 0 ? (
    <p className="px-3 py-2 text-[14px] text-muted-foreground" data-testid="friend-chats-empty">
      {t.friendsEmpty}
    </p>
  ) : (
    <ul className="flex flex-col gap-1" data-testid="friend-chats">
      {chats.data.map((c) => (
        <li key={c.other.id}>
          <ChatRow
            item={c}
            league={leagues[c.other.id]}
            active={!!peer && c.other.username?.toLowerCase() === peer.toLowerCase()}
            onOpen={() => open(c.other.username)}
          />
        </li>
      ))}
    </ul>
  );
  const list = (
    <div className="flex flex-col gap-2">
      <TeamRow
        unread={team?.unread ?? 0}
        lastAt={team?.last_at ?? null}
        last={team?.last ?? null}
        active={peer === TEAM_CHAT}
        onOpen={() => open(TEAM_CHAT)}
      />
      {friends}
    </div>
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
          {peer === TEAM_CHAT ? (
            <TeamConversation onBack={() => open(null)} />
          ) : peer ? (
            <Conversation
              key={peer.toLowerCase()}
              username={peer}
              leagues={leagues}
              onBack={() => open(null)}
            />
          ) : (
            <p className="m-auto px-6 text-center text-[15px] text-muted-foreground">{t.choose}</p>
          )}
        </div>
      </div>
    </div>
  );
}

/** The team's mark: a gold shield. */
export function TeamAvatar({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full border border-[var(--plan-border)] bg-[var(--plan-accent)] text-[var(--plan-on-accent)]",
        className,
      )}
    >
      <Shield className="h-5 w-5" />
    </span>
  );
}

/**
 * «Официально» next to «Команда Tourricon». From 640 px: on a phone the name
 * comes first, and the gold, the shield and the line under the header say it.
 */
function TeamBadge() {
  const t = useT().social.messages.team;
  return (
    <span className="hidden h-5 shrink-0 items-center rounded-full bg-[var(--plan-accent)] px-2 text-[11px] font-bold leading-none text-[var(--plan-on-accent)] sm:inline-flex">
      {t.badge}
    </span>
  );
}

function TeamRow({
  unread,
  lastAt,
  last,
  active,
  onOpen,
}: {
  unread: number;
  lastAt: string | null;
  last: { body: string; mine: boolean } | null;
  active: boolean;
  onOpen: () => void;
}) {
  const t = useT().social.messages;
  return (
    <button
      type="button"
      onClick={onOpen}
      data-testid="team-chat-row"
      aria-current={active ? "true" : undefined}
      className={cn(
        "flex w-full items-center gap-3 rounded-[12px] border border-[var(--plan-border)] bg-[var(--plan-bg)] px-3 py-2.5 text-left transition-colors duration-150 hover:bg-[var(--plan-bg-hover)]",
        active && "ring-2 ring-[var(--plan-accent)]",
      )}
    >
      <TeamAvatar className="h-11 w-11" />
      <span className="min-w-0 flex-1">
        <span className="flex items-center justify-between gap-2">
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="truncate text-[15px] font-semibold text-[var(--plan-ink)]">
              {t.team.name}
            </span>
            <TeamBadge />
          </span>
          {lastAt ? <TimeAgo iso={lastAt} className="shrink-0 text-[12px]" /> : null}
        </span>
        <span className="flex items-center justify-between gap-2">
          <span
            className={cn(
              "truncate text-[14px] text-[var(--plan-ink)]",
              unread ? "font-semibold" : "opacity-80",
            )}
          >
            {last ? `${last.mine ? t.you : ""}${last.body}` : t.team.rowHint}
          </span>
          {unread > 0 ? (
            <span
              data-testid="team-chat-unread"
              aria-label={t.unread.replace("{n}", String(unread))}
              className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-destructive px-1.5 text-[12px] font-bold leading-none text-white tabular-nums"
            >
              {unread}
            </span>
          ) : null}
        </span>
      </span>
    </button>
  );
}

function TeamConversation({ onBack }: { onBack: () => void }) {
  const lang = useLang();
  const t = useT().social.messages;
  const chat = useTeamChat();
  useMarkTeamChatRead(chat.data);
  const send = useSendTeamMessage();
  return (
    <>
      <div
        className="flex items-center gap-3 border-b border-[var(--plan-border)] bg-[var(--plan-bg)] p-3"
        data-testid="team-chat-header"
      >
        <button
          type="button"
          onClick={onBack}
          aria-label={t.back}
          className="inline-flex h-10 w-10 items-center justify-center rounded-full text-[var(--plan-ink)] hover:bg-[var(--plan-bg-hover)] md:hidden"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <TeamAvatar className="h-10 w-10" />
        <span className="truncate text-[16px] font-semibold text-[var(--plan-ink)]">
          {t.team.name}
        </span>
        <TeamBadge />
      </div>
      {chat.isPending ? (
        <div className="flex flex-1 items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : chat.isError ? (
        <p className="m-auto px-6 text-center text-[15px] text-muted-foreground">
          {teamChatErrorMessage(chat.error, lang)}
        </p>
      ) : (
        <ChatThread
          kind="team"
          messages={chat.data.messages}
          otherReadAt={chat.data.team_read_at}
          canWrite
          sending={send.isPending}
          onSend={(body) =>
            send.mutateAsync(body).then(
              () => undefined,
              (err: unknown) => Promise.reject(new Error(teamChatErrorMessage(err, lang))),
            )
          }
          labels={{
            empty: t.team.empty,
            placeholder: t.team.placeholder,
            send: t.send,
            hint: t.hint,
            read: t.read,
            closed: "",
            line: t.team.line,
          }}
        />
      )}
    </>
  );
}

function ChatRow({
  item: c,
  active,
  league,
  onOpen,
}: {
  league?: LeagueCode | null | undefined;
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
      <LeagueFrameIf league={league} size={44}>
        <PersonAvatar person={c.other} className="h-11 w-11" />
      </LeagueFrameIf>
      <span className="min-w-0 flex-1">
        <span className="flex items-center justify-between gap-2">
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="truncate text-[15px] font-semibold text-foreground">
              {nameOf(c.other)}
            </span>
            <OrganizerBadge organizer={c.other.organizer} compact />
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

function Conversation({
  username,
  leagues,
  onBack,
}: {
  username: string;
  leagues: LeagueMap;
  onBack: () => void;
}) {
  const lang = useLang();
  const t = useT().social.messages;
  const chat = useFriendChat(username);
  useMarkFriendChatRead(username, chat.data);
  const send = useSendFriendMessage(username);
  const other = chat.data?.other;
  // A friend opened by ?with= before any chat with them is not in the list's map: asked alone.
  const own = useXpLeagues(other && !leagues[other.id] ? [other.id] : []);
  const otherLeague = other ? (leagues[other.id] ?? own[other.id]) : undefined;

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
            <LeagueFrameIf league={otherLeague} size={40}>
              <PersonAvatar person={other} className="h-10 w-10" />
            </LeagueFrameIf>
            <span className="truncate text-[16px] font-semibold text-foreground">
              {nameOf(other)}
            </span>
          </Link>
        ) : null}
        {other?.organizer ? (
          <OrganizerBadge
            organizer={other.organizer}
            withName
            link
            compact
            className="max-w-[45%]"
          />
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

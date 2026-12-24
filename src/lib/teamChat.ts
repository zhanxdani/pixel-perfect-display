import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { dictionary, type SiteLang } from "@/i18n";
import { useAuth } from "@/lib/auth";
import { errorCode } from "@/lib/errors";
import { useFriendUnread } from "@/lib/friendChat";
import { refetchFresh } from "@/lib/refetch";
import { rpc } from "@/lib/rpc";
import { kickChatNotifications } from "@/lib/telegram";
import type { ThreadMessage } from "@/components/chat/ChatThread";

/*
 * The chat with the Tourricon team (docs/team-chat.md): one per account, no
 * friendship needed; the person writes to the team or answers it, a moderator
 * or an administrator writes to anyone. Everything goes through database
 * functions (supabase/migrations/20261128160000_cc_team_chat.sql).
 */

/** `?with=team` opens it in «Сообщения»: nicknames are 5 characters or more. */
export const TEAM_CHAT = "team";

export type TeamChat = { team_read_at: string | null; messages: ThreadMessage[] };
export type TeamUnread = {
  unread: number;
  last_at: string | null;
  last: { body: string; mine: boolean } | null;
};

/** A person as the team sees them: the company when they are an organizer. */
export type TeamPerson = {
  id: string;
  username: string | null;
  name: string | null;
  first_name: string | null;
  avatar_url: string | null;
  status: string;
  organizer: { name: string; slug: string } | null;
  email?: string | null;
  has_chat?: boolean;
};

export type StaffTeamChatItem = {
  person: TeamPerson;
  last_at: string;
  unread: number;
  last: { body: string; team: boolean } | null;
};

export type StaffTeamChat = {
  person: TeamPerson;
  user_read_at: string | null;
  team_read_at: string | null;
  messages: ThreadMessage[];
};

const NONE: TeamUnread = { unread: 0, last_at: null, last: null };

const keys = {
  all: (uid: string | null) => ["team-chat", uid] as const,
  chat: (uid: string | null) => ["team-chat", uid, "chat"] as const,
  unread: (uid: string | null) => ["team-chat", uid, "unread"] as const,
  staff: ["team-chat", "staff"] as const,
  staffList: (q: string) => ["team-chat", "staff", "list", q] as const,
  staffChat: (user: string) => ["team-chat", "staff", "chat", user] as const,
  staffFind: (q: string) => ["team-chat", "staff", "find", q] as const,
  staffUnread: ["team-chat", "staff", "unread"] as const,
};

/* ---------------- The person ---------------- */

/** The chat with the team, read again every 5 seconds while it is open. */
export function useTeamChat(enabled = true) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: keys.chat(uid),
    enabled: enabled && !!uid,
    refetchInterval: 5_000,
    queryFn: () => rpc<TeamChat>("my_team_chat"),
  });
}

/**
 * What waits from the team, and the last message for the row in
 * «Сообщения». A database without the chat: nothing.
 */
export function useTeamUnread(enabled = true, refetchInterval = 60_000) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: keys.unread(uid),
    enabled: enabled && !!uid,
    staleTime: 15_000,
    refetchInterval,
    queryFn: () =>
      rpc<TeamUnread | null>("my_team_unread").then(
        (x) => x ?? NONE,
        () => NONE,
      ),
  });
}

export function useSendTeamMessage() {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: string) => rpc<ThreadMessage>("send_team_message", { p_body: body }),
    onSuccess: (message) => {
      qc.setQueryData<TeamChat>(keys.chat(uid), (chat) =>
        chat ? { ...chat, messages: [...chat.messages, message] } : chat,
      );
      void qc.invalidateQueries({ queryKey: keys.all(uid) });
      // The team's Telegram messages wait in the queue: start the mailer.
      kickChatNotifications();
    },
  });
}

/** Marks the chat read on opening and on each new message from the team. */
export function useMarkTeamChatRead(chat: TeamChat | undefined) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  const qc = useQueryClient();
  const loaded = !!chat;
  const last = chat?.messages.filter((m) => !m.mine).at(-1)?.id ?? null;
  useEffect(() => {
    if (!uid || !loaded) return;
    void rpc<null>("team_chat_read")
      .then(() => refetchFresh(qc, keys.unread(uid)))
      .catch(() => undefined);
  }, [uid, last, loaded, qc]);
}

/** The database's refusal in the page's language. */
export function teamChatErrorMessage(error: unknown, lang: SiteLang): string {
  const t = dictionary(lang).social.messages.errors;
  switch (errorCode(error)) {
    case "account_blocked":
      return t.blocked;
    case "chat_invalid_text":
      return t.invalidText;
    case "chat_rate_limited":
      return t.rateLimited;
    case "chat_not_found":
      return t.notFound;
    default:
      return t.generic;
  }
}

/**
 * Everything unread in «Сообщения»: from friends (with the friends section)
 * and from the team.
 */
export function useMessagesUnread(friends: boolean, enabled = true) {
  const fromFriends = useFriendUnread(enabled && friends).data?.total ?? 0;
  const fromTeam = useTeamUnread(enabled).data?.unread ?? 0;
  return (enabled && friends ? fromFriends : 0) + (enabled ? fromTeam : 0);
}

/* ---------------- The team (moderators and administrators) ---------------- */

/** Chats with the team: waiting for an answer first, then the freshest. */
export function useStaffTeamChats(query: string) {
  const q = query.trim();
  return useQuery({
    queryKey: keys.staffList(q),
    refetchInterval: 15_000,
    placeholderData: (previous) => previous,
    queryFn: () =>
      rpc<StaffTeamChatItem[]>("staff_team_chats", { p_query: q || null }).then((x) => x ?? []),
  });
}

/** People to write to, by part of a @nickname, a name or an email (2 characters or more). */
export function useStaffFindPeople(query: string) {
  const q = query.trim();
  return useQuery({
    queryKey: keys.staffFind(q),
    enabled: q.replace(/^@/, "").length >= 2,
    placeholderData: (previous) => previous,
    queryFn: () => rpc<TeamPerson[]>("staff_team_find_people", { p_query: q }).then((x) => x ?? []),
  });
}

export function useStaffTeamChat(user: string | null) {
  return useQuery({
    queryKey: keys.staffChat(user ?? ""),
    enabled: !!user,
    refetchInterval: 5_000,
    queryFn: () => rpc<StaffTeamChat>("staff_team_chat", { p_user: user }),
  });
}

export function useStaffSendTeamMessage(user: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: string) =>
      rpc<ThreadMessage>("staff_send_team_message", { p_user: user, p_body: body }),
    onSuccess: (message) => {
      qc.setQueryData<StaffTeamChat>(keys.staffChat(user), (chat) =>
        chat ? { ...chat, messages: [...chat.messages, message] } : chat,
      );
      void qc.invalidateQueries({ queryKey: keys.staff });
      // The person's Telegram message waits in the queue: start the mailer.
      kickChatNotifications();
    },
  });
}

/** The team read the chat: for everyone of the team. */
export function useMarkStaffTeamRead(user: string | null, chat: StaffTeamChat | undefined) {
  const qc = useQueryClient();
  const loaded = !!chat;
  const last = chat?.messages.filter((m) => !m.mine).at(-1)?.id ?? null;
  useEffect(() => {
    if (!user || !loaded) return;
    void rpc<null>("staff_team_chat_read", { p_user: user })
      .then(() =>
        Promise.all([
          refetchFresh(qc, keys.staffUnread),
          qc.invalidateQueries({ queryKey: keys.staff }),
        ]),
      )
      .catch(() => undefined);
  }, [user, last, loaded, qc]);
}

/** How many chats wait for the team's answer: the badge of «Переписка». */
export function useStaffTeamUnread(enabled = true) {
  return useQuery({
    queryKey: keys.staffUnread,
    enabled,
    staleTime: 30_000,
    refetchInterval: 60_000,
    queryFn: () =>
      rpc<number | null>("staff_team_unread").then(
        (x) => x ?? 0,
        () => 0,
      ),
  });
}

/** «Себе от имени команды не пишут» and the rest, for the admin panel (Russian). */
export function staffTeamChatErrorMessage(error: unknown): string {
  if (errorCode(error) === "team_chat_self") return "Себе от имени команды не пишут.";
  return teamChatErrorMessage(error, "ru");
}

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { dictionary, type SiteLang } from "@/i18n";
import { useAuth } from "@/lib/auth";
import { errorCode } from "@/lib/errors";
import { chatSafetyKey } from "@/lib/chatReports";
import { chatSafetyError, sentOrBlocked } from "@/lib/chatSafety";
import { refetchFresh } from "@/lib/refetch";
import { rpc } from "@/lib/rpc";
import { kickChatNotifications } from "@/lib/telegram";
import type { ThreadMessage } from "@/components/chat/ChatThread";
import type { Person } from "@/lib/social";

/*
 * Messages between friends (docs/friend-chat.md): one to one, only mutual
 * friends write; no longer friends — read only; blocked — neither sees it.
 * Everything goes through database functions
 * (supabase/migrations/20261127230000_cc_friend_chat.sql).
 */

export type FriendChat = {
  other: Person;
  can_write: boolean;
  other_read_at: string | null;
  messages: ThreadMessage[];
};

export type FriendChatItem = {
  other: Person;
  can_write: boolean;
  last_at: string;
  last: { body: string; mine: boolean } | null;
  unread: number;
};

export type FriendUnread = { total: number; by_user: Record<string, number> };

const NONE: FriendUnread = { total: 0, by_user: {} };

const keys = {
  all: (uid: string | null) => ["friend-chat", uid] as const,
  list: (uid: string | null) => ["friend-chat", uid, "list"] as const,
  chat: (uid: string | null, username: string) => ["friend-chat", uid, "with", username] as const,
  unread: (uid: string | null) => ["friend-chat", uid, "unread"] as const,
};

/** The account's chats, the freshest first; read again every 15 seconds. */
export function useFriendChats(enabled = true) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: keys.list(uid),
    enabled: enabled && !!uid,
    refetchInterval: 15_000,
    queryFn: () => rpc<FriendChatItem[]>("my_friend_chats").then((x) => x ?? []),
  });
}

/** The chat with a friend, read again every 5 seconds while it is open. */
export function useFriendChat(username: string | null) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: keys.chat(uid, (username ?? "").toLowerCase()),
    enabled: !!uid && !!username,
    refetchInterval: 5_000,
    queryFn: () => rpc<FriendChat>("friend_chat", { p_username: username }),
  });
}

/** Unread messages from friends: in total and per nickname. A database without them: none. */
export function useFriendUnread(enabled = true) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: keys.unread(uid),
    enabled: enabled && !!uid,
    staleTime: 30_000,
    refetchInterval: 60_000,
    queryFn: () =>
      rpc<FriendUnread | null>("my_friend_unread").then(
        (x) => x ?? NONE,
        () => NONE,
      ),
  });
}

export function useSendFriendMessage(username: string) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: string) =>
      rpc<ThreadMessage | { blocked: string }>("send_friend_message", {
        p_username: username,
        p_body: body,
      }).then(sentOrBlocked),
    onSuccess: (message) => {
      qc.setQueryData<FriendChat>(keys.chat(uid, username.toLowerCase()), (chat) =>
        chat ? { ...chat, messages: [...chat.messages, message] } : chat,
      );
      void qc.invalidateQueries({ queryKey: keys.all(uid) });
      // The friend's Telegram message waits in the queue: start the mailer.
      kickChatNotifications();
    },
    // A refused message may have started a pause (docs/chat-safety.md, шаг 3)
    // and a signal to the team.
    onError: () => {
      void qc.invalidateQueries({ queryKey: chatSafetyKey(uid) });
      kickChatNotifications();
    },
  });
}

/** Marks the chat read on opening and on each new message from the friend. */
export function useMarkFriendChatRead(username: string | null, chat: FriendChat | undefined) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  const qc = useQueryClient();
  const loaded = !!chat;
  const last = chat?.messages.filter((m) => !m.mine).at(-1)?.id ?? null;
  useEffect(() => {
    if (!username || !uid || !loaded) return;
    void rpc<null>("friend_chat_read", { p_username: username })
      .then(() =>
        Promise.all([refetchFresh(qc, keys.unread(uid)), refetchFresh(qc, keys.list(uid))]),
      )
      .catch(() => undefined);
  }, [username, uid, last, loaded, qc]);
}

/** The database's refusal in the page's language. */
export function friendChatErrorMessage(error: unknown, lang: SiteLang): string {
  const safety = chatSafetyError(error, lang);
  if (safety) return safety;
  const t = dictionary(lang).social.messages.errors;
  switch (errorCode(error)) {
    case "account_blocked":
      return t.blocked;
    case "chat_not_friends":
      return t.notFriends;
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

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import type { SiteLang } from "@/i18n";
import { dictionary } from "@/i18n";
import { useAuth } from "@/lib/auth";
import { errorCode } from "@/lib/errors";
import { refetchFresh } from "@/lib/refetch";
import { rpc } from "@/lib/rpc";

/*
 * The chat of a booking (docs/booking-chat.md): the traveller and the
 * organizer of the tour write to each other inside the booking. Everything
 * goes through database functions that check who is in the chat
 * (supabase/migrations/20261127200000_cc_booking_chat.sql).
 */

export type ChatMessage = { id: string; mine: boolean; body: string; created_at: string };

export type BookingChat = {
  role: "tourist" | "organizer";
  /** Writing is allowed: a new or accepted booking, or 30 days after the trip. */
  open: boolean;
  other: { name: string | null; avatar: string | null };
  /** When the other side last read the chat. */
  other_read_at: string | null;
  messages: ChatMessage[];
};

export type ChatUnread = {
  tourist: number;
  organizer: number;
  by_booking: Record<string, number>;
};

const NONE: ChatUnread = { tourist: 0, organizer: 0, by_booking: {} };

const keys = {
  chat: (uid: string | null, id: string) => ["booking-chat", uid, id] as const,
  unread: (uid: string | null) => ["booking-chat", uid, "unread"] as const,
};

/** The chat, read again every 5 seconds while it is open. */
export function useBookingChat(bookingId: string | null) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: keys.chat(uid, bookingId ?? ""),
    enabled: !!uid && !!bookingId,
    refetchInterval: 5_000,
    queryFn: () => rpc<BookingChat>("booking_chat", { p_booking: bookingId }),
  });
}

/**
 * What is unread for this account: per booking and in total. Read again every
 * minute and when the tab comes back. A database without the chat: nothing.
 */
export function useChatUnread() {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: keys.unread(uid),
    enabled: !!uid,
    staleTime: 30_000,
    refetchInterval: 60_000,
    queryFn: () =>
      rpc<ChatUnread | null>("my_chat_unread").then(
        (x) => x ?? NONE,
        () => NONE,
      ),
  });
}

export function useSendBookingMessage(bookingId: string) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: string) =>
      rpc<ChatMessage>("send_booking_message", { p_booking: bookingId, p_body: body }),
    onSuccess: (message) => {
      qc.setQueryData<BookingChat>(keys.chat(uid, bookingId), (chat) =>
        chat ? { ...chat, messages: [...chat.messages, message] } : chat,
      );
      void qc.invalidateQueries({ queryKey: keys.chat(uid, bookingId) });
    },
  });
}

/**
 * Marks the chat read while it is open and has messages from the other side
 * newer than the last mark; the counters are read again.
 */
export function useMarkChatRead(bookingId: string | null, chat: BookingChat | undefined) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  const qc = useQueryClient();
  const loaded = !!chat;
  const last = chat?.messages.filter((m) => !m.mine).at(-1)?.id ?? null;
  // Once on opening and once per new message from the other side.
  useEffect(() => {
    if (!bookingId || !uid || !loaded) return;
    void rpc<null>("booking_chat_read", { p_booking: bookingId })
      .then(() => refetchFresh(qc, keys.unread(uid)))
      .catch(() => undefined);
  }, [bookingId, uid, last, loaded, qc]);
}

/** The database's refusal in the page's language. */
export function chatErrorMessage(error: unknown, lang: SiteLang): string {
  const t = dictionary(lang).booking.chat.errors;
  switch (errorCode(error)) {
    case "chat_closed":
      return t.closed;
    case "chat_invalid_text":
      return t.invalidText;
    case "chat_rate_limited":
      return t.rateLimited;
    case "chat_not_found":
      return t.notFound;
    case "chat_restricted":
      return dictionary(lang).chatSafety.restrictedError;
    default:
      return t.generic;
  }
}

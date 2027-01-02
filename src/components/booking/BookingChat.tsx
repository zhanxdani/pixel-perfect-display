import { Loader2, MessageCircle } from "lucide-react";
import type { ComponentProps } from "react";
import { ChatReportButton } from "@/components/chat/ChatReportDialog";
import { ChatThread } from "@/components/chat/ChatThread";
import { ErrorBlock } from "@/components/LoadingBlock";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useOwnPart } from "@/hooks/use-page-part";
import { formatDate, useLang, useT } from "@/i18n";
import {
  chatErrorMessage,
  useBookingChat,
  useChatUnread,
  useMarkChatRead,
  useSendBookingMessage,
  type BookingChat as Chat,
} from "@/lib/bookingChat";
import type { ReplyContext } from "@/lib/replyTemplates";
import { useFlag } from "@/lib/siteFlags";
import { useOrganizerBookingLeagues } from "@/lib/xp";
import { PersonAvatar } from "@/components/social/SocialBits";
import { LeagueAvatarFrame } from "@/components/xp/LeagueAvatarFrame";

/*
 * The chat of a booking (docs/booking-chat.md): a panel on the right (full
 * screen on a phone) over «Мои заявки» or the organizer's «Заявки». The
 * messages are read again every 5 seconds while it is open and marked read;
 * the thread itself is the shared ChatThread. A closed booking, or one side
 * having blocked the other: read only. The organizer's side may pass `reply`:
 * the booking's data for «Шаблоны» above the input (flag reply_templates).
 */

const loadTemplates = () =>
  import("@/components/booking/ReplyTemplates").then((m) => m.ReplyTemplatesTools);

/** «Шаблоны» of the organizer's chat: loaded with their texts, a traveller never needs them. */
function TemplatesTools(props: ComponentProps<Awaited<ReturnType<typeof loadTemplates>>>) {
  const { Part } = useOwnPart(loadTemplates);
  return Part ? <Part {...props} /> : null;
}

export type ChatBooking = {
  id: string;
  tour_title: string;
  desired_date: string;
  /** The organizer's side: the data reply templates fill in. */
  reply?: ReplyContext;
};

export function BookingChatSheet({
  booking,
  onClose,
}: {
  booking: ChatBooking | null;
  onClose: () => void;
}) {
  return (
    <Sheet open={!!booking} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side="right"
        data-testid="booking-chat"
        className="flex h-full w-full flex-col gap-0 p-0 sm:max-w-[480px]"
      >
        {booking ? <ChatBody key={booking.id} booking={booking} /> : null}
      </SheetContent>
    </Sheet>
  );
}

function ChatBody({ booking }: { booking: ChatBooking }) {
  const lang = useLang();
  const t = useT().booking.chat;
  const chat = useBookingChat(booking.id);
  useMarkChatRead(booking.id, chat.data);
  // The organizer's side: the traveller in the league's frame (docs/xp.md; flag «battle»).
  const league = useOrganizerBookingLeagues(booking.reply ? [booking.id] : [])[booking.id];
  const date = formatDate(lang, new Date(`${booking.desired_date}T00:00:00`), {
    day: "numeric",
    month: "long",
  });
  return (
    <>
      <SheetHeader className="space-y-1 border-b border-border p-5 pr-14 text-left">
        <SheetTitle className="flex items-center gap-3 text-[20px] font-bold text-foreground">
          {league && chat.data ? (
            <LeagueAvatarFrame league={league} size={36}>
              <PersonAvatar
                person={{ name: chat.data.other.name, avatar_url: chat.data.other.avatar }}
                textClassName="text-[12px]"
              />
            </LeagueAvatarFrame>
          ) : null}
          <span className="min-w-0">{chat.data?.other.name ?? t.title}</span>
        </SheetTitle>
        <SheetDescription className="text-[14px] text-muted-foreground">
          {t.subtitle.replace("{tour}", booking.tour_title).replace("{date}", date)}
        </SheetDescription>
        {chat.data?.messages.some((m) => !m.mine) ? (
          <div className="absolute right-14 top-4">
            <ChatReportButton
              kind="booking"
              reference={booking.id}
              name={chat.data.other.name ?? t.title}
            />
          </div>
        ) : null}
      </SheetHeader>
      {chat.isPending ? (
        <div className="flex flex-1 items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : chat.isError ? (
        <div className="flex-1 p-5">
          <ErrorBlock onRetry={() => void chat.refetch()} />
        </div>
      ) : (
        <Conversation bookingId={booking.id} chat={chat.data} reply={booking.reply} />
      )}
    </>
  );
}

function Conversation({
  bookingId,
  chat,
  reply,
}: {
  bookingId: string;
  chat: Chat;
  reply?: ReplyContext | undefined;
}) {
  const lang = useLang();
  const t = useT().booking.chat;
  const send = useSendBookingMessage(bookingId);
  // Reply templates (docs/booking-chat.md, «Шаблоны ответов»): the organizer only.
  const templates = useFlag("reply_templates") && chat.role === "organizer" && reply;
  return (
    <ChatThread
      kind="booking"
      messages={chat.messages}
      otherReadAt={chat.other_read_at}
      canWrite={chat.open}
      sending={send.isPending}
      onSend={(body) =>
        send.mutateAsync(body).then(
          () => undefined,
          (err: unknown) => Promise.reject(new Error(chatErrorMessage(err, lang))),
        )
      }
      labels={{
        empty: chat.role === "tourist" ? t.emptyTourist : t.emptyOrganizer,
        placeholder: t.placeholder,
        send: t.send,
        hint: t.hint,
        read: t.read,
        closed: chat.blocked ? t.userBlocked : t.closed,
      }}
      composerTools={
        templates ? (insert) => <TemplatesTools context={templates} insert={insert} /> : undefined
      }
    />
  );
}

/** «Написать организатору» / «Написать туристу» with the number of unread messages. */
export function ChatButton({
  bookingId,
  role,
  onOpen,
}: {
  bookingId: string;
  role: "tourist" | "organizer";
  onOpen: () => void;
}) {
  const t = useT().booking.chat;
  const unread = useChatUnread().data?.by_booking[bookingId] ?? 0;
  return (
    <button
      type="button"
      onClick={onOpen}
      data-testid="chat-open"
      className="inline-flex h-10 items-center gap-2 rounded-[12px] border border-border bg-card px-4 text-[14px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary"
    >
      <MessageCircle className="h-4 w-4 text-primary" />
      {role === "tourist" ? t.openTourist : t.openOrganizer}
      {unread > 0 ? (
        <span
          data-testid="chat-unread"
          aria-label={t.newBadge.replace("{n}", String(unread))}
          className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-destructive px-1.5 text-[12px] font-bold leading-none text-white tabular-nums"
        >
          {unread}
        </span>
      ) : null}
    </button>
  );
}

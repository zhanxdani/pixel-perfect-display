import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { ClipboardList } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { EmptyState, SectionTitle } from "@/components/account/EmptyState";
import { BookingChatSheet } from "@/components/booking/BookingChat";
import { StatusFilter } from "@/components/booking/StatusFilter";
import { TouristBookingCard } from "@/components/booking/TouristBookingCard";
import { ErrorBlock } from "@/components/LoadingBlock";
import { canReview } from "@/lib/reviews";
import {
  useMyBookingContacts,
  useMyBookings,
  useMarkTripsSeen,
  useMyReviewedBookingIds,
  type BookingStatus,
} from "@/lib/booking";
import { ListSkeleton } from "@/components/Skeletons";
import { accountPath } from "@/components/account/paths";
import { MyHotelRequests } from "@/components/hotels/guest/MyHotelRequests";
import { ShopRequests } from "@/components/shop/ShopRequests";
import { useMyHotelRequests } from "@/lib/hotels";
import { useHotelsOn } from "@/lib/hotelsCategory";
import { SHOP_ON, useMyShopRequests } from "@/lib/shop";
import { cn } from "@/lib/utils";
import { routeTo, useLang, useT } from "@/i18n";
import { TripsTogetherSection, useOpenGroupTrips } from "@/components/social/TripsTogether";
import {
  canGoTogether,
  socialErrorMessage,
  useGroupAdditionIds,
  useSocialOn,
  useTripAction,
} from "@/lib/social";
import { toast } from "sonner";

/**
 * «Мои заявки» / My requests: /account/bookings and /en/account/bookings
 * (?id= highlights one). «Туры | Снаряжение | Отели»: the requests to the shops
 * of «Всё для туристов» (?tab=gear, docs/shop.md) and for accommodation
 * (?tab=hotels, docs/hotels-plan.md) have tabs of their own.
 */
export function BookingsPage() {
  const dict = useT();
  const t = dict.cabinet.account.bookings;
  const { id, tab, chat } = useSearch({ strict: false }) as {
    id?: string;
    tab?: "gear" | "hotels";
    chat?: string;
  };
  const bookings = useMyBookings();
  const contacts = useMyBookingContacts();
  const reviewed = useMyReviewedBookingIds();
  const [filter, setFilter] = useState<BookingStatus | "all">("all");
  // «Поездки вместе» (docs/social.md): above the bookings, as they were.
  const lang = useLang();
  // The tabs appear with the section, or with the first request to a shop.
  const gear = useMyShopRequests(lang);
  const showGear = SHOP_ON || tab === "gear" || !!gear.data?.length;
  // «Отели»: with the flag, or with a request made while it was on.
  const hotels = useMyHotelRequests(lang);
  const hotelsOn = useHotelsOn();
  const showHotels = hotelsOn || tab === "hotels" || !!hotels.data?.length;
  const additions = useGroupAdditionIds(lang);
  const navigate = useNavigate();
  const socialOn = useSocialOn();
  const groupTrips = useOpenGroupTrips(lang);
  const tripAction = useTripAction();
  const groups = useMemo(() => {
    const m = new Map<string, { code: string }>();
    for (const x of groupTrips.data ?? []) {
      for (const gb of x.bookings ?? []) m.set(gb.id, { code: x.code });
    }
    return m;
  }, [groupTrips.data]);
  const inviteFriends = (bookingId: string, tourId: string) =>
    tripAction.mutate(
      { kind: "create", tourId, date: null, seats: null, note: null, fromBooking: bookingId },
      {
        onSuccess: (r) => {
          const code = (r as { code?: string } | null)?.code;
          if (code) void navigate({ to: routeTo(lang, "/trips/$code"), params: { code } });
        },
        onError: (e) => toast.error(socialErrorMessage(e, lang)),
      },
    );
  // Clears the «Поездки» badge in the tab bar.
  useMarkTripsSeen(bookings.data);

  // The chat of a booking (docs/booking-chat.md): ?chat=<id> opens it — the
  // Telegram button comes here; closing it forgets the address.
  const chatBooking = chat ? (bookings.data ?? []).find((b) => b.id === chat) : undefined;
  const openChat = (bookingId: string) =>
    void navigate({
      to: accountPath(lang, "bookings"),
      search: (prev: Record<string, unknown>) => ({ ...prev, chat: bookingId }),
      replace: true,
      resetScroll: false,
    });
  const closeChat = () =>
    void navigate({
      to: accountPath(lang, "bookings"),
      search: ({ chat: _chat, ...rest }: Record<string, unknown>) => rest,
      replace: true,
      resetScroll: false,
    });

  useEffect(() => {
    if (!id || !bookings.data) return;
    document.getElementById(`booking-${id}`)?.scrollIntoView({ block: "center" });
  }, [id, bookings.data]);

  const counts = useMemo(() => {
    const c: Partial<Record<BookingStatus | "all", number>> = { all: bookings.data?.length ?? 0 };
    for (const b of bookings.data ?? []) c[b.status] = (c[b.status] ?? 0) + 1;
    return c;
  }, [bookings.data]);

  const visible = (bookings.data ?? []).filter((b) => filter === "all" || b.status === filter);

  return (
    <div>
      <SectionTitle>{t.title}</SectionTitle>
      {showGear || showHotels ? (
        <nav
          aria-label={dict.shop.my.tabs.label}
          className="mt-5 inline-flex max-w-full overflow-x-auto rounded-[12px] border border-border bg-card p-1"
        >
          {[
            { key: "tours" as const, label: dict.shop.my.tabs.tours, count: 0, search: {} },
            ...(showGear
              ? [
                  {
                    key: "gear" as const,
                    label: dict.shop.my.tabs.gear,
                    count: gear.data?.length ?? 0,
                    search: { tab: "gear" as const },
                  },
                ]
              : []),
            ...(showHotels
              ? [
                  {
                    key: "hotels" as const,
                    label: dict.hotels.my.tab,
                    count: hotels.data?.length ?? 0,
                    search: { tab: "hotels" as const },
                  },
                ]
              : []),
          ].map((x) => {
            const active = x.key === (tab ?? "tours");
            return (
              <Link
                key={x.key}
                to={accountPath(lang, "bookings")}
                search={x.search}
                replace
                aria-current={active ? "page" : undefined}
                data-testid={`requests-tab-${x.key}`}
                className={cn(
                  "inline-flex h-10 shrink-0 items-center rounded-[9px] px-3 text-[15px] sm:px-4 font-semibold transition-colors duration-150",
                  active
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {x.label}
                {x.count ? (
                  <span className="ml-1.5 text-[13px] font-medium opacity-80">{x.count}</span>
                ) : null}
              </Link>
            );
          })}
        </nav>
      ) : null}
      {tab === "gear" ? (
        <div className="mt-8">
          <ShopRequests />
        </div>
      ) : tab === "hotels" ? (
        <div className="mt-8">
          <MyHotelRequests />
        </div>
      ) : (
        <>
          {groupTrips.open.length ? (
            <div className="mt-8">
              <TripsTogetherSection trips={groupTrips.open} />
            </div>
          ) : null}
          <div className="mt-8">
            {bookings.isPending ? (
              <ListSkeleton />
            ) : bookings.isError ? (
              <ErrorBlock onRetry={() => void bookings.refetch()} />
            ) : bookings.data.length === 0 ? (
              <EmptyState icon={ClipboardList} title={t.emptyTitle} text={t.emptyText} />
            ) : (
              <div className="flex flex-col gap-5">
                <StatusFilter value={filter} onChange={setFilter} counts={counts} />
                {visible.length === 0 ? (
                  <p className="rounded-[16px] border border-dashed border-border bg-card px-5 py-6 text-[15px] text-muted-foreground">
                    {t.emptyFiltered}
                  </p>
                ) : (
                  <ul className="flex flex-col gap-4">
                    {visible.map((b) => (
                      <li key={b.id}>
                        <TouristBookingCard
                          booking={b}
                          contacts={contacts.data?.get(b.id)}
                          reviewable={!additions.has(b.id) && canReview(b, reviewed.data)}
                          highlighted={b.id === id}
                          group={groups.get(b.id) ?? null}
                          onInvite={
                            socialOn && b.tour && canGoTogether(b.tour, b.participants_count)
                              ? () => inviteFriends(b.id, b.tour!.id)
                              : undefined
                          }
                          onChat={() => openChat(b.id)}
                        />
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        </>
      )}
      <BookingChatSheet
        booking={
          chatBooking
            ? {
                id: chatBooking.id,
                tour_title: chatBooking.tour?.title ?? "",
                desired_date: chatBooking.desired_date,
              }
            : null
        }
        onClose={closeChat}
      />
    </div>
  );
}

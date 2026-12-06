import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { dictionary, type SiteLang } from "@/i18n";
import { dbErrorByCode } from "@/i18n/errors";
import { useAuth } from "@/lib/auth";
import { kickNotifications } from "@/lib/booking";
import { errorText } from "@/lib/errors";
import { kickTelegramNotifications } from "@/lib/telegram";
import { untypedSupabase } from "@/lib/tours";
import { rpc, type RpcCall } from "@/lib/rpc";
import type { XpBellData } from "@/lib/xpSocial";

/*
 * Friends, the traveller profile, «Хочу поехать», group trips, the feed and
 * the bell (docs/social.md). The database decides everything — who sees
 * what, who may do what; this module calls its functions.
 *
 * Fail soft: until the migration is applied the functions do not exist.
 * Every read then answers null (the feature is not shown), no error, no
 * toast. social_badge_counts() is the switch the rest of the UI looks at.
 */

/** A read that hides the feature instead of failing (no function yet, network, a blocked account). */
const soft = async <T>(...call: RpcCall): Promise<T | null> => {
  try {
    return await rpc<T>(...call);
  } catch {
    return null;
  }
};

/* ---------------- types ---------------- */

export type Visibility = "everyone" | "friends" | "only_me";
export type ItemVisibility = Visibility | "hidden";
export type WhoCanAdd = "everyone" | "friends_of_friends" | "nobody";
export type ProfileSection = "completed" | "wishlist" | "upcoming" | "reviews" | "friends_list";
export type Cover = "teal" | "lake" | "sunset" | "gold";
export const COVERS: Cover[] = ["teal", "lake", "sunset", "gold"];

/** The covers: gradients of the site's own colours (the story rings, the hero). */
export const COVER_CLASS: Record<Cover, string> = {
  teal: "bg-[linear-gradient(135deg,#168a91,#0b5156)]",
  lake: "bg-[linear-gradient(135deg,#5fd3d9,#0f6e74)]",
  sunset: "bg-[linear-gradient(135deg,#fdba74,#c2410c)]",
  gold: "bg-[linear-gradient(135deg,#f7dc7a,#a27c0e)]",
};
export const coverClass = (c: string | null | undefined) =>
  COVER_CLASS[(COVERS as string[]).includes(c ?? "") ? (c as Cover) : "teal"];

/** Another person, never with contacts. */
export type Person = {
  id: string;
  username: string | null;
  name: string | null;
  first_name: string | null;
  avatar_url: string | null;
  /**
   * The person is also a tour operator: their company (docs/social.md,
   * «Значок «Организатор»»). A database without the mark: absent.
   */
  organizer?: { name: string; slug: string } | null;
};

export type SocialTour = {
  id: string;
  slug: string;
  title: string;
  price_kgs: number;
  min_participants: number | null;
  max_participants: number | null;
  cover_url: string | null;
  region: string | null;
  organizer: string | null;
  visible: boolean;
};

export type Relation = "anon" | "self" | "friend" | "request_sent" | "request_received" | "none";

type OwnerOnly = {
  visibility?: ItemVisibility;
  override?: ItemVisibility | null;
  hidden?: boolean;
};

export type CompletedItem = OwnerOnly & {
  src: "booking" | "trip";
  ref_id: string;
  tour: SocialTour;
  /** yyyy-MM */
  month: string;
  reviewed: boolean;
};

export type TripBrief = {
  id: string;
  seats: number;
  taken: number;
  is_host: boolean;
  host: Person;
  viewer_status: MemberStatus | null;
  code: string | null;
};

export type UpcomingItem = OwnerOnly & {
  src: "booking" | "trip";
  ref_id: string;
  tour: SocialTour;
  month: string;
  /** yyyy-MM-dd — friends and the owner only. */
  date: string | null;
  status: string;
  trip: TripBrief | null;
  /** The owner's own request: how many it is for. */
  people?: number | null;
};

export type WishItem = {
  tour: SocialTour;
  friends: Person[];
  friends_total: number;
  go_with: boolean;
  /** The owner: friends who pressed «Поеду с тобой». */
  going_with: Person[] | null;
  owner_trip: {
    id: string;
    code: string;
    status: TripStatus;
    seats: number;
    taken: number;
    viewer_status: MemberStatus | null;
  } | null;
  my_trip: {
    id: string;
    code: string;
    status: TripStatus;
    owner_status: MemberStatus | null;
  } | null;
};

export type ReviewItem = {
  id: string;
  tour: SocialTour;
  rating: number;
  text: string | null;
  language: string;
  created_at: string;
};

export type FriendItem = Person & {
  relation?: Relation;
  since?: string | null;
  city?: string | null;
};

type Page<T> = { total: number; items: T[]; more: boolean };

export type Privacy = {
  completed: Visibility;
  wishlist: Visibility;
  upcoming: Visibility;
  reviews: Visibility;
  friends_list: Visibility;
  who_can_add: WhoCanAdd;
  /** «Достижения» (docs/xp.md, «Приватность»); a database before the XP core: absent. */
  achievements?: Visibility;
};

export type TravellerProfile = {
  user: Person & { cover: string; bio: string | null; city: string | null };
  self: boolean;
  preview: boolean;
  relation: Relation;
  friends_since: string | null;
  mutual: number | null;
  can_add: boolean;
  indexable: boolean;
  /** Not a friend: would friendship open a section («показывает только друзьям»). */
  friends_see_more?: boolean;
  counters: Partial<Record<"completed" | "regions" | "reviews" | "friends", number>>;
  sections: {
    completed?: Page<CompletedItem> & { regions: number };
    wishlist?: Page<WishItem>;
    upcoming?: Page<UpcomingItem>;
    reviews?: Page<ReviewItem>;
  };
  /** The owner only. */
  visibility: Record<ProfileSection, Visibility> | null;
  privacy: Privacy | null;
  onboarded: boolean | null;
};

export type TripStatus =
  "gathering" | "requested" | "accepted" | "rejected" | "completed" | "cancelled";
export type MemberStatus = "invited" | "requested" | "joined" | "declined" | "left" | "removed";

export type TripMember = Person & { status: MemberStatus; seats: number; is_host: boolean };

export type GroupTrip = {
  id: string;
  code: string;
  status: TripStatus;
  open: boolean;
  tour: SocialTour;
  host: Partial<Person> & { first_name: string | null; avatar_url: string | null };
  access: "full" | "limited";
  viewer: {
    signed_in: boolean;
    is_host: boolean;
    status: MemberStatus | null;
    seats: number | null;
    is_friend: boolean;
    can_join_directly: boolean;
  };
  desired_date?: string;
  seats?: number;
  taken?: number;
  note?: string | null;
  members?: TripMember[];
  booking?: {
    status: string;
    people: number;
    id?: string;
    booked?: number;
    can_update?: boolean;
  } | null;
};

export type MyGroupTrip = {
  id: string;
  code: string;
  status: TripStatus;
  my_status: MemberStatus;
  my_seats: number;
  is_host: boolean;
  tour: SocialTour;
  desired_date: string | null;
  /** Null for someone who only asked to join a stranger's trip (the limited view). */
  seats: number | null;
  taken: number | null;
  host: Person;
  members: Person[];
  booking_id: string | null;
  booking_status: string | null;
  bookings: { id: string; people: number; status: string }[] | null;
  can_update: boolean;
  /** A booking the organizer accepted carried me: «Пройденные» and the review are mine. */
  went: boolean;
  reviewed: boolean;
  review_until: string | null;
};

export type SocialCounts = {
  unread: number;
  requests: number;
  invites: number;
  friends: number;
  trips: number;
  onboarded: boolean;
  username: string | null;
};

export type FeedEvent = {
  id: string;
  kind: "completed" | "wish" | "trip" | "review" | "friends";
  created_at: string;
  actor: Person;
  other?: Person;
  tour?: SocialTour;
  tours?: SocialTour[];
  count?: number;
  go_with?: boolean;
  month?: string | null;
  trip?: {
    id: string;
    code: string;
    status: TripStatus;
    seats: number;
    taken: number;
    desired_date: string;
    viewer_status: MemberStatus | null;
  } | null;
  review?: { rating: number; text: string | null; language: string } | null;
};

export type NotificationKind =
  | "friend_request"
  | "friend_accepted"
  | "go_with_you"
  | "wish_match"
  | "trip_invite"
  | "trip_join_request"
  | "trip_member_joined"
  | "trip_member_left"
  | "trip_booking_sent"
  | "trip_status"
  /** A seat freed up on a departure one waits for (docs/departures.md). */
  | "seat_free"
  /** An experience event: achievement, league, hike claim, battle (docs/xp.md). */
  | "xp";

export type SocialNotification = {
  id: string;
  kind: NotificationKind;
  created_at: string;
  read_at: string | null;
  actor: Person | null;
  tour: SocialTour | null;
  trip: { id: string; code: string; status: TripStatus } | null;
  data: {
    status?: string;
    /** trip_status «cancelled»: the trip was closed because its tour was deleted (docs/trash.md). */
    tour_deleted?: boolean;
    ask?: boolean;
    people?: number;
    /** seat_free: the departure, its date, the seats left. */
    departure_id?: string;
    starts_on?: string;
    seats_left?: number;
  } & XpBellData;
};

export type OrganizerGroup = {
  booking_id: string;
  group_trip_id: string;
  people: number;
  names: string[];
  without_account: number;
  supplement: boolean;
};

export type FriendsWanting = { tour_id: string; total: number; friends: Person[] };

/* ---------------- keys ---------------- */

export const socialKeys = {
  all: (uid: string | null) => ["social", uid] as const,
  counts: (uid: string | null) => ["social", uid, "counts"] as const,
  profile: (uid: string | null, username: string, lang: SiteLang, preview: boolean) =>
    ["social", uid, "profile", username.toLowerCase(), lang, preview] as const,
  section: (uid: string | null, username: string, section: string, lang: SiteLang) =>
    ["social", uid, "section", username.toLowerCase(), section, lang] as const,
  friends: (uid: string | null) => ["social", uid, "friends"] as const,
  requests: (uid: string | null) => ["social", uid, "requests"] as const,
  suggestions: (uid: string | null, lang: SiteLang) =>
    ["social", uid, "suggestions", lang] as const,
  search: (uid: string | null, q: string) => ["social", uid, "search", q] as const,
  blocked: (uid: string | null) => ["social", uid, "blocked"] as const,
  wanting: (uid: string | null, tourId: string) => ["social", uid, "wanting", tourId] as const,
  feed: (uid: string | null, lang: SiteLang) => ["social", uid, "feed", lang] as const,
  home: (uid: string | null, lang: SiteLang) => ["social", uid, "home", lang] as const,
  notifications: (uid: string | null, lang: SiteLang) =>
    ["social", uid, "notifications", lang] as const,
  trip: (uid: string | null, code: string, lang: SiteLang) =>
    ["social", uid, "trip", code, lang] as const,
  myTrips: (uid: string | null, lang: SiteLang) => ["social", uid, "my-trips", lang] as const,
  organizer: (uid: string | null) => ["social", uid, "organizer-groups"] as const,
};

/**
 * Changes the cached profiles (every language, the preview too) right away;
 * returns what was there, to put back if the call fails.
 */
function patchProfiles(
  qc: QueryClient,
  uid: string | null,
  username: string | null,
  fn: (p: TravellerProfile) => TravellerProfile | null,
) {
  const queryKey = username
    ? [...socialKeys.all(uid), "profile", username.toLowerCase()]
    : [...socialKeys.all(uid), "profile"];
  const before = qc.getQueriesData<TravellerProfile | null>({ queryKey });
  for (const [key, value] of before) {
    if (!value) continue;
    const next = fn(value);
    if (next) qc.setQueryData(key, () => next);
  }
  return before;
}

function restore(qc: QueryClient, before: [readonly unknown[], unknown][] | undefined) {
  for (const [key, value] of before ?? []) qc.setQueryData(key, () => value);
}

/** After any action: everything social is read again (small, and always right). */
export function invalidateSocial(qc: QueryClient, uid: string | null) {
  void qc.invalidateQueries({ queryKey: socialKeys.all(uid) });
}

/* ---------------- errors ---------------- */

/**
 * A social function's error in the page's language: Russian — the database's
 * own text (without the code); English and Kyrgyz — by the code
 * (src/i18n/errors.ts), else the generic text.
 */
export function socialErrorMessage(error: unknown, lang: SiteLang): string {
  if (lang === "ru") return errorText(error) || dictionary(lang).auth.errors.generic;
  return dbErrorByCode(lang, error) ?? dictionary(lang).auth.errors.generic;
}

/* ---------------- the switch and the counters ---------------- */

/**
 * The bell, «Друзья», the invitations in «Поездки» — and whether social
 * features are there at all: null for a guest, before the migration, or
 * when the account cannot use them.
 */
export function useSocialCounts() {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: socialKeys.counts(uid),
    enabled: !!uid,
    staleTime: 30_000,
    refetchInterval: 60_000,
    queryFn: () => soft<SocialCounts>("social_badge_counts"),
  });
}

/**
 * For a guest: whether the database has the social functions at all
 * (get_group_trip with an empty code answers null, not «no such function»).
 * One call a session; only the tour page's «Поехать с друзьями» asks.
 */
export function useSocialInstalled(enabled: boolean) {
  return useQuery({
    queryKey: ["social", "installed"],
    enabled,
    staleTime: Infinity,
    queryFn: async () => {
      const { error } = await untypedSupabase.rpc("get_group_trip", { p_code: "", p_lang: "ru" });
      return !error || /^not_found/.test(error.message ?? "");
    },
  });
}

/** Social features are on for this person (migration applied, signed in, active). */
export function useSocialOn() {
  return !!useSocialCounts().data;
}

/* ---------------- the profile ---------------- */

export async function fetchTravellerProfile(
  username: string,
  lang: SiteLang,
  preview = false,
): Promise<TravellerProfile | null> {
  const { data, error } = await untypedSupabase.rpc("get_traveller_profile", {
    p_username: username,
    p_lang: lang,
    p_preview: preview,
  });
  if (error) {
    // Unknown, inactive, blocked — and before the migration: no profile.
    return null;
  }
  return data as TravellerProfile;
}

export function useTravellerProfile(
  username: string,
  lang: SiteLang,
  {
    preview = false,
    initial,
    enabled = true,
  }: {
    preview?: boolean;
    initial?: TravellerProfile | null | undefined;
    enabled?: boolean;
  } = {},
) {
  const { user, loading } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: socialKeys.profile(uid, username, lang, preview),
    // The server's answer is a guest's: a signed-in visitor reads again. No
    // nickname — no profile to ask for (the database would answer not_found, a 404).
    enabled: enabled && !loading && username.length > 0,
    ...(initial !== undefined && !uid && !preview ? { initialData: initial } : {}),
    queryFn: () => fetchTravellerProfile(username, lang, preview),
  });
}

export function useTravellerSection<T>(
  username: string,
  section: "completed" | "wishlist" | "upcoming" | "reviews" | "friends",
  lang: SiteLang,
  enabled: boolean,
  /** The first page's cursor: "20" after the profile's own first 20. */
  start: string | null = null,
) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useInfiniteQuery({
    queryKey: [...socialKeys.section(uid, username, section, lang), start],
    enabled: enabled && !!uid,
    initialPageParam: start,
    getNextPageParam: (last: { next: string | null } | null) => last?.next ?? null,
    queryFn: ({ pageParam }) =>
      soft<{ items: T[]; next: string | null; visible: boolean }>("get_traveller_section", {
        p_username: username,
        p_section: section,
        p_cursor: pageParam,
        p_lang: lang,
      }),
  });
}

/* ---------------- friends ---------------- */

export function useMyFriends(enabled = true) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: socialKeys.friends(uid),
    enabled: enabled && !!uid,
    queryFn: () => soft<FriendItem[]>("my_friends"),
  });
}

export function useFriendRequests(enabled = true) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: socialKeys.requests(uid),
    enabled: enabled && !!uid,
    queryFn: () =>
      soft<{
        incoming: (Person & { created_at: string; mutual: number })[];
        outgoing: (Person & { created_at: string })[];
      }>("my_friend_requests"),
  });
}

export function useFriendSuggestions(lang: SiteLang, enabled = true) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: socialKeys.suggestions(uid, lang),
    enabled: enabled && !!uid,
    queryFn: () =>
      soft<(Person & { tour: SocialTour; month: string })[]>("friend_suggestions", {
        p_lang: lang,
      }),
  });
}

export function useSearchTravellers(q: string) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  const term = q.trim().replace(/^@/, "");
  return useQuery({
    queryKey: socialKeys.search(uid, term.toLowerCase()),
    enabled: !!uid && term.length >= 2,
    staleTime: 30_000,
    queryFn: () => soft<(Person & { relation: Relation })[]>("search_travellers", { p_q: term }),
  });
}

export function useBlockedUsers(enabled = true) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: socialKeys.blocked(uid),
    enabled: enabled && !!uid,
    queryFn: () => soft<(Person & { blocked_at: string })[]>("my_blocked_users"),
  });
}

export type FriendAction =
  | { kind: "send"; id: string }
  | { kind: "accept"; id: string }
  | { kind: "decline"; id: string }
  | { kind: "cancel"; id: string }
  | { kind: "remove"; id: string }
  | { kind: "block"; id: string }
  | { kind: "unblock"; id: string };

const RELATION_AFTER: Partial<Record<FriendAction["kind"], Relation>> = {
  send: "request_sent",
  accept: "friend",
  decline: "none",
  cancel: "none",
  remove: "none",
};

/** Friend actions; the profile's button changes at once and the rest is read again. */
export function useFriendAction() {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (a: FriendAction): Promise<{ status?: string } | null> => {
      switch (a.kind) {
        case "send":
          return rpc("send_friend_request", { target: a.id });
        case "accept":
        case "decline":
          return rpc("respond_friend_request", { other: a.id, accept: a.kind === "accept" });
        case "cancel":
          return rpc("cancel_friend_request", { other: a.id });
        case "remove":
          return rpc("remove_friend", { other: a.id });
        case "block":
          return rpc("block_user", { other: a.id });
        case "unblock":
          return rpc("unblock_user", { other: a.id });
      }
    },
    onMutate: (a) => {
      const relation = RELATION_AFTER[a.kind];
      if (!relation) return;
      // The open profile of that person: the button shows the new state now.
      patchProfiles(qc, uid, null, (p) =>
        p.user.id === a.id ? { ...p, relation, can_add: false } : null,
      );
    },
    onSuccess: (r, a) => {
      if (a.kind === "send" || a.kind === "accept") kickTelegramNotifications();
      void r;
    },
    onSettled: () => invalidateSocial(qc, uid),
  });
}

/* ---------------- privacy ---------------- */

export function useSavePrivacy() {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (p: Partial<Privacy> & { onboarding?: boolean }) =>
      rpc<Privacy>(p.onboarding ? "complete_social_onboarding" : "save_profile_privacy", {
        p_completed: p.completed ?? null,
        p_wishlist: p.wishlist ?? null,
        p_upcoming: p.upcoming ?? null,
        p_reviews: p.reviews ?? null,
        p_friends_list: p.friends_list ?? null,
        p_who_can_add: p.who_can_add ?? null,
        // Only save_profile_privacy has it (docs/xp.md); sent only when set.
        ...(p.achievements && !p.onboarding ? { p_achievements: p.achievements } : {}),
      }),
    onSettled: () => {
      invalidateSocial(qc, uid);
      // The own XP's «Достижения» on the profile follows the setting.
      void qc.invalidateQueries({ queryKey: ["xp", "traveller"] });
    },
  });
}

/** A tour's chip on the own profile: shown at once, then saved. */
export function useSetItemVisibility(username: string) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: {
      kind: "completed" | "upcoming";
      refId: string;
      visibility: ItemVisibility | null;
    }) =>
      rpc<{ visibility: ItemVisibility; override: ItemVisibility | null }>("set_item_visibility", {
        p_kind: v.kind,
        p_ref_id: v.refId,
        p_visibility: v.visibility,
      }),
    onMutate: (v) => {
      const before = patchProfiles(qc, uid, username, (value) => {
        const section = value.sections[v.kind];
        if (!section) return null;
        const items = (section.items as (CompletedItem | UpcomingItem)[]).map((i) =>
          i.ref_id === v.refId
            ? {
                ...i,
                override: v.visibility,
                visibility: strictest(value.visibility?.[v.kind] ?? "friends", v.visibility),
                hidden: v.visibility === "hidden",
              }
            : i,
        );
        return { ...value, sections: { ...value.sections, [v.kind]: { ...section, items } } };
      });
      return { before };
    },
    onError: (_e, _v, ctx) => restore(qc, ctx?.before),
    onSettled: () => invalidateSocial(qc, uid),
  });
}

const RANK: Record<ItemVisibility, number> = { everyone: 0, friends: 1, only_me: 2, hidden: 3 };

/** The stricter of a section's and a tour's setting (as _stricter() in the database). */
export function strictest(
  section: ItemVisibility,
  item: ItemVisibility | null | undefined,
): ItemVisibility {
  if (!item) return section;
  return RANK[item] > RANK[section] ? item : section;
}

/** What the chip offers next: the section's setting, then stricter ones, then «hidden». */
export function nextItemVisibility(
  section: Visibility,
  current: ItemVisibility,
): ItemVisibility | null {
  const order: ItemVisibility[] = ["everyone", "friends", "only_me", "hidden"];
  const options = order.filter((o) => RANK[o] >= RANK[section]);
  const i = options.indexOf(current);
  const next = options[(i + 1) % options.length]!;
  // Back to the section's own setting: no override.
  return next === section ? null : next;
}

/* ---------------- «Поеду с тобой», matches, cards ---------------- */

export function useToggleGoWith(username: string) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { owner: string; tourId: string }) =>
      rpc<{ on: boolean }>("toggle_go_with", { p_owner: v.owner, p_tour_id: v.tourId }),
    onMutate: (v) => {
      const before = patchProfiles(qc, uid, username, (value) => {
        const wish = value.sections.wishlist;
        if (!wish) return null;
        return {
          ...value,
          sections: {
            ...value.sections,
            wishlist: {
              ...wish,
              items: wish.items.map((i) =>
                i.tour.id === v.tourId ? { ...i, go_with: !i.go_with } : i,
              ),
            },
          },
        };
      });
      return { before };
    },
    onError: (_e, _v, ctx) => restore(qc, ctx?.before),
    onSettled: () => invalidateSocial(qc, uid),
  });
}

/** Friends who matched right after a 👍 (the «Вы с … оба хотите сюда» sheet). */
export const fetchWishMatches = (tourId: string) =>
  soft<Person[]>("my_wish_matches", { p_tour_id: tourId }).then((r) => r ?? []);

/*
 * Friends who want a tour, for the cards: one batched call per page. Every
 * card asks for its tour; the ids asked within 30 ms go together, the answer
 * fills each tour's cache entry.
 */
type Waiter = { resolve: (v: FriendsWanting | null) => void };
const batch = new Map<string, Waiter[]>();
let timer: ReturnType<typeof setTimeout> | null = null;

function flush() {
  timer = null;
  const ids = [...batch.keys()];
  const waiters = new Map(batch);
  batch.clear();
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    void soft<FriendsWanting[]>("friends_wanting", { p_tour_ids: chunk }).then((rows) => {
      const byTour = new Map((rows ?? []).map((r) => [r.tour_id, r]));
      for (const id of chunk)
        for (const w of waiters.get(id) ?? []) w.resolve(byTour.get(id) ?? null);
    });
  }
}

function askWanting(tourId: string): Promise<FriendsWanting | null> {
  return new Promise((resolve) => {
    const list = batch.get(tourId) ?? [];
    list.push({ resolve });
    batch.set(tourId, list);
    if (!timer) timer = setTimeout(flush, 30);
  });
}

/** The friends who want this tour; only for a signed-in person with at least one friend. */
export function useFriendsWanting(tourId: string | null | undefined) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  const counts = useSocialCounts().data;
  return useQuery({
    queryKey: socialKeys.wanting(uid, tourId ?? ""),
    enabled: !!uid && !!tourId && !!counts && counts.friends > 0,
    staleTime: 60_000,
    queryFn: () => askWanting(tourId!),
  });
}

/* ---------------- feed, home, notifications ---------------- */

export function useFriendsFeed(lang: SiteLang, enabled = true) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useInfiniteQuery({
    queryKey: socialKeys.feed(uid, lang),
    enabled: enabled && !!uid,
    initialPageParam: null as string | null,
    getNextPageParam: (last: { next: string | null } | null) => last?.next ?? null,
    queryFn: ({ pageParam }) =>
      soft<{ items: FeedEvent[]; next: string | null }>("friends_feed", {
        p_before: pageParam,
        p_lang: lang,
      }),
  });
}

/** «У друзей» on the home page: read after the page is up, never on the server. */
export function useHomeSocialStrip(lang: SiteLang) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  const on = useSocialOn();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    // After the main feed: the home page never waits for it.
    const id = window.setTimeout(() => setReady(true), 1200);
    return () => window.clearTimeout(id);
  }, []);
  return useQuery({
    queryKey: socialKeys.home(uid, lang),
    enabled: ready && on && !!uid,
    staleTime: 60_000,
    queryFn: () =>
      soft<{
        trip: (MyGroupTrip & { my_status: MemberStatus | null }) | null;
        events: FeedEvent[];
      }>("home_social_strip", { p_lang: lang }),
  });
}

export function useNotifications(lang: SiteLang, enabled = true) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useInfiniteQuery({
    queryKey: socialKeys.notifications(uid, lang),
    enabled: enabled && !!uid,
    initialPageParam: null as string | null,
    getNextPageParam: (last: { next: string | null } | null) => last?.next ?? null,
    queryFn: ({ pageParam }) =>
      soft<{ items: SocialNotification[]; next: string | null }>("my_notifications", {
        p_before: pageParam,
        p_lang: lang,
      }),
  });
}

export function useMarkNotificationsRead() {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (ids: string[] | null) => rpc<number>("mark_notifications_read", { p_ids: ids }),
    onMutate: () => {
      qc.setQueryData<SocialCounts | null>(socialKeys.counts(uid), (c) =>
        c ? { ...c, unread: 0 } : c,
      );
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: socialKeys.counts(uid) });
      void qc.invalidateQueries({ queryKey: [...socialKeys.all(uid), "notifications"] });
    },
  });
}

/* ---------------- group trips ---------------- */

export async function fetchGroupTrip(code: string, lang: SiteLang): Promise<GroupTrip | null> {
  const { data, error } = await untypedSupabase.rpc("get_group_trip", {
    p_code: code,
    p_lang: lang,
  });
  if (error || !data) return null;
  return data as GroupTrip;
}

export function useGroupTrip(code: string, lang: SiteLang, initial?: GroupTrip | null | undefined) {
  const { user, loading } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: socialKeys.trip(uid, code, lang),
    enabled: !loading,
    ...(initial !== undefined && !uid ? { initialData: initial } : {}),
    queryFn: () => fetchGroupTrip(code, lang),
  });
}

export function useMyGroupTrips(lang: SiteLang, enabled = true) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  const on = useSocialOn();
  return useQuery({
    queryKey: socialKeys.myTrips(uid, lang),
    enabled: enabled && on && !!uid,
    queryFn: () => soft<MyGroupTrip[]>("my_group_trips", { p_lang: lang }),
  });
}

/** «Дополнение к группе» bookings of trips I gather: one review, on the trip's main booking. */
export function useGroupAdditionIds(lang: SiteLang): Set<string> {
  const trips = useMyGroupTrips(lang).data;
  return useMemo(
    () =>
      new Set(
        (trips ?? [])
          .filter((x) => x.is_host)
          .flatMap((x) => (x.bookings ?? []).filter((b) => b.id !== x.booking_id).map((b) => b.id)),
      ),
    [trips],
  );
}

export type TripAction =
  | {
      kind: "create";
      tourId: string;
      date: string | null;
      seats: number | null;
      note: string | null;
      fromBooking?: string | null;
    }
  | {
      kind: "update";
      tripId: string;
      date?: string | null;
      seats?: number | null;
      note?: string | null;
    }
  | { kind: "invite"; tripId: string; userIds: string[] }
  | { kind: "join"; code: string }
  | { kind: "want"; owner: string; src: "booking" | "trip"; refId: string }
  | { kind: "respond"; tripId: string; accept: boolean }
  | { kind: "seats"; tripId: string; seats: number }
  | { kind: "approve"; tripId: string; userId: string; approve: boolean }
  | { kind: "remove"; tripId: string; userId: string }
  | { kind: "leave"; tripId: string }
  | {
      kind: "send";
      tripId: string;
      name: string;
      phone: string;
      email: string | null;
      comment: string | null;
    }
  | { kind: "cancel"; tripId: string; reason: string | null };

export function useTripAction() {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (a: TripAction): Promise<Record<string, unknown> | number | null> => {
      switch (a.kind) {
        case "create":
          return rpc("create_group_trip", {
            p_tour_id: a.tourId,
            p_desired_date: a.date,
            p_seats: a.seats,
            p_note: a.note,
            p_from_booking: a.fromBooking ?? null,
          });
        case "update":
          return rpc("update_group_trip", {
            p_trip_id: a.tripId,
            p_desired_date: a.date ?? null,
            p_seats: a.seats ?? null,
            p_note: a.note ?? null,
          });
        case "invite":
          return rpc("invite_to_trip", { p_trip_id: a.tripId, p_user_ids: a.userIds });
        case "join":
          return rpc("trip_link_join", { p_code: a.code });
        case "want":
          return rpc("want_to_join", { p_owner: a.owner, p_src: a.src, p_ref_id: a.refId });
        case "respond":
          return rpc("respond_trip", { p_trip_id: a.tripId, p_accept: a.accept });
        case "seats":
          return rpc("set_trip_seats", { p_trip_id: a.tripId, p_seats: a.seats });
        case "approve":
          return rpc("approve_trip_member", {
            p_trip_id: a.tripId,
            p_user_id: a.userId,
            p_approve: a.approve,
          });
        case "remove":
          return rpc("remove_trip_member", { p_trip_id: a.tripId, p_user_id: a.userId });
        case "leave":
          return rpc("leave_trip", { p_trip_id: a.tripId });
        case "send":
          return rpc("send_trip_booking", {
            p_trip_id: a.tripId,
            contact_name: a.name,
            contact_phone: a.phone,
            contact_email: a.email ?? "",
            comment: a.comment ?? "",
          });
        case "cancel":
          return rpc("cancel_group_trip", { p_trip_id: a.tripId, p_reason: a.reason });
      }
    },
    onSuccess: (_r, a) => {
      // A request to the organizer, a cancellation: the emails and Telegram.
      if (a.kind === "send" || a.kind === "cancel") kickNotifications();
      else kickTelegramNotifications();
    },
    onSettled: (_r, _e, a) => {
      invalidateSocial(qc, uid);
      if (a.kind === "send" || a.kind === "cancel") {
        void qc.invalidateQueries({ queryKey: ["bookings", uid] });
      }
    },
  });
}

/* ---------------- the organizer ---------------- */

/** «Группа друзей · N чел.» on the organizer's bookings, by booking id. */
export function useOrganizerGroups(enabled: boolean) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  // Before the migration: no call at all.
  const on = useSocialOn();
  return useQuery({
    queryKey: socialKeys.organizer(uid),
    enabled: enabled && on && !!uid,
    staleTime: 60_000,
    queryFn: async () => {
      const rows = await soft<OrganizerGroup[]>("organizer_group_bookings");
      return new Map((rows ?? []).map((r) => [r.booking_id, r]));
    },
  });
}

/* ---------------- reports ---------------- */

export function useReportProfile() {
  return useMutation({
    mutationFn: (v: { username: string; reason: string; comment: string | null }) =>
      rpc<void>("report_profile", {
        p_username: v.username,
        p_reason: v.reason,
        p_comment: v.comment,
      }),
  });
}

/* ---------------- small helpers ---------------- */

/**
 * A trip together needs room for two (docs/social.md): not on a one-seat tour,
 * and not from a request that already takes every seat of the tour.
 */
export function canGoTogether(
  tour: { min_participants?: number | null; max_participants?: number | null } | null | undefined,
  people = 1,
) {
  if (!tour) return false;
  const max = tour.max_participants ?? 50;
  return Math.max(tour.min_participants ?? 1, 2) <= max && people < max;
}

/** A person's display: first name, else the name, else @username. */
export const firstName = (p: Partial<Person> | null | undefined) =>
  p?.first_name || p?.name?.split(" ")[0] || (p?.username ? `@${p.username}` : "");

/** «Нурлан», «Нурлан и Дана», «Нурлан, Дана и ещё 2» in the page's language. */
export function namesLine(
  people: Partial<Person>[],
  total: number,
  t: { and: string; more: string },
): string {
  const names = people.slice(0, 2).map(firstName).filter(Boolean);
  const rest = total - names.length;
  if (names.length === 0) return "";
  if (rest > 0) return t.more.replace("{names}", names.join(", ")).replace("{n}", String(rest));
  if (names.length === 2) return t.and.replace("{a}", names[0]!).replace("{b}", names[1]!);
  return names[0]!;
}

/**
 * «Друзья с сентября 2026»: the month in the genitive in Russian (Intl writes
 * it so after a day: «1 сентября 2026 г.»), "September 2026" in English.
 */
export function sinceLabel(iso: string, lang: SiteLang): string {
  if (lang !== "ru") return monthLabel(iso.slice(0, 7), lang);
  const d = new Date(iso);
  return new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", year: "numeric" })
    .format(new Date(d.getFullYear(), d.getMonth(), 1))
    .replace(/^1\s/, "")
    .replace(/\s?г\.$/, "");
}

/** yyyy-MM → «сентябрь 2026» / "September 2026". */
export function monthLabel(month: string | null | undefined, lang: SiteLang): string {
  if (!month) return "";
  const [y, m] = month.split("-").map(Number);
  if (!y || !m) return month;
  if (lang === "ky") {
    const ky = dictionary("ky").social.months[m - 1] ?? "";
    return `${y}-ж., ${ky}`;
  }
  const text = new Intl.DateTimeFormat(lang === "en" ? "en-US" : "ru-RU", {
    month: "long",
    year: "numeric",
  }).format(new Date(y, m - 1, 1));
  return text.replace(/\s?г\.$/, "");
}

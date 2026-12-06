import { Link } from "@tanstack/react-router";
import { Eye, EyeOff, MessageSquareText, Settings2, Share2, Star, UserRound } from "lucide-react";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { accountPath } from "@/components/account/paths";
import { ListSkeleton } from "@/components/Skeletons";
import {
  ProfileActions,
  secondaryBtn,
  smallBtn,
  primaryBtn,
} from "@/components/social/ProfileActions";
import { OnboardingDialog, PrivacySheet } from "@/components/social/PrivacyControls";
import { ProfileFriendsSheet } from "@/components/social/ProfileFriendsSheet";
import {
  AvatarStack,
  FriendsWantText,
  OrganizerBadge,
  PersonAvatar,
  Segmented,
  VisibilityChip,
} from "@/components/social/SocialBits";
import { TourRow } from "@/components/social/TourRow";
import type { TripTour } from "@/components/social/CreateTripSheet";
import {
  formatDate,
  formatNumberIn,
  pluralWord,
  routeTo,
  UNITS,
  useLang,
  useT,
  type SiteLang,
} from "@/i18n";
import { useAuth } from "@/lib/auth";
import { parseISODate } from "@/lib/booking";
import { rememberInvite } from "@/lib/invite";
import {
  canGoTogether,
  coverClass,
  monthLabel,
  namesLine,
  nextItemVisibility,
  sinceLabel,
  socialErrorMessage,
  useSavePrivacy,
  useSetItemVisibility,
  useToggleGoWith,
  useTravellerProfile,
  useTravellerSection,
  useTripAction,
  type CompletedItem,
  type ReviewItem,
  type TravellerProfile,
  type UpcomingItem,
  type Visibility,
  type WishItem,
} from "@/lib/social";
import { cn } from "@/lib/utils";
import { useTravellerXp, useXpCatalog, useXpOn } from "@/lib/xp";
import { LeagueFrameIf } from "@/components/xp/LeagueFrameIf";
import { ProfileAchievements, ProfileXpLine } from "@/components/xp/ProfileXp";

// The calendar is not in the profile's bundle (docs/seo.md, «Скорость»).
const CreateTripSheet = lazy(() =>
  import("@/components/social/CreateTripSheet").then((m) => ({ default: m.CreateTripSheet })),
);

type Tab = "completed" | "wishlist" | "upcoming" | "reviews";
const TABS: Tab[] = ["completed", "wishlist", "upcoming", "reviews"];
const VIS_ORDER: Visibility[] = ["everyone", "friends", "only_me"];
const COUNTER_UNITS = {
  completed: UNITS.tour,
  regions: UNITS.area,
  friends: UNITS.friend,
  reviews: UNITS.review,
} as const;

/**
 * The traveller profile /u/<username> (docs/social.md): the cover, the
 * avatar, the counters a visitor may see and the sections the database
 * returned. The owner gets a chip on every section and tour, «Как видят
 * другие» and «Приватность»; the first visit asks «Твой профиль
 * путешественника».
 */
export function TravellerProfilePage({
  username,
  initial,
  askAdd = false,
  invite = false,
}: {
  username: string;
  initial?: TravellerProfile | null;
  askAdd?: boolean;
  /** ?ref=1: remember the inviter for the sign-up (src/lib/invite.ts). */
  invite?: boolean;
}) {
  const lang = useLang();
  const dict = useT();
  const t = dict.social.profile;
  const [preview, setPreview] = useState(false);
  const query = useTravellerProfile(username, lang, { preview, initial });
  const p = query.data;
  const owner = !!p && (p.self || p.preview);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [friendsOpen, setFriendsOpen] = useState(false);
  // The owner's setting of «Достижения», kept for «Как видят другие» (the preview's answer has no privacy).
  const [ownAchievements, setOwnAchievements] = useState<Visibility | null>(null);
  useEffect(() => {
    if (p?.self && !p.preview) setOwnAchievements(p.privacy?.achievements ?? "everyone");
  }, [p]);
  // Experience (docs/xp.md): the league's frame, the league and XP, «Достижения» — flag «battle».
  const xpOn = useXpOn();
  const xp = useTravellerXp(p?.user.id, xpOn).data ?? null;
  const catalog = useXpCatalog(xpOn && !!xp).data ?? null;

  // The invitation link: remember whose it is, unless it is one's own.
  useEffect(() => {
    if (invite && p && !p.self && !p.preview && p.user.username) rememberInvite(p.user.username);
  }, [invite, p]);

  // The first visit of the owner: «Твой профиль путешественника».
  useEffect(() => {
    if (p?.self && p.onboarded === false) setOnboardingOpen(true);
  }, [p?.self, p?.onboarded]);

  if (!p) {
    return (
      <div className="container-page py-8 md:py-12">
        <div className="mx-auto max-w-3xl">
          {query.isPending ? (
            <ListSkeleton count={2} />
          ) : (
            <div className="flex flex-col items-start gap-4 rounded-[16px] border border-border bg-card p-8 shadow-[var(--shadow-card)]">
              <span className="flex h-12 w-12 items-center justify-center rounded-[12px] bg-secondary text-primary">
                <UserRound className="h-6 w-6" />
              </span>
              <h1 className="h2-display text-foreground">{t.notFoundTitle}</h1>
              <p className="text-[15px] text-muted-foreground">{t.notFoundText}</p>
              <Link to={routeTo(lang, "/tours")} className={primaryBtn}>
                {dict.cabinet.account.findTour}
              </Link>
            </div>
          )}
        </div>
      </div>
    );
  }

  const share = async () => {
    const url = `${window.location.origin}${routeTo(lang, "/u/$username").replace("$username", p.user.username ?? username)}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: t.shareText, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      toast.success(t.linkCopied);
    } catch {
      // The person closed the share sheet.
    }
  };

  const counters = (["completed", "regions", "friends", "reviews"] as const).filter(
    (k) => typeof p.counters[k] === "number",
  );

  return (
    <div className="container-page py-8 md:py-12">
      <div className="mx-auto flex max-w-3xl flex-col gap-5">
        <section
          className="overflow-hidden rounded-[16px] border border-border bg-card shadow-[var(--shadow-card)]"
          data-testid="traveller-profile"
        >
          <div className={cn("h-24 sm:h-32", coverClass(p.user.cover))} aria-hidden />
          <div className="px-5 pb-5 sm:px-6">
            <div className="-mt-10 flex flex-wrap items-end justify-between gap-3">
              <LeagueFrameIf league={xp?.league} size={80}>
                <PersonAvatar
                  person={p.user}
                  className="h-20 w-20 border-4 border-card"
                  textClassName="text-[24px]"
                />
              </LeagueFrameIf>
              {p.preview ? null : <ProfileActions profile={p} askAdd={askAdd} />}
            </div>
            <h1 className="h2-display mt-3 text-foreground">{p.user.name}</h1>
            <p className="mt-1 text-[15px] text-muted-foreground">
              @{p.user.username}
              {p.user.city ? ` · ${p.user.city}` : ""}
            </p>
            {xp ? <ProfileXpLine xp={xp} catalog={catalog} /> : null}
            {/* The same account is a tour operator: their company's page (docs/social.md). */}
            {p.user.organizer ? (
              <p className="mt-2 flex">
                <OrganizerBadge organizer={p.user.organizer} withName link />
              </p>
            ) : null}
            {p.user.bio ? (
              <p className="mt-2 whitespace-pre-line text-[15px] text-foreground">{p.user.bio}</p>
            ) : null}
            {p.friends_since ? (
              <p className="mt-2 text-[14px] text-muted-foreground">
                {t.friendsSince.replace("{date}", sinceLabel(p.friends_since, lang))}
              </p>
            ) : p.mutual ? (
              <p className="mt-2 text-[14px] text-muted-foreground">
                {t.mutual.replace("{n}", String(p.mutual))}
              </p>
            ) : null}
          </div>
        </section>

        {owner ? (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={secondaryBtn}
              aria-pressed={preview}
              onClick={() => setPreview((v) => !v)}
              data-testid="profile-preview"
            >
              {preview ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              {preview ? t.previewOff : t.previewOn}
            </button>
            {!preview ? (
              <button type="button" className={secondaryBtn} onClick={() => setPrivacyOpen(true)}>
                <Settings2 className="h-4 w-4" />
                {t.privacy}
              </button>
            ) : null}
            <button type="button" className={secondaryBtn} onClick={() => void share()}>
              <Share2 className="h-4 w-4" />
              {t.share}
            </button>
          </div>
        ) : null}
        {preview ? (
          <p className="rounded-[12px] bg-secondary px-4 py-3 text-[14px] text-foreground">
            {t.previewNote}
          </p>
        ) : null}

        {counters.length || xp ? (
          <dl
            className="grid gap-2 sm:gap-3"
            style={{
              gridTemplateColumns: `repeat(${counters.length + (xp ? 1 : 0)}, minmax(0, 1fr))`,
            }}
          >
            {counters.map((k) => {
              const body = (
                <>
                  <dd className="text-[22px] font-bold leading-tight text-foreground">
                    {p.counters[k]}
                  </dd>
                  <dt className="text-[13px] text-muted-foreground">
                    {pluralWord(lang, p.counters[k] ?? 0, COUNTER_UNITS[k])}
                  </dt>
                </>
              );
              const box =
                "flex flex-col items-center rounded-[16px] border border-border bg-card px-2 py-3 text-center shadow-[var(--shadow-card)]";
              return k === "friends" && (p.self || p.relation !== "anon") && !p.preview ? (
                <button
                  key={k}
                  type="button"
                  className={cn(box, "transition-shadow hover:shadow-[var(--shadow-card-hover)]")}
                  onClick={() => setFriendsOpen(true)}
                >
                  {body}
                </button>
              ) : (
                <div key={k} className={box} data-testid={`counter-${k}`}>
                  {body}
                </div>
              );
            })}
            {/* «XP» next to the tours and the regions (spec 9.2). */}
            {xp ? (
              <div
                className="flex flex-col items-center rounded-[16px] border border-border bg-card px-2 py-3 text-center shadow-[var(--shadow-card)]"
                data-testid="counter-xp"
              >
                <dd className="text-[22px] font-bold leading-tight text-foreground">
                  {formatNumberIn(lang, xp.total)}
                </dd>
                <dt className="text-[13px] text-muted-foreground">{dict.xp.me.counter}</dt>
              </div>
            ) : null}
          </dl>
        ) : null}

        {/* In «Как видят другие» — as a guest sees them: only when open to everyone. */}
        {xp && catalog && (!p.preview || ownAchievements === "everyone") ? (
          <ProfileAchievements
            xp={xp}
            catalog={catalog}
            owner={p.self && !p.preview}
            visibility={p.self ? (p.privacy?.achievements ?? null) : null}
          />
        ) : null}

        <ProfileSections profile={p} username={username} />
      </div>

      {p.self ? (
        <>
          <PrivacySheet open={privacyOpen} onOpenChange={setPrivacyOpen} privacy={p.privacy} />
          <OnboardingDialog
            open={onboardingOpen}
            onOpenChange={setOnboardingOpen}
            initial={p.privacy}
          />
        </>
      ) : null}
      {friendsOpen ? (
        <ProfileFriendsSheet
          username={p.user.username ?? username}
          name={p.user.first_name ?? p.user.name ?? ""}
          onClose={() => setFriendsOpen(false)}
        />
      ) : null}
    </div>
  );
}

function ProfileSections({
  profile: p,
  username,
}: {
  profile: TravellerProfile;
  username: string;
}) {
  const dict = useT();
  const t = dict.social.profile;
  const available = TABS.filter((k) => p.sections[k]);
  const [tab, setTab] = useState<Tab | null>(null);
  const current = tab && available.includes(tab) ? tab : (available[0] ?? null);
  const save = useSavePrivacy();
  const lang = useLang();
  const owner = p.self;

  if (!current) {
    return (
      <p className="rounded-[16px] border border-dashed border-border bg-card px-5 py-6 text-[15px] text-muted-foreground">
        {(p.relation !== "friend" && p.friends_see_more !== false ? t.closed : t.closedAll).replace(
          "{name}",
          p.user.first_name ?? p.user.name ?? "",
        )}
      </p>
    );
  }

  const sectionVis = p.visibility?.[current] ?? null;
  // The chip shows the saved setting (before onboarding «Хочу поехать» works as «Только я»).
  const shownVis = p.privacy?.[current] ?? sectionVis;
  const cycleSection = () => {
    if (!shownVis) return;
    const next = VIS_ORDER[(VIS_ORDER.indexOf(shownVis) + 1) % VIS_ORDER.length]!;
    save.mutate(
      { [current]: next },
      {
        onSuccess: () =>
          toast(dict.social.visibilityToast.replace("{who}", dict.social.visibilityWho[next])),
        onError: (e) => toast.error(socialErrorMessage(e, lang)),
      },
    );
  };

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Segmented
          label={t.tabs.completed}
          value={current}
          options={available.map((k) => ({
            key: k,
            label: t.tabs[k],
            count: p.sections[k]?.total ?? null,
          }))}
          onChange={setTab}
          className="min-w-0 flex-1"
        />
        {owner && sectionVis ? (
          <VisibilityChip
            value={shownVis ?? sectionVis}
            onClick={cycleSection}
            disabled={save.isPending}
            testId="section-visibility"
          />
        ) : null}
      </div>
      {current === "wishlist" && owner ? (
        <p className="text-[14px] text-muted-foreground">{t.wishHint}</p>
      ) : null}
      <SectionList key={current} profile={p} username={username} tab={current} />
    </section>
  );
}

function SectionList({
  profile: p,
  username,
  tab,
}: {
  profile: TravellerProfile;
  username: string;
  tab: Tab;
}) {
  const lang = useLang();
  const t = useT().social.profile;
  const section = p.sections[tab]!;
  const [more, setMore] = useState(false);
  const extra = useTravellerSection<CompletedItem | WishItem | UpcomingItem | ReviewItem>(
    username,
    tab,
    lang,
    more,
    "20",
  );
  const items = useMemo(
    () => [
      ...(section.items as (CompletedItem | WishItem | UpcomingItem | ReviewItem)[]),
      ...(extra.data?.pages.flatMap((pg) => pg?.items ?? []) ?? []),
    ],
    [section.items, extra.data],
  );
  // A guest cannot page (get_traveller_section is for the signed-in); the preview shows
  // a guest's first page only.
  const canPage = p.relation !== "anon" && !p.preview;
  const hasMore = canPage && (more ? !!extra.hasNextPage : section.more);

  if (items.length === 0) {
    return (
      <p className="rounded-[16px] border border-dashed border-border bg-card px-5 py-6 text-[15px] text-muted-foreground">
        {t.empty[tab]}
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-col gap-3" data-testid={`profile-section-${tab}`}>
        {items.map((item, i) => (
          <li key={`${tab}-${i}`}>
            {tab === "completed" ? (
              <CompletedRow profile={p} username={username} item={item as CompletedItem} />
            ) : tab === "wishlist" ? (
              <WishRow profile={p} username={username} item={item as WishItem} />
            ) : tab === "upcoming" ? (
              <UpcomingRow profile={p} username={username} item={item as UpcomingItem} />
            ) : (
              <ReviewRow item={item as ReviewItem} />
            )}
          </li>
        ))}
      </ul>
      {hasMore ? (
        <button
          type="button"
          className={cn(secondaryBtn, "self-center")}
          disabled={extra.isFetching}
          onClick={() => (more ? void extra.fetchNextPage() : setMore(true))}
        >
          {t.showMore}
        </button>
      ) : null}
    </div>
  );
}

/** The owner's chip on a tour: the section's setting, stricter ones, «hidden». */
function ItemChip({
  profile: p,
  username,
  kind,
  item,
}: {
  profile: TravellerProfile;
  username: string;
  kind: "completed" | "upcoming";
  item: CompletedItem | UpcomingItem;
}) {
  const lang = useLang();
  const dict = useT();
  const set = useSetItemVisibility(username);
  const section = p.visibility?.[kind] ?? "friends";
  const current = item.visibility ?? section;
  return (
    <VisibilityChip
      value={current}
      disabled={set.isPending}
      onClick={() => {
        const next = nextItemVisibility(section, current);
        const shown = next ?? section;
        set.mutate(
          { kind, refId: item.ref_id, visibility: next },
          {
            onSuccess: () =>
              toast(dict.social.visibilityToast.replace("{who}", dict.social.visibilityWho[shown])),
            onError: (e) => toast.error(socialErrorMessage(e, lang)),
          },
        );
      }}
    />
  );
}

const placeLine = (parts: (string | null | undefined)[]) => parts.filter(Boolean).join(" · ");

function CompletedRow({
  profile: p,
  username,
  item,
}: {
  profile: TravellerProfile;
  username: string;
  item: CompletedItem;
}) {
  const lang = useLang();
  const dict = useT();
  const t = dict.social.profile;
  return (
    <TourRow
      tour={item.tour}
      muted={!!item.hidden}
      meta={placeLine([item.tour.region, monthLabel(item.month, lang)])}
      aside={
        p.self ? <ItemChip profile={p} username={username} kind="completed" item={item} /> : null
      }
    >
      {item.reviewed ? (
        <span className="inline-flex items-center gap-1 text-[13px] font-semibold text-success">
          <Star className="h-3.5 w-3.5 fill-current" aria-hidden />
          {t.reviewLeft}
        </span>
      ) : p.self ? (
        <Link
          to={accountPath(lang, "completed")}
          className="text-[13px] font-semibold text-primary hover:underline"
        >
          {dict.reviews.leave}
        </Link>
      ) : null}
      {item.hidden ? (
        <span className="text-[13px] text-muted-foreground" title={t.hiddenHint}>
          {t.hiddenHint}
        </span>
      ) : null}
    </TourRow>
  );
}

function WishRow({
  profile: p,
  username,
  item,
}: {
  profile: TravellerProfile;
  username: string;
  item: WishItem;
}) {
  const lang = useLang();
  const dict = useT();
  const t = dict.social.profile;
  const goWith = useToggleGoWith(username);
  const action = useTripAction();
  const [creating, setCreating] = useState(false);
  const fail = (e: unknown) => toast.error(socialErrorMessage(e, lang));
  const tripTour: TripTour = {
    id: item.tour.id,
    title: item.tour.title,
    min_participants: item.tour.min_participants,
    max_participants: item.tour.max_participants,
  };

  let actionNode: React.ReactNode = null;
  if (p.self) {
    actionNode = item.owner_trip ? (
      <Link
        to={routeTo(lang, "/trips/$code")}
        params={{ code: item.owner_trip.code }}
        className={cn(smallBtn, "bg-secondary text-primary hover:bg-secondary/70")}
      >
        {dict.social.feed.openTrip}
      </Link>
    ) : (
      <button
        type="button"
        className={cn(smallBtn, "bg-secondary text-primary hover:bg-secondary/70")}
        onClick={() => setCreating(true)}
      >
        {dict.social.match.collect}
      </button>
    );
  } else if (p.relation === "friend") {
    if (item.owner_trip) {
      const st = item.owner_trip.viewer_status;
      actionNode =
        st === "joined" || st === "requested" ? (
          <Link
            to={routeTo(lang, "/trips/$code")}
            params={{ code: item.owner_trip.code }}
            className={cn(smallBtn, "bg-secondary text-primary hover:bg-secondary/70")}
          >
            {st === "joined" ? t.youAreIn : t.wantSent}
          </Link>
        ) : (
          <button
            type="button"
            className={cn(smallBtn, "bg-primary text-primary-foreground hover:bg-primary/90")}
            disabled={action.isPending}
            onClick={() =>
              action.mutate({ kind: "join", code: item.owner_trip!.code }, { onError: fail })
            }
          >
            {t.joinTrip}
          </button>
        );
    } else if (item.my_trip) {
      const st = item.my_trip.owner_status;
      actionNode =
        st === "joined" || st === "invited" ? (
          <Link
            to={routeTo(lang, "/trips/$code")}
            params={{ code: item.my_trip.code }}
            className={cn(smallBtn, "bg-secondary text-primary hover:bg-secondary/70")}
          >
            {dict.social.feed.openTrip}
          </Link>
        ) : (
          <button
            type="button"
            className={cn(smallBtn, "bg-primary text-primary-foreground hover:bg-primary/90")}
            disabled={action.isPending}
            onClick={() =>
              action.mutate(
                { kind: "invite", tripId: item.my_trip!.id, userIds: [p.user.id] },
                { onSuccess: () => toast.success(dict.social.trips.inviteDone), onError: fail },
              )
            }
          >
            {t.inviteToTrip}
          </button>
        );
    } else {
      actionNode = (
        <button
          type="button"
          aria-pressed={item.go_with}
          data-testid="go-with"
          className={cn(
            smallBtn,
            item.go_with
              ? "border border-border bg-card text-foreground hover:bg-secondary"
              : "bg-primary text-primary-foreground hover:bg-primary/90",
          )}
          disabled={goWith.isPending}
          onClick={() =>
            goWith.mutate({ owner: p.user.id, tourId: item.tour.id }, { onError: fail })
          }
        >
          {item.go_with ? `✓ ${t.goingTogether}` : t.goWith}
        </button>
      );
    }
  }

  return (
    <>
      <TourRow tour={item.tour} meta={item.tour.region}>
        {item.friends.length ? (
          <span className="flex items-center gap-2 text-[13px] text-muted-foreground">
            <AvatarStack people={item.friends} />
            <FriendsWantText people={item.friends} total={item.friends_total} />
          </span>
        ) : null}
        {item.going_with?.length ? (
          <span className="text-[13px] font-semibold text-primary">
            {t.goingWithYou.replace(
              "{names}",
              namesLine(item.going_with, item.going_with.length, dict.social),
            )}
          </span>
        ) : null}
        {actionNode}
      </TourRow>
      {creating ? (
        <Suspense fallback={null}>
          <CreateTripSheet tour={tripTour} open={creating} onOpenChange={setCreating} />
        </Suspense>
      ) : null}
    </>
  );
}

function dayLabel(date: string | null, month: string, lang: SiteLang) {
  if (!date) return monthLabel(month, lang);
  return formatDate(lang, parseISODate(date), { day: "numeric", month: "long" });
}

function UpcomingRow({
  profile: p,
  username,
  item,
}: {
  profile: TravellerProfile;
  username: string;
  item: UpcomingItem;
}) {
  const lang = useLang();
  const dict = useT();
  const t = dict.social.profile;
  const action = useTripAction();
  const fail = (e: unknown) => toast.error(socialErrorMessage(e, lang));
  const status =
    t.status[item.status as keyof typeof t.status] ??
    dict.social.trips.status[item.status as "accepted"];
  const trip = item.trip;

  let actionNode: React.ReactNode = null;
  if (p.self) {
    actionNode = trip?.code ? (
      <Link
        to={routeTo(lang, "/trips/$code")}
        params={{ code: trip.code }}
        className={cn(smallBtn, "bg-secondary text-primary hover:bg-secondary/70")}
      >
        {dict.social.feed.openTrip}
      </Link>
    ) : item.src === "booking" && canGoTogether(item.tour, item.people ?? 1) ? (
      <button
        type="button"
        className={cn(smallBtn, "bg-secondary text-primary hover:bg-secondary/70")}
        disabled={action.isPending}
        onClick={() =>
          action.mutate(
            {
              kind: "create",
              tourId: item.tour.id,
              date: null,
              seats: null,
              note: null,
              fromBooking: item.ref_id,
            },
            {
              onSuccess: (r) => {
                const code = (r as { code?: string } | null)?.code;
                if (code)
                  window.location.assign(routeTo(lang, "/trips/$code").replace("$code", code));
              },
              onError: fail,
            },
          )
        }
      >
        {dict.social.trips.fromBooking}
      </button>
    ) : null;
  } else if (p.relation === "friend") {
    const st = trip?.viewer_status;
    actionNode =
      st === "joined" && trip?.code ? (
        <Link
          to={routeTo(lang, "/trips/$code")}
          params={{ code: trip.code }}
          className={cn(smallBtn, "bg-secondary text-primary hover:bg-secondary/70")}
        >
          {t.youAreIn}
        </Link>
      ) : st === "requested" ? (
        <span className="text-[13px] font-semibold text-muted-foreground">{t.wantSent}</span>
      ) : (
        <button
          type="button"
          className={cn(smallBtn, "bg-primary text-primary-foreground hover:bg-primary/90")}
          disabled={action.isPending}
          data-testid="want-to-join"
          onClick={() =>
            action.mutate(
              { kind: "want", owner: p.user.id, src: item.src, refId: item.ref_id },
              {
                onSuccess: (r) => {
                  const res = r as { status?: string } | null;
                  toast.success(
                    res?.status === "joined"
                      ? dict.social.trips.joined
                      : dict.social.trips.requested,
                  );
                },
                onError: fail,
              },
            )
          }
        >
          {t.wantToJoin}
        </button>
      );
  }

  return (
    <TourRow
      tour={item.tour}
      muted={!!item.hidden}
      meta={placeLine([item.tour.region, dayLabel(item.date, item.month, lang)])}
      aside={
        p.self ? <ItemChip profile={p} username={username} kind="upcoming" item={item} /> : null
      }
    >
      <span className="rounded-full bg-secondary px-2.5 py-0.5 text-[12px] font-semibold text-primary">
        {status}
      </span>
      {trip ? (
        <span className="text-[13px] text-muted-foreground">
          {t.seatsLine
            .replace("{taken}", String(trip.taken))
            .replace("{seats}", String(trip.seats))}
        </span>
      ) : null}
      {actionNode}
    </TourRow>
  );
}

function ReviewRow({ item }: { item: ReviewItem }) {
  return (
    <TourRow
      tour={item.tour}
      meta={
        <span className="inline-flex items-center gap-1" aria-label={`${item.rating}/5`}>
          {Array.from({ length: 5 }, (_, i) => (
            <Star
              key={i}
              className={cn(
                "h-3.5 w-3.5",
                i < item.rating ? "fill-rating text-rating" : "text-border",
              )}
              aria-hidden
            />
          ))}
        </span>
      }
    >
      {item.text ? (
        <p className="line-clamp-3 flex items-start gap-1.5 text-[14px] text-foreground">
          <MessageSquareText
            className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground"
            aria-hidden
          />
          {item.text}
        </p>
      ) : null}
    </TourRow>
  );
}

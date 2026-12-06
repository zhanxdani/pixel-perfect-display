import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import {
  Check,
  Copy,
  MessageCircle,
  MoreHorizontal,
  QrCode,
  Search,
  Share2,
  ShieldBan,
  UserPlus,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { SectionTitle } from "@/components/account/EmptyState";
import { accountPath } from "@/components/account/paths";
import { EsimQr } from "@/components/esim/EsimQr";
import { ListSkeleton } from "@/components/Skeletons";
import { FeedItem } from "@/components/social/FeedList";
import { OnboardingDialog } from "@/components/social/PrivacyControls";
import { primaryBtn, secondaryBtn, smallBtn } from "@/components/social/ProfileActions";
import { OrganizerBadge, PersonAvatar, Segmented } from "@/components/social/SocialBits";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { routeTo, useLang, useT } from "@/i18n";
import { useAuth } from "@/lib/auth";
import {
  monthLabel,
  socialErrorMessage,
  firstName,
  useBlockedUsers,
  useFriendAction,
  useFriendRequests,
  useFriendSuggestions,
  useFriendsFeed,
  useMyFriends,
  useSearchTravellers,
  useSocialCounts,
  useTravellerProfile,
  type Person,
  type Relation,
} from "@/lib/social";
import { useFlag } from "@/lib/siteFlags";
import type { LeagueCode } from "@/lib/leagues";
import { useXpLeagues } from "@/lib/xp";
import { LeagueFrameIf } from "@/components/xp/LeagueFrameIf";
import { cn } from "@/lib/utils";
import { useFriendUnread } from "@/lib/friendChat";

type Tab = "feed" | "friends" | "blocked";

/**
 * /account/friends (docs/social.md): «Лента» and «Друзья» (requests,
 * suggestions, search, the list, my link and QR); «Заблокированные» in the
 * menu. Before the migration: nothing to show but the title.
 */
export function FriendsPage() {
  const dict = useT();
  const t = dict.social.friends;
  const lang = useLang();
  const navigate = useNavigate();
  const { tab } = useSearch({ strict: false }) as { tab?: Tab };
  const counts = useSocialCounts();
  const c = counts.data;
  // Requests waiting or nobody yet: «Друзья» first; otherwise the feed. Chosen
  // once: accepting the last request does not move the page to the feed.
  const [initial, setInitial] = useState<Tab | null>(null);
  useEffect(() => {
    if (c && initial === null) setInitial(c.friends === 0 || c.requests > 0 ? "friends" : "feed");
  }, [c, initial]);
  const current: Tab = tab ?? initial ?? "feed";
  const setTab = (next: Tab) =>
    void navigate({ to: accountPath(lang, "friends"), search: { tab: next }, replace: true });
  const [onboarding, setOnboarding] = useState(false);
  // Once a visit, prefilled with the person's own settings (not the defaults).
  const me = useTravellerProfile(c?.username ?? "", lang, { enabled: !!c && !c.onboarded }).data;
  const asked = useRef(false);
  useEffect(() => {
    if (!asked.current && c && !c.onboarded && c.username && me?.privacy) {
      asked.current = true;
      setOnboarding(true);
    }
  }, [c, me]);

  return (
    <div>
      <SectionTitle>{t.title}</SectionTitle>
      {counts.isPending ? (
        <div className="mt-8">
          <ListSkeleton count={2} />
        </div>
      ) : !c ? null : (
        <div className="mt-6 flex flex-col gap-6">
          <div className="flex items-center justify-between gap-3">
            <Segmented
              label={t.title}
              value={current === "blocked" ? "friends" : current}
              options={[
                { key: "feed", label: t.feedTab },
                { key: "friends", label: t.friendsTab, count: c.friends || null },
              ]}
              onChange={(k) => setTab(k)}
              className="min-w-0 flex-1"
            />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button type="button" aria-label={t.menu} className={cn(secondaryBtn, "w-11 px-0")}>
                  <MoreHorizontal className="h-5 w-5" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="rounded-[12px]">
                <DropdownMenuItem onSelect={() => setTab("blocked")}>
                  <ShieldBan className="h-4 w-4" />
                  {t.blocked}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          {!c.username ? <UsernameCard /> : null}
          {current === "feed" ? (
            <FeedTab lonely={c.friends === 0} />
          ) : current === "friends" ? (
            <FriendsTab />
          ) : (
            <BlockedTab onBack={() => setTab("friends")} />
          )}
        </div>
      )}
      <OnboardingDialog
        open={onboarding}
        onOpenChange={setOnboarding}
        initial={me?.privacy ?? null}
      />
    </div>
  );
}

function UsernameCard() {
  const lang = useLang();
  const t = useT().social;
  return (
    <section className="flex flex-col items-start gap-3 rounded-[16px] border border-border bg-card p-5 shadow-[var(--shadow-card)]">
      <h2 className="h3-display text-foreground">{t.profile.pickUsername.title}</h2>
      <p className="text-[15px] text-muted-foreground">{t.friends.usernameNeeded}</p>
      <Link
        to={accountPath(lang, "complete")}
        search={{ next: accountPath(lang, "friends") }}
        className={primaryBtn}
      >
        {t.profile.pickUsername.button}
      </Link>
    </section>
  );
}

function FeedTab({ lonely }: { lonely: boolean }) {
  const lang = useLang();
  const t = useT().social.feed;
  const feed = useFriendsFeed(lang);
  const items = feed.data?.pages.flatMap((p) => p?.items ?? []) ?? [];
  if (feed.isPending) return <ListSkeleton count={2} />;
  if (items.length === 0) {
    return (
      <>
        <p className="rounded-[16px] border border-dashed border-border bg-card px-5 py-6 text-[15px] text-muted-foreground">
          {t.empty}
        </p>
        {lonely ? <InviteCard /> : null}
      </>
    );
  }
  return (
    <div className="flex flex-col gap-3" data-testid="friends-feed">
      {items.map((e) => (
        <FeedItem key={e.id} event={e} />
      ))}
      {feed.hasNextPage ? (
        <button
          type="button"
          className={cn(secondaryBtn, "self-center")}
          disabled={feed.isFetchingNextPage}
          onClick={() => void feed.fetchNextPage()}
        >
          {t.showMore}
        </button>
      ) : null}
    </div>
  );
}

function FriendsTab() {
  const lang = useLang();
  const dict = useT();
  const t = dict.social.friends;
  const requests = useFriendRequests();
  const suggestions = useFriendSuggestions(lang);
  const friends = useMyFriends();
  const action = useFriendAction();
  const fail = (e: unknown) => toast.error(socialErrorMessage(e, lang));
  const incoming = requests.data?.incoming ?? [];
  const outgoing = requests.data?.outgoing ?? [];
  const list = friends.data ?? [];
  const suggest = suggestions.data ?? [];
  // The leagues of the friends, one request for the list (docs/xp.md).
  const leagues = useXpLeagues(list.map((p) => p.id));
  const lonely =
    !friends.isPending &&
    list.length === 0 &&
    incoming.length === 0 &&
    outgoing.length === 0 &&
    suggest.length === 0;

  return (
    <div className="flex flex-col gap-6">
      {incoming.length ? (
        <Block title={t.requests} testid="friend-requests">
          {incoming.map((p) => (
            <PersonRow
              key={p.id}
              person={p}
              sub={p.mutual ? t.mutual.replace("{n}", String(p.mutual)) : `@${p.username}`}
            >
              <button
                type="button"
                className={cn(smallBtn, "bg-primary text-primary-foreground hover:bg-primary/90")}
                disabled={action.isPending}
                onClick={() =>
                  action.mutate(
                    { kind: "accept", id: p.id },
                    {
                      onSuccess: () =>
                        toast.success(
                          dict.social.profile.acceptedToast.replace("{name}", p.first_name ?? ""),
                        ),
                      onError: fail,
                    },
                  )
                }
              >
                <Check className="h-4 w-4" />
                {t.accept}
              </button>
              <button
                type="button"
                aria-label={t.decline}
                className={cn(smallBtn, "w-9 px-0 text-muted-foreground hover:bg-secondary")}
                disabled={action.isPending}
                onClick={() => action.mutate({ kind: "decline", id: p.id }, { onError: fail })}
              >
                <X className="h-4 w-4" />
              </button>
            </PersonRow>
          ))}
        </Block>
      ) : null}

      <SearchBlock />

      {suggest.length ? (
        <Block title={t.suggestions}>
          {suggest.map((p) => (
            <PersonRow key={p.id} person={p} sub={`${p.tour.title}, ${monthLabel(p.month, lang)}`}>
              <AddButton id={p.id} relation="none" name={firstName(p)} />
            </PersonRow>
          ))}
        </Block>
      ) : null}

      {list.length ? (
        <Block title={`${t.list} · ${list.length}`} testid="friends-list">
          {list.map((p) => (
            <PersonRow key={p.id} person={p} sub={`@${p.username}`} link league={leagues[p.id]}>
              {p.username ? <WriteButton username={p.username} name={firstName(p)} /> : null}
            </PersonRow>
          ))}
        </Block>
      ) : null}

      {outgoing.length ? (
        <Block title={t.outgoing}>
          {outgoing.map((p) => (
            <PersonRow key={p.id} person={p} sub={`@${p.username}`} link>
              <button
                type="button"
                className={cn(smallBtn, "border border-border bg-card hover:bg-secondary")}
                disabled={action.isPending}
                onClick={() => action.mutate({ kind: "cancel", id: p.id }, { onError: fail })}
              >
                {t.cancel}
              </button>
            </PersonRow>
          ))}
        </Block>
      ) : null}

      {/* Nobody yet: a single invite card. Otherwise the link stays at hand. */}
      {lonely ? <InviteCard /> : <MyLinkCard />}
    </div>
  );
}

function Block({
  title,
  children,
  testid,
}: {
  title: string;
  children: React.ReactNode;
  testid?: string;
}) {
  return (
    <section className="flex flex-col gap-2" data-testid={testid}>
      <h2 className="px-1 text-[13px] font-semibold uppercase tracking-wide text-muted-foreground">
        {title}
      </h2>
      <ul className="divide-y divide-border overflow-hidden rounded-[16px] border border-border bg-card shadow-[var(--shadow-card)]">
        {children}
      </ul>
    </section>
  );
}

function PersonRow({
  person: p,
  sub,
  link = false,
  league,
  children,
}: {
  person: Person;
  sub?: string;
  link?: boolean;
  /** The league's frame (docs/xp.md): friends, with the flag «battle». */
  league?: LeagueCode | null | undefined;
  children?: React.ReactNode;
}) {
  const lang = useLang();
  const inner = (
    <>
      <LeagueFrameIf league={league} size={40}>
        <PersonAvatar person={p} />
      </LeagueFrameIf>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-semibold text-foreground">{p.name}</span>
        {sub || p.organizer ? (
          <span className="flex min-w-0 items-center gap-1.5">
            {sub ? <span className="truncate text-[13px] text-muted-foreground">{sub}</span> : null}
            {/* Under the name, not beside it: on a phone the name stays whole. */}
            <OrganizerBadge organizer={p.organizer} />
          </span>
        ) : null}
      </span>
    </>
  );
  return (
    <li className="flex min-h-16 items-center gap-3 px-4 py-2" data-testid={`person-${p.username}`}>
      {p.username ? (
        <Link
          to={routeTo(lang, "/u/$username")}
          params={{ username: p.username }}
          className={cn("flex min-w-0 flex-1 items-center gap-3", link && "hover:text-primary")}
        >
          {inner}
        </Link>
      ) : (
        <span className="flex min-w-0 flex-1 items-center gap-3">{inner}</span>
      )}
      {children ? <span className="flex shrink-0 items-center gap-1">{children}</span> : null}
    </li>
  );
}

/** «Написать» — the messages with a friend (docs/friend-chat.md), with their unread count. */
function WriteButton({ username, name }: { username: string; name: string }) {
  const lang = useLang();
  const t = useT().social.messages;
  const unread = useFriendUnread().data?.by_user[username] ?? 0;
  return (
    <Link
      to={accountPath(lang, "messages")}
      search={{ with: username }}
      aria-label={t.writeTo.replace("{name}", name)}
      data-testid="friend-write"
      className="relative inline-flex h-10 w-10 items-center justify-center rounded-full text-primary transition-colors duration-150 hover:bg-secondary"
    >
      <MessageCircle className="h-5 w-5" />
      {unread > 0 ? (
        <span className="absolute right-0.5 top-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-bold leading-none text-white">
          {unread}
        </span>
      ) : null}
    </Link>
  );
}

function AddButton({ id, relation, name }: { id: string; relation: Relation; name?: string }) {
  const lang = useLang();
  const dict = useT();
  const t = dict.social.friends;
  const action = useFriendAction();
  const [sent, setSent] = useState(false);
  if (relation === "friend")
    return <span className="text-[13px] font-semibold text-success">{t.isFriend}</span>;
  if (relation === "request_sent" || sent)
    return <span className="text-[13px] font-semibold text-muted-foreground">{t.sent}</span>;
  return (
    <button
      type="button"
      className={cn(smallBtn, "bg-primary text-primary-foreground hover:bg-primary/90")}
      disabled={action.isPending}
      data-testid="add-friend"
      onClick={() =>
        action.mutate(
          { kind: relation === "request_received" ? "accept" : "send", id },
          {
            onSuccess: (r) => {
              // «Принять», or a request that met theirs: now friends.
              if (relation === "request_received" || r?.status === "accepted") {
                toast.success(dict.social.profile.acceptedToast.replace("{name}", name ?? ""));
              } else {
                setSent(true);
                toast.success(dict.social.profile.requestSentToast);
              }
            },
            onError: (e) => toast.error(socialErrorMessage(e, lang)),
          },
        )
      }
    >
      <UserPlus className="h-4 w-4" />
      {relation === "request_received" ? t.accept : t.add}
    </button>
  );
}

function SearchBlock() {
  const t = useT().social.friends;
  const [q, setQ] = useState("");
  const [term, setTerm] = useState("");
  useEffect(() => {
    const id = window.setTimeout(() => setTerm(q), 300);
    return () => window.clearTimeout(id);
  }, [q]);
  const search = useSearchTravellers(term);
  const ready = term.trim().replace(/^@/, "").length >= 2;
  return (
    <section className="flex flex-col gap-2">
      <label
        htmlFor="friend-search"
        className="px-1 text-[13px] font-semibold uppercase tracking-wide text-muted-foreground"
      >
        {t.searchLabel}
      </label>
      <div className="relative">
        <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
        <input
          id="friend-search"
          type="search"
          value={q}
          autoComplete="off"
          placeholder={t.searchPlaceholder}
          onChange={(e) => setQ(e.target.value)}
          className="h-12 w-full rounded-[12px] border border-input bg-card pl-12 pr-4 text-[16px] text-foreground placeholder:text-muted-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20"
        />
      </div>
      {q.trim() && !ready ? (
        <p className="px-1 text-[14px] text-muted-foreground">{t.searchHint}</p>
      ) : null}
      {ready && search.data ? (
        search.data.length === 0 ? (
          <p className="px-1 text-[14px] text-muted-foreground">{t.nothingFound}</p>
        ) : (
          <ul
            className="divide-y divide-border overflow-hidden rounded-[16px] border border-border bg-card shadow-[var(--shadow-card)]"
            data-testid="friend-search-results"
          >
            {search.data.map((p) => (
              <PersonRow key={p.id} person={p} sub={`@${p.username}`}>
                <AddButton id={p.id} relation={p.relation} name={firstName(p)} />
              </PersonRow>
            ))}
          </ul>
        )
      ) : null}
    </section>
  );
}

/**
 * The invitation link (docs/xp.md, «Приглашения»): the profile with ?ref=1 —
 * it asks «Добавить в друзья?» like ?add=1 and remembers the inviter for the
 * friend's sign-up (src/lib/invite.ts).
 */
function useMyLink() {
  const lang = useLang();
  const { profile } = useAuth();
  if (!profile?.username || typeof window === "undefined") return null;
  return `${window.location.origin}${routeTo(lang, "/u/$username").replace("$username", profile.username)}?ref=1`;
}

function LinkActions({ link }: { link: string }) {
  const t = useT().social.friends;
  const [qr, setQr] = useState(false);
  const share = async () => {
    try {
      if (navigator.share) {
        await navigator.share({ url: link });
        return;
      }
      await navigator.clipboard.writeText(link);
      toast.success(t.linkCopied);
    } catch {
      // Closed.
    }
  };
  return (
    <div className="flex flex-col gap-3">
      <p className="break-all rounded-[12px] bg-secondary px-4 py-3 text-[14px] text-foreground">
        {link}
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={primaryBtn}
          onClick={() =>
            void navigator.clipboard
              .writeText(link)
              .then(() => toast.success(t.linkCopied))
              .catch(() => {})
          }
        >
          <Copy className="h-4 w-4" />
          {t.copyLink}
        </button>
        <button type="button" className={secondaryBtn} onClick={() => void share()}>
          <Share2 className="h-4 w-4" />
          {useT().social.profile.share}
        </button>
        <button
          type="button"
          className={secondaryBtn}
          aria-expanded={qr}
          onClick={() => setQr((v) => !v)}
        >
          <QrCode className="h-4 w-4" />
          {qr ? t.hideQr : t.showQr}
        </button>
      </div>
      {qr ? <EsimQr value={link} label={t.qrLabel} size={200} /> : null}
    </div>
  );
}

function InviteCard() {
  const t = useT().social.friends;
  const link = useMyLink();
  const xp = useFlag("battle");
  if (!link) return null;
  return (
    <section
      className="flex flex-col gap-4 rounded-[16px] border border-border bg-card p-5 shadow-[var(--shadow-card)] sm:p-6"
      data-testid="invite-card"
    >
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-secondary text-primary">
          <UserPlus className="h-5 w-5" />
        </span>
        <h2 className="h3-display text-foreground">{t.inviteTitle}</h2>
      </div>
      <p className="text-[15px] text-muted-foreground">{t.inviteText}</p>
      {xp ? (
        <p className="text-[15px] text-foreground" data-testid="invite-xp">
          {t.inviteXp}
        </p>
      ) : null}
      <LinkActions link={link} />
    </section>
  );
}

function MyLinkCard() {
  const t = useT().social.friends;
  const link = useMyLink();
  if (!link) return null;
  return (
    <section className="flex flex-col gap-3 rounded-[16px] border border-border bg-card p-5 shadow-[var(--shadow-card)]">
      <h2 className="text-[15px] font-semibold text-foreground">{t.myLink}</h2>
      <LinkActions link={link} />
    </section>
  );
}

function BlockedTab({ onBack }: { onBack: () => void }) {
  const lang = useLang();
  const t = useT().social.friends;
  const blocked = useBlockedUsers();
  const action = useFriendAction();
  return (
    <div className="flex flex-col gap-3">
      <button
        type="button"
        className="self-start text-[15px] font-semibold text-primary hover:underline"
        onClick={onBack}
      >
        ← {t.back}
      </button>
      <h2 className="h3-display text-foreground">{t.blocked}</h2>
      {blocked.isPending ? (
        <ListSkeleton count={1} />
      ) : (blocked.data ?? []).length === 0 ? (
        <p className="rounded-[16px] border border-dashed border-border bg-card px-5 py-6 text-[15px] text-muted-foreground">
          {t.blockedEmpty}
        </p>
      ) : (
        <ul className="divide-y divide-border overflow-hidden rounded-[16px] border border-border bg-card shadow-[var(--shadow-card)]">
          {(blocked.data ?? []).map((p) => (
            <li key={p.id} className="flex min-h-16 items-center gap-3 px-4 py-2">
              <PersonAvatar person={p} />
              <span className="min-w-0 flex-1 truncate text-[15px] font-semibold text-foreground">
                {p.name}
              </span>
              <button
                type="button"
                className={cn(smallBtn, "border border-border bg-card hover:bg-secondary")}
                disabled={action.isPending}
                onClick={() =>
                  action.mutate(
                    { kind: "unblock", id: p.id },
                    {
                      onSuccess: () => toast.success(t.unblocked),
                      onError: (e) => toast.error(socialErrorMessage(e, lang)),
                    },
                  )
                }
              >
                {t.unblock}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

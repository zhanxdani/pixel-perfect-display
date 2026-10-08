/**
 * Data shapes of contests (docs/contests.md): the read functions' JSON, the
 * admin functions' input and output, and the table rows. The database side:
 * supabase/migrations/20261008150000_cc_contests.sql.
 */
import type { Lang } from "@/types/i18n";

export type ContestStatus =
  "draft" | "announced" | "accepting" | "voting" | "judging" | "finished" | "cancelled";
export type ContestWinnerMode = "score" | "jury" | "manual";
export type ContestEntryStatus = "pending" | "approved" | "rejected" | "disqualified" | "withdrawn";
export type ContestCommentStatus = "published" | "pending" | "hidden";
/** get_contests(p_filter). */
export type ContestFilter = "active" | "upcoming" | "finished";
/** get_contest_entries(p_sort), get_contest_entry(p_sort). */
export type ContestSort = "random" | "popular" | "new";
export type ContestReportTarget = "entry" | "comment";
export type ContestReportReason = "spam" | "offensive" | "stolen_photo" | "fake_votes" | "other";
export type ContestEntryAction = "approve" | "reject" | "disqualify" | "restore" | "pin" | "unpin";
export type ContestCommentAction = "approve" | "hide" | "restore" | "delete";

/** Why the user cannot send an entry (an error code, docs/contests.md). */
export type ContestSubmitReason =
  | "auth_required"
  | "account_blocked"
  | "email_not_confirmed"
  | "contest_banned"
  | "contest_not_accepting"
  | "contest_entry_limit"
  | "contest_instagram_required";

/** A contest card: get_contests(), get_active_contest_banner(). Texts in the page language. */
export type ContestCard = {
  id: string;
  slug: string;
  status: ContestStatus;
  cover_url: string | null;
  title: string;
  short_description: string | null;
  /** The first line of the prizes. */
  prizes_summary: string | null;
  is_translated: boolean;
  announced_at: string | null;
  entries_open_at: string | null;
  entries_close_at: string | null;
  voting_open_at: string | null;
  voting_close_at: string | null;
  results_due_at: string | null;
  results_published_at: string | null;
  /** Approved entries. */
  entries_count: number;
  /** Authors of approved entries. */
  participants_count: number;
  is_demo: boolean;
};

/** get_contest_page() → contest: the card, the full texts and the settings people see. */
export type ContestDetails = ContestCard & {
  rules: string | null;
  prizes: string | null;
  original_language: Lang;
  content_language: Lang;
  require_instagram_handle: boolean;
  require_instagram_post: boolean;
  max_entries_per_user: number;
  min_photo_width: number;
  require_adult: boolean;
  premoderate_entries: boolean;
  min_voter_account_age_days: number;
  /** 0 = unlimited. */
  max_likes_per_user: number;
  show_counts_during_voting: boolean;
  like_weight: number;
  comment_weight: number;
  min_comment_length: number;
  jury_weight: number;
  winner_mode: ContestWinnerMode;
  prize_places: number;
  audience_award: boolean;
  comments_enabled: boolean;
  premoderate_comments: boolean;
  /** Entries are accepted now (status and window). */
  entries_open: boolean;
  /** Likes are accepted now (status and window). */
  voting_open: boolean;
  /** Counts are shown to everyone (else only to owners and admins). */
  counts_visible: boolean;
};

/**
 * An entry. The photo: photo_url (an external picture, demo content) or
 * photo_path in the contest-entries bucket — contestPhotoUrl() in
 * src/lib/contests.ts gives the URL either way.
 */
export type ContestEntry = {
  id: string;
  contest_id: string;
  photo_path: string | null;
  photo_url: string | null;
  photo_width: number;
  photo_height: number;
  title: string | null;
  story: string | null;
  location: { id: string; name: string; region_name: string | null } | null;
  /** https://www.instagram.com/p|reel/<code>/ — show with Instagram's click-to-load embed. */
  instagram_post_url: string | null;
  /** The author's Instagram handle when they sent the entry. */
  instagram_handle: string | null;
  author: { id: string; name: string | null; avatar_url: string | null };
  status: ContestEntryStatus;
  /** Only for the owner and admins. */
  rejection_reason: string | null;
  is_pinned: boolean;
  /** null while the contest hides counts (owners and admins always see them). */
  likes_count: number | null;
  counted_comments_count: number | null;
  score: number | null;
  /** Once results are published (admins: always). */
  jury_score: number | null;
  place: number | null;
  is_audience_award: boolean;
  liked_by_me: boolean;
  is_mine: boolean;
  created_at: string;
  approved_at: string | null;
};

/** get_contest_page() → me. */
export type ContestMe = {
  signed_in: boolean;
  can_submit: boolean;
  submit_reason: ContestSubmitReason | null;
  /** My entries in this contest, any status. */
  entries: ContestEntry[];
  /** null: unlimited (or not signed in). */
  likes_left: number | null;
  has_instagram: boolean;
  instagram_handle: string | null;
  banned_until: string | null;
};

/** get_contest_page(p_slug, p_lang); null when there is no such visible contest. */
export type ContestPage = {
  lang: Lang;
  contest: ContestDetails;
  /** Places, then the audience award; null until results are published. */
  winners: ContestEntry[] | null;
  me: ContestMe;
};

/** get_contest_entries(). */
export type ContestEntriesPage = { total: number; entries: ContestEntry[] };

/** get_contest_entry(); null when the entry cannot be seen. */
export type ContestEntryPage = {
  entry: ContestEntry;
  contest: ContestCard & {
    voting_open: boolean;
    comments_enabled: boolean;
    counts_visible: boolean;
  };
  prev_id: string | null;
  next_id: string | null;
};

export type ContestComment = {
  id: string;
  text: string;
  status: ContestCommentStatus;
  created_at: string;
  edited_at: string | null;
  author: { id: string; name: string | null; avatar_url: string | null };
  is_mine: boolean;
  /** The author, within 15 minutes. */
  can_edit: boolean;
};

/** get_entry_comments(); null when the entry cannot be seen. */
export type ContestCommentsPage = { total: number; comments: ContestComment[] };

/** get_my_contest_entries(). */
export type MyContestEntry = ContestEntry & {
  contest: {
    id: string;
    slug: string;
    status: ContestStatus;
    title: string;
    voting_close_at: string | null;
    results_published_at: string | null;
  };
};

/** toggle_contest_like(); likes_count is null while counts are hidden. */
export type ContestLikeResult = { liked: boolean; likes_count: number | null };

/* ---------------- Admin ---------------- */

type ContestTexts = {
  title: string;
  short_description?: string | null;
  rules?: string | null;
  prizes?: string | null;
};

/** admin_upsert_contest(p_data): no id — a new draft; keys left out keep their value. */
export type AdminContestInput = Partial<ContestTexts> & {
  id?: string;
  slug?: string;
  cover_url?: string | null;
  original_language?: Lang;
  announced_at?: string | null;
  entries_open_at?: string | null;
  entries_close_at?: string | null;
  voting_open_at?: string | null;
  voting_close_at?: string | null;
  results_due_at?: string | null;
  require_instagram_handle?: boolean;
  require_instagram_post?: boolean;
  max_entries_per_user?: number;
  min_photo_width?: number;
  require_adult?: boolean;
  premoderate_entries?: boolean;
  min_voter_account_age_days?: number;
  max_likes_per_user?: number;
  show_counts_during_voting?: boolean;
  like_weight?: number;
  comment_weight?: number;
  min_comment_length?: number;
  jury_weight?: number;
  winner_mode?: ContestWinnerMode;
  prize_places?: number;
  audience_award?: boolean;
  comments_enabled?: boolean;
  premoderate_comments?: boolean;
  /** Per language; an empty title removes the translation. */
  translations?: Partial<Record<Lang, ContestTexts>>;
};

/** admin_preview_results(), admin_publish_results(). */
export type AdminContestResults = {
  winner_mode: ContestWinnerMode;
  /** Places were set by hand (admin_set_places). */
  manual: boolean;
  results: {
    entry_id: string;
    place: number | null;
    is_audience_award: boolean;
    title: string | null;
    author_name: string | null;
    likes_count: number;
    counted_comments_count: number;
    jury_score: number | null;
    score: number;
  }[];
};

/** admin_set_places(p_places). */
export type AdminContestPlace = { entry_id: string; place: number };

/** admin_contest_suspicious(). */
export type AdminContestSuspicious = {
  /** More than 30% of an entry's likes from accounts younger than 7 days. */
  young_voters: { entry_id: string; votes: number; young_votes: number; share: number }[];
  /** 10+ likes for one entry within 10 minutes. */
  bursts: { entry_id: string; window_start: string; votes: number }[];
  /** 15+ likes from one person within a minute. */
  fast_voters: { user_id: string; name: string | null; window_start: string; likes: number }[];
  /** 5+ accounts created within the same hour, all liking the same entry. */
  clusters: { entry_id: string; created_hour: string; accounts: number; user_ids: string[] }[];
};

/** admin_contest_export(): one row per entry, for a CSV. */
export type AdminContestExportRow = {
  entry_id: string;
  status: ContestEntryStatus;
  title: string | null;
  author_id: string;
  author_name: string | null;
  email: string | null;
  instagram_handle: string | null;
  instagram_post_url: string | null;
  photo: string;
  location: string | null;
  likes_count: number;
  counted_comments_count: number;
  jury_score: number | null;
  score: number;
  place: number | null;
  is_audience_award: boolean;
  created_at: string;
};

/** A row of public.contest_events (admins read; the email step processes them). */
export type ContestEvent = {
  id: string;
  contest_id: string;
  /** The new status. */
  type: ContestStatus;
  payload: { from: ContestStatus; to: ContestStatus; by: string | null };
  created_at: string;
  processed_at: string | null;
};

/** A row of public.contest_reports. */
export type ContestReport = {
  id: string;
  target_type: ContestReportTarget;
  target_id: string;
  contest_id: string;
  reporter_id: string;
  reason: ContestReportReason;
  comment: string | null;
  status: "new" | "resolved";
  resolved_by: string | null;
  resolved_at: string | null;
  created_at: string;
};

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Lang } from "@/types/i18n";
import { supabase } from "@/integrations/supabase/client";
import { dictionary, type SiteLang } from "@/i18n";
import { dbErrorMessage } from "@/i18n/errors";
import { useAuth } from "@/lib/auth";
import type { MyBooking } from "@/lib/booking";
import { sortMedia, untypedSupabase } from "@/lib/tours";

const DAY = 24 * 60 * 60 * 1000;
/** Mirrors create_review(): a review may be left up to 60 days after completion. */
export const REVIEW_WINDOW_DAYS = 60;
/** Mirrors update_review(): a review may be edited for 7 days after publication. */
export const EDIT_WINDOW_DAYS = 7;

export const REVIEW_MIN = 20;
export const REVIEW_MAX = 2000;
export const REPLY_MAX = 1000;

export type ReportReason = "insult" | "spam" | "off_topic" | "other";

export type MyReview = {
  id: string;
  booking_id: string;
  rating: number;
  text: string | null;
  organizer_reply: string | null;
  status: string;
  created_at: string;
  tour: { title: string; slug: string; cover_url: string | null } | null;
};

export type PublicReview = {
  id: string;
  rating: number;
  text: string | null;
  organizer_reply: string | null;
  created_at: string;
  author_name: string | null;
  /** The language the review is written in (reviews are never translated). */
  language?: Lang;
};

export function canReview(b: MyBooking, reviewed: Set<string> | undefined) {
  if (b.status !== "completed" || !reviewed || reviewed.has(b.id)) return false;
  const completedAt = new Date(b.status_changed_at ?? b.created_at).getTime();
  return Date.now() - completedAt <= REVIEW_WINDOW_DAYS * DAY;
}

export function canEditReview(r: { created_at: string }) {
  return Date.now() - new Date(r.created_at).getTime() <= EDIT_WINDOW_DAYS * DAY;
}

export function useMyReviews() {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: ["reviews", uid, "mine"],
    enabled: !!uid,
    queryFn: async (): Promise<MyReview[]> => {
      const { data, error } = await supabase
        .from("reviews")
        .select(
          "id, booking_id, rating, text, organizer_reply, status, created_at, tours(title, slug, tour_media(url, is_cover, sort_order))",
        )
        .eq("tourist_id", uid!)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data.map((r) => ({
        id: r.id,
        booking_id: r.booking_id,
        rating: r.rating,
        text: r.text,
        organizer_reply: r.organizer_reply,
        status: r.status,
        created_at: r.created_at,
        tour: r.tours
          ? {
              title: r.tours.title,
              slug: r.tours.slug,
              cover_url: sortMedia(r.tours.tour_media)[0]?.url ?? null,
            }
          : null,
      }));
    },
  });
}

/** A tour's published reviews, newest first (the page shows up to 100). */
export async function fetchTourReviews(tourId: string): Promise<PublicReview[]> {
  const { data, error } = await supabase.rpc("tour_reviews", { _tour_id: tourId, _limit: 100 });
  if (error) throw error;
  return (data ?? []) as PublicReview[];
}

/**
 * The same reviews by the tour's slug (tour_reviews_by_slug): the tour page's
 * loader reads them together with the tour instead of after it (docs/seo.md,
 * «Ответ сервера»). Throws before the migration — then the loader reads them by id.
 */
export async function fetchTourReviewsBySlug(slug: string): Promise<PublicReview[]> {
  const { data, error } = await untypedSupabase.rpc("tour_reviews_by_slug", {
    _slug: slug,
    _limit: 100,
  });
  if (error) throw error;
  return (data ?? []) as PublicReview[];
}

/**
 * For the tour pages' loaders: the reviews read by slug together with the tour
 * (`bySlug`); when that failed, by the tour's id now. undefined — the page reads them.
 */
export async function tourPageReviews(
  bySlug: PublicReview[] | undefined,
  tourId: string | undefined,
): Promise<PublicReview[] | undefined> {
  if (bySlug) return bySlug;
  if (!tourId) return undefined;
  return fetchTourReviews(tourId).catch(() => undefined);
}

/** initial: the route loader's copy (read on the server), so reviews are in the page's HTML. */
export function useTourReviews(tourId: string | undefined, initial?: PublicReview[] | undefined) {
  return useQuery({
    queryKey: ["tour-reviews", tourId],
    enabled: !!tourId,
    queryFn: () => fetchTourReviews(tourId!),
    ...(initial ? { initialData: initial } : {}),
  });
}

/** Review ids the signed-in user has already reported. */
export function useMyReportedReviewIds() {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: ["reviews", uid, "reported"],
    enabled: !!uid,
    queryFn: async () => {
      const { data, error } = await supabase.from("review_reports").select("review_id");
      if (error) throw error;
      return new Set(data.map((r) => r.review_id));
    },
  });
}

function useInvalidateReviews() {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ["reviews", uid] });
    void qc.invalidateQueries({ queryKey: ["bookings", uid] });
    void qc.invalidateQueries({ queryKey: ["organizer", uid] });
    void qc.invalidateQueries({ queryKey: ["tour-reviews"] });
    void qc.invalidateQueries({ queryKey: ["catalog"] });
    // A group trip's «Оставить отзыв» (docs/social.md).
    void qc.invalidateQueries({ queryKey: ["social", uid] });
  };
}

export function useCreateReview() {
  const invalidate = useInvalidateReviews();
  return useMutation({
    mutationFn: async (input: { bookingId: string; rating: number; text: string }) => {
      const { error } = await supabase.rpc("create_review", {
        booking_id: input.bookingId,
        rating: input.rating,
        text: input.text,
      });
      if (error) throw error;
    },
    onSettled: invalidate,
  });
}

export function useUpdateReview() {
  const invalidate = useInvalidateReviews();
  return useMutation({
    mutationFn: async (input: { reviewId: string; rating: number; text: string }) => {
      const { error } = await supabase.rpc("update_review", {
        review_id: input.reviewId,
        rating: input.rating,
        text: input.text,
      });
      if (error) throw error;
    },
    onSettled: invalidate,
  });
}

export function useReplyToReview() {
  const invalidate = useInvalidateReviews();
  return useMutation({
    mutationFn: async (input: { reviewId: string; reply: string }) => {
      const { error } = await supabase.rpc("reply_to_review", {
        review_id: input.reviewId,
        reply: input.reply,
      });
      if (error) throw error;
    },
    onSettled: invalidate,
  });
}

export function useReportReview() {
  const invalidate = useInvalidateReviews();
  return useMutation({
    mutationFn: async (input: { reviewId: string; reason: ReportReason; comment: string }) => {
      const { error } = await supabase.rpc("report_review", {
        _review_id: input.reviewId,
        _reason: input.reason,
        ...(input.comment.trim() ? { _comment: input.comment.trim() } : {}),
      });
      if (error) throw error;
    },
    onSettled: invalidate,
  });
}

/** Review functions raise errors with a machine-readable `hint`. */
export function reviewErrorMessage(error: unknown, lang: SiteLang = "ru"): string {
  const t = dictionary(lang);
  return dbErrorMessage(error, lang, t.reviews.errors, t.auth.errors.generic);
}

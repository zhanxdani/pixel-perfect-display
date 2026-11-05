import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Dict } from "@/i18n";
import { useAuth } from "@/lib/auth";
import { featuredKey } from "@/lib/featured";
import { untypedSupabase } from "@/lib/tours";

/*
 * 👍 on tours (docs/top-picks.md, «👍 и Популярное»): a signed-in person marks
 * a tour once, a second tap takes it back. Only the total is public. The
 * marks feed «Популярное» (get_featured, get_home_feed).
 */

export type TourLikeState = {
  likes: number;
  /** The person marked it. */
  liked: boolean;
  /** The person's own tour: it cannot be marked. */
  own: boolean;
};

const likeKey = (uid: string | null, tourId: string) => ["tour-like", uid, tourId] as const;

/** The tour page's button: the state, and set_tour_like with the count updated at once. */
export function useTourLike(tourId: string) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  const qc = useQueryClient();
  const key = likeKey(uid, tourId);

  const state = useQuery({
    queryKey: key,
    enabled: !!tourId,
    staleTime: 30_000,
    queryFn: async (): Promise<TourLikeState> => {
      const { data, error } = await untypedSupabase.rpc("tour_like_state", { p_tour_id: tourId });
      if (error) throw error;
      const r = (data ?? {}) as Partial<TourLikeState>;
      return { likes: r.likes ?? 0, liked: !!r.liked, own: !!r.own };
    },
  });

  const toggle = useMutation({
    mutationFn: async (on: boolean): Promise<{ liked: boolean; likes: number }> => {
      const { data, error } = await untypedSupabase.rpc("set_tour_like", {
        p_tour_id: tourId,
        p_on: on,
      });
      if (error) throw error;
      return data as { liked: boolean; likes: number };
    },
    onMutate: async (on) => {
      await qc.cancelQueries({ queryKey: key });
      const before = qc.getQueryData<TourLikeState>(key);
      if (before && before.liked !== on) {
        qc.setQueryData<TourLikeState>(key, {
          ...before,
          liked: on,
          likes: Math.max(0, before.likes + (on ? 1 : -1)),
        });
      }
      return { before };
    },
    onError: (_e, _on, ctx) => {
      if (ctx?.before) qc.setQueryData(key, ctx.before);
    },
    onSuccess: (r) =>
      qc.setQueryData<TourLikeState>(key, (s) => ({
        own: s?.own ?? false,
        liked: r.liked,
        likes: r.likes,
      })),
    // The cards' counts and «Популярное».
    onSettled: () => void qc.invalidateQueries({ queryKey: featuredKey }),
  });

  return { state, toggle };
}

/** set_tour_like's errors by their hint. */
export function likeErrorMessage(error: unknown, dict: Dict): string {
  const hint = (error as { hint?: string } | null)?.hint ?? "";
  const t = dict.likes;
  if (hint === "auth_required") return t.signInTitle;
  if (hint === "own_tour") return t.own;
  if (hint === "not_found") return t.notFound;
  return dict.auth.errors.generic;
}

import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/lib/auth";
import { rpc } from "@/lib/rpc";

/**
 * Comparing versions of a tour on moderation (docs/moderators.md, «Что
 * изменилось»): staff_tour_diff() answers the version moderation accepted last
 * and the tour as it is now; the comparison is made here.
 */

export type DiffDay = { title: string | null; description: string | null };

export type DiffTranslation = {
  title: string | null;
  short_description: string | null;
  description: string | null;
  requirements: string | null;
  included: string[] | null;
  not_included: string[] | null;
  what_to_bring: string[] | null;
  program: DiffDay[] | null;
};

/** _tour_review_snapshot() of supabase/migrations/20261201140000_cc_tour_review_snapshots.sql. */
export type TourSnapshot = {
  title: string | null;
  short_description: string | null;
  description: string | null;
  kind: string[] | null;
  places: string[] | null;
  world: {
    stops: { country: string | null; city: string | null; nights: number | null }[] | null;
    activities: string[] | null;
    custom_activities: string[] | null;
    includes_flight: boolean | null;
    includes_transfer: boolean | null;
    includes_insurance: boolean | null;
    hotel_stars: number | null;
    meal_plan: string | null;
  } | null;
  photos: string[] | null;
  price_kgs: number | null;
  details: {
    format: string | null;
    difficulty: string | null;
    duration_hours: number | null;
    min_participants: number | null;
    max_participants: number | null;
    min_age: number | null;
    start_point: string | null;
    end_point: string | null;
    requirements: string | null;
  } | null;
  program: DiffDay[] | null;
  lists: {
    included: string[] | null;
    not_included: string[] | null;
    what_to_bring: string[] | null;
  } | null;
  translations: Record<string, DiffTranslation> | null;
};

export type TourDiffAnswer = {
  base_at: string | null;
  base: TourSnapshot | null;
  current: TourSnapshot | null;
};

export function useTourDiff(tourId: string, enabled: boolean) {
  const uid = useAuth().user?.id ?? null;
  return useQuery({
    queryKey: ["admin", uid, "tour-diff", tourId],
    enabled: enabled && !!uid,
    queryFn: () => rpc<TourDiffAnswer>("staff_tour_diff", { p_tour_id: tourId }),
  });
}

/** One piece of a comparison: kept, added or removed. */
export type Piece<T> = { kind: "same" | "added" | "removed"; value: T };

/**
 * The longest common subsequence of two sequences, as pieces in reading
 * order (removed before added at the same place). Above `limit` cells of the
 * table, everything old is removed and everything new added.
 */
export function diffSequence<T>(
  before: readonly T[],
  after: readonly T[],
  equal: (a: T, b: T) => boolean = Object.is,
  limit = 4_000_000,
): Piece<T>[] {
  const n = before.length;
  const m = after.length;
  // Common start and end are cheap and keep the table small.
  let start = 0;
  while (start < n && start < m && equal(before[start]!, after[start]!)) start++;
  let end = 0;
  while (end < n - start && end < m - start && equal(before[n - 1 - end]!, after[m - 1 - end]!)) {
    end++;
  }
  const head: Piece<T>[] = before.slice(0, start).map((value) => ({ kind: "same", value }));
  const tail: Piece<T>[] = before.slice(n - end).map((value) => ({ kind: "same", value }));
  const a = before.slice(start, n - end);
  const b = after.slice(start, m - end);
  const rows = a.length;
  const cols = b.length;
  const middle: Piece<T>[] = [];
  if ((rows + 1) * (cols + 1) > limit) {
    for (const value of a) middle.push({ kind: "removed", value });
    for (const value of b) middle.push({ kind: "added", value });
    return [...head, ...middle, ...tail];
  }
  // lengths[i][j]: the LCS of a[i..] and b[j..].
  const width = cols + 1;
  const lengths = new Uint32Array((rows + 1) * width);
  for (let i = rows - 1; i >= 0; i--) {
    for (let j = cols - 1; j >= 0; j--) {
      lengths[i * width + j] = equal(a[i]!, b[j]!)
        ? lengths[(i + 1) * width + j + 1]! + 1
        : Math.max(lengths[(i + 1) * width + j]!, lengths[i * width + j + 1]!);
    }
  }
  let i = 0;
  let j = 0;
  while (i < rows && j < cols) {
    if (equal(a[i]!, b[j]!)) {
      middle.push({ kind: "same", value: a[i]! });
      i++;
      j++;
    } else if (lengths[(i + 1) * width + j]! >= lengths[i * width + j + 1]!) {
      middle.push({ kind: "removed", value: a[i]! });
      i++;
    } else {
      middle.push({ kind: "added", value: b[j]! });
      j++;
    }
  }
  for (; i < rows; i++) middle.push({ kind: "removed", value: a[i]! });
  for (; j < cols; j++) middle.push({ kind: "added", value: b[j]! });
  return [...head, ...middle, ...tail];
}

/** Words and the spaces between them; the spaces belong to the text around them. */
function tokens(text: string): string[] {
  return text.match(/\s+|[^\s]+/g) ?? [];
}

/**
 * Word by word: runs of kept, added and removed text. A space between two
 * changed words goes with the change, so «старый текст» → «новый текст» reads
 * as one removed and one added run.
 */
export function diffWords(before: string | null, after: string | null): Piece<string>[] {
  const pieces = diffSequence(tokens(before ?? ""), tokens(after ?? ""));
  // A kept space between two changes joins them.
  for (let k = 1; k < pieces.length - 1; k++) {
    const p = pieces[k]!;
    if (p.kind === "same" && /^\s+$/.test(p.value)) {
      const prev = pieces[k - 1]!.kind;
      const next = pieces[k + 1]!.kind;
      if (prev !== "same" && next !== "same") {
        pieces.splice(k, 1, { kind: "removed", value: p.value }, { kind: "added", value: p.value });
        k++;
      }
    }
  }
  // Removed text first, then added: within a change, «было» reads before «стало».
  const out: Piece<string>[] = [];
  let removed = "";
  let added = "";
  const flush = () => {
    if (removed) out.push({ kind: "removed", value: removed });
    if (added) out.push({ kind: "added", value: added });
    removed = "";
    added = "";
  };
  for (const p of pieces) {
    if (p.kind === "removed") removed += p.value;
    else if (p.kind === "added") added += p.value;
    else {
      flush();
      const last = out[out.length - 1];
      if (last?.kind === "same") last.value += p.value;
      else out.push({ kind: "same", value: p.value });
    }
  }
  flush();
  return out;
}

/** Items of a list: kept, added and removed, in the order of the new list. */
export const diffItems = (before: readonly string[] | null, after: readonly string[] | null) =>
  diffSequence(before ?? [], after ?? []);

/** Two values of the snapshot are the same (key order does not matter). */
export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a == null || b == null) return (a ?? null) === (b ?? null);
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((x, k) => sameValue(x, b[k]));
  }
  if (typeof a === "object" && typeof b === "object") {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const k of keys) {
      if (!sameValue((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k])) {
        return false;
      }
    }
    return true;
  }
  return false;
}

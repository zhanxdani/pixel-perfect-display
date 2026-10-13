/**
 * Live data on the home page (docs/living-home.md, «Живые обновления»).
 *
 * LIVE_MODE
 *   'realtime' — an open page subscribes to changes of categories and the hero
 *                background (Supabase Realtime) and refetches get_hero_data.
 *                Each open page holds one realtime connection; the plan allows
 *                500 at peak.
 *   'focus'    — no realtime: refetch when the tab comes back into focus.
 *                Switch to it if traffic grows past the plan.
 * ORNAMENT_ENABLED — the decorative ornament of the next sessions' home page.
 */
export type LiveMode = "realtime" | "focus";

export const LIVE_MODE: LiveMode = "realtime";

export const ORNAMENT_ENABLED = true;

/** Changes that come together cause one refetch. */
export const LIVE_REFETCH_DEBOUNCE_MS = 500;

/** No client cache keeps categories or hero data longer than this. */
export const LIVE_MAX_AGE_MS = 60_000;

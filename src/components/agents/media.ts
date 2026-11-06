/**
 * The video of the 18 agents building this site (docs/agents-demo.md):
 * static files in public/media/agents, rendered by
 * scripts/render-agents-video.mjs. Laptops get the wide cut, phones and
 * portrait windows the 9:16 reel.
 */
export const AGENTS_VIDEO = {
  wide: { src: "/media/agents/ai-agents-16x9.mp4", poster: "/media/agents/ai-agents-16x9.jpg" },
  tall: { src: "/media/agents/ai-agents-9x16.mp4", poster: "/media/agents/ai-agents-9x16.jpg" },
} as const;

/** Phones and portrait windows: the reel. */
export const PORTRAIT_QUERY = "(orientation: portrait)";

/** The author's profile, behind «Zhantai Dan» in the footer. */
export const AUTHOR_GITHUB = "https://github.com/zhanxdani";

/**
 * The site's modules an e2e spec calls inside the page (e2e/README.md,
 * «Собранный сайт»). Under vite dev a spec could import a file by its path; the
 * built site the specs run on has no paths, so the modules they need are named
 * here and reached as `window.tourriconModules["lib/images"]()`. The root route
 * sets the property only where import.meta.env.DEV is true: a production build
 * carries neither this list nor the property.
 */
export const DEV_MODULES = {
  "lib/analytics": () => import("./analytics"),
  "lib/catalog": () => import("./catalog"),
  "lib/images": () => import("./images"),
  "lib/xpImage": () => import("./xpImage"),
} as const;

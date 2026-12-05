import { createFileRoute, notFound } from "@tanstack/react-router";
import { XpShowcase } from "@/components/xp/XpShowcase";
import { noindex } from "@/lib/seo";

// The showcase of the league and achievement components (docs/xp-components.md),
// for `vite dev` and the e2e stand only: a production build answers 404 and
// leaves the showcase out of the bundle.
export const Route = createFileRoute("/dev/xp")({
  beforeLoad: () => {
    if (!import.meta.env.DEV) throw notFound();
  },
  head: () => ({ meta: [{ title: "Лиги и достижения — витрина" }, noindex()] }),
  component: import.meta.env.DEV ? XpShowcase : () => null,
});

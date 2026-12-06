import { createFileRoute, notFound } from "@tanstack/react-router";
import { XpShareShowcase } from "@/components/xp/XpShareShowcase";

// The pictures «поделиться» and the «Поделиться» window on the dev server
// only (docs/xp-share.md, e2e/xp-share.spec.ts). A production build answers
// 404 and drops the page's code.
export const Route = createFileRoute("/dev/xp-share")({
  beforeLoad: () => {
    if (!import.meta.env.DEV) throw notFound();
  },
  head: () => ({ meta: [{ title: "XP share" }, { name: "robots", content: "noindex" }] }),
  component: import.meta.env.DEV ? XpShareShowcase : () => null,
});

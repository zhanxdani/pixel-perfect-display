import { createFileRoute } from "@tanstack/react-router";
import { BattleSeasonsAdmin } from "@/components/admin/BattleSeasonsAdmin";
import { staffHead } from "@/lib/seo";

// «Батл областей»: the seasons and their results (docs/battle.md).
export const Route = createFileRoute("/admin/xp/seasons")({
  head: staffHead((s) => `${s.admin.xpSeasons.title} — Tourricon`),
  component: BattleSeasonsAdmin,
});

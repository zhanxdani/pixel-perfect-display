import { createFileRoute } from "@tanstack/react-router";
import { BattleSeasonsAdmin } from "@/components/admin/BattleSeasonsAdmin";
import ru from "@/i18n/ru";
import { noindex } from "@/lib/seo";

// «Батл областей»: the seasons and their results (docs/battle.md).
export const Route = createFileRoute("/admin/xp/seasons")({
  head: () => ({ meta: [{ title: `${ru.admin.xpSeasons.title} — Tourricon` }, noindex()] }),
  component: BattleSeasonsAdmin,
});

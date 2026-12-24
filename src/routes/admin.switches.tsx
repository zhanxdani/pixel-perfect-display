import { createFileRoute } from "@tanstack/react-router";
import { AdminPageHeader } from "@/components/admin/AdminUi";
import { LegalNoticeCard } from "@/components/admin/LegalNoticeCard";
import { SiteSwitchesCard } from "@/components/admin/SiteSwitches";
import staffTexts from "@/i18n/staffTexts";
import { staffHead } from "@/lib/seo";

const title = staffTexts.admin.nav.switches;

export const Route = createFileRoute("/admin/switches")({
  head: staffHead((s) => `${s.admin.nav.switches} — Tourricon`),
  component: SwitchesPage,
});

/**
 * «Выключатели и функции» (docs/flags.md): the site's switches and the staged
 * rollout of new functions, and the message about the new edition of the
 * policy (docs/chat-safety.md). They were on the overview before «Пульт».
 */
function SwitchesPage() {
  return (
    <div className="max-w-3xl">
      <AdminPageHeader title={title} />
      <SiteSwitchesCard />
      <LegalNoticeCard />
    </div>
  );
}

import { createFileRoute } from "@tanstack/react-router";
import { ProfileCompletePage } from "@/components/account/pages/ProfileCompletePage";
import { safeRedirect } from "@/lib/auth";
import { noindex } from "@/lib/seo";

// «Расскажите о себе» (docs/telegram.md): back to `next` once the profile is complete.
export const Route = createFileRoute("/en/account/complete")({
  validateSearch: (search: Record<string, unknown>): { next?: string } => {
    const next = safeRedirect(search["next"]);
    return next ? { next } : {};
  },
  head: () => ({ meta: [{ title: "Tourricon" }, noindex()] }),
  component: Complete,
});

function Complete() {
  const { next } = Route.useSearch();
  return <ProfileCompletePage next={next} />;
}

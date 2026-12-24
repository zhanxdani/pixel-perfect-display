import { createFileRoute } from "@tanstack/react-router";
import { AboutAdmin } from "@/components/admin/about/AboutAdmin";
import { ErrorBlock, LoadingBlock } from "@/components/LoadingBlock";
import { useAdminAbout } from "@/lib/about";
import { staffHead } from "@/lib/seo";

export const Route = createFileRoute("/admin/about")({
  head: staffHead((s) => `${s.admin.about.title} — Tourricon`),
  component: AdminAboutPage,
});

/** The «О нас» page: texts and photos, the team, the roadmap, the investor block (docs/about.md). */
function AdminAboutPage() {
  const about = useAdminAbout();
  if (about.isPending) return <LoadingBlock />;
  if (about.isError) return <ErrorBlock onRetry={() => void about.refetch()} />;
  return <AboutAdmin data={about.data} />;
}

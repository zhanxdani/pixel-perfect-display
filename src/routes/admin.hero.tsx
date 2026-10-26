import { createFileRoute } from "@tanstack/react-router";
import { HeroEditor } from "@/components/admin/HeroEditor";
import { ErrorBlock, LoadingBlock } from "@/components/LoadingBlock";
import { useAdminHero } from "@/lib/hero";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/admin/hero")({
  head: () => ({ meta: [noindex()] }),
  component: AdminHeroPage,
});

/** The home page hero: titles, photo timing and the slides (docs/home-hero.md). */
function AdminHeroPage() {
  const hero = useAdminHero();
  if (hero.isPending) return <LoadingBlock />;
  if (hero.isError) return <ErrorBlock onRetry={() => void hero.refetch()} />;
  return <HeroEditor data={hero.data} />;
}

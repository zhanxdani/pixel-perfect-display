import { createFileRoute } from "@tanstack/react-router";
import { SharePreviewEditor } from "@/components/admin/SharePreviewEditor";
import { ErrorBlock, LoadingBlock } from "@/components/LoadingBlock";
import { noindex } from "@/lib/seo";
import { useAdminSharePreview } from "@/lib/sharePreview";

export const Route = createFileRoute("/admin/share")({
  head: () => ({ meta: [noindex()] }),
  component: AdminSharePage,
});

/** The home page's link preview in messengers (docs/share-preview.md). */
function AdminSharePage() {
  const preview = useAdminSharePreview();
  if (preview.isPending) return <LoadingBlock />;
  if (preview.isError) return <ErrorBlock onRetry={() => void preview.refetch()} />;
  return <SharePreviewEditor data={preview.data} />;
}

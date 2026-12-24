import { createFileRoute } from "@tanstack/react-router";
import { ContestForm } from "@/components/admin/contests/ContestForm";
import { ErrorBlock, LoadingBlock } from "@/components/LoadingBlock";
import staffTexts from "@/i18n/staffTexts";
import { useAdminContest } from "@/lib/contestsAdmin";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/admin/contests/$contestId/edit")({
  head: () => ({ meta: [noindex()] }),
  component: EditContest,
});

function EditContest() {
  const { contestId } = Route.useParams();
  const contest = useAdminContest(contestId);
  if (contest.isPending) return <LoadingBlock />;
  if (contest.isError) return <ErrorBlock onRetry={() => void contest.refetch()} />;
  if (!contest.data) {
    return (
      <p className="text-[15px] text-muted-foreground">{staffTexts.admin.contests.notFound}</p>
    );
  }
  // Keyed: opening another contest starts a fresh form.
  return <ContestForm key={contest.data.id} contest={contest.data} />;
}

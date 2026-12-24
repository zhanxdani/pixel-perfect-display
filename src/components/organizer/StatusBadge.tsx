import staffTexts from "@/i18n/staffTexts";
import type { TourStatus } from "@/lib/organizer";
import { cn } from "@/lib/utils";

const styles: Record<TourStatus, string> = {
  draft: "bg-muted text-muted-foreground",
  pending_review: "bg-warning/15 text-warning",
  published: "bg-success/12 text-success",
  rejected: "bg-destructive/10 text-destructive",
  hidden: "bg-muted text-muted-foreground",
};

export function StatusBadge({ status }: { status: TourStatus }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2.5 py-1 text-[13px] font-semibold",
        styles[status],
      )}
    >
      {staffTexts.organizer.tours.status[status]}
    </span>
  );
}

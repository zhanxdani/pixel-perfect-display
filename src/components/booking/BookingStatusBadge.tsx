import ru from "@/i18n/ru";
import type { BookingStatus } from "@/lib/booking";
import { cn } from "@/lib/utils";

const styles: Record<BookingStatus, string> = {
  new: "bg-warning/15 text-warning",
  accepted: "bg-success/12 text-success",
  rejected: "bg-muted text-muted-foreground",
  cancelled: "bg-muted text-muted-foreground",
  completed: "bg-info/12 text-info",
};

export function BookingStatusBadge({
  status,
  className,
}: {
  status: BookingStatus;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-[13px] font-semibold",
        styles[status],
        className,
      )}
    >
      {ru.booking.status[status]}
    </span>
  );
}

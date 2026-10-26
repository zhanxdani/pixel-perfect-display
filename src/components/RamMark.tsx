import { RAM_MARK_PATHS, RAM_MARK_VIEWBOX } from "@/components/ramMarkPaths";
import { cn } from "@/lib/utils";

export function RamMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox={RAM_MARK_VIEWBOX}
      fill="currentColor"
      aria-hidden="true"
      className={cn("shrink-0 overflow-visible", className)}
    >
      {RAM_MARK_PATHS.map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}

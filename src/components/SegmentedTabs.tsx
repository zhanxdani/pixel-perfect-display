import { cn } from "@/lib/utils";

/** Segmented tabs above a table: the admin panel, the cabinets, the battle's rating. */
export function SegmentedTabs<V extends string>({
  value,
  onChange,
  items,
}: {
  value: V;
  onChange: (value: V) => void;
  items: readonly { value: V; label: string; count?: number | undefined }[];
}) {
  return (
    <div
      role="tablist"
      className="mb-4 inline-flex max-w-full overflow-x-auto rounded-[12px] border border-border bg-card p-1"
    >
      {items.map((item) => {
        const active = item.value === value;
        return (
          <button
            key={item.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(item.value)}
            className={cn(
              "inline-flex h-11 shrink-0 items-center gap-2 rounded-[8px] px-3 lg:h-8 text-[14px] font-medium transition-colors duration-150",
              active
                ? "bg-secondary font-semibold text-primary"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {item.label}
            {item.count ? (
              <span className="text-[13px] tabular-nums opacity-80">{item.count}</span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

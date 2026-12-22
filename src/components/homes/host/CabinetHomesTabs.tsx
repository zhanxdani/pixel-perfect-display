import { cn } from "@/lib/utils";

export type CabinetTab = "tours" | "homes";

/**
 * «Туры / Дома» on «Заявки» and «Отзывы» of the cabinet (docs/nomad-homes.md):
 * shown to an approved host only, the tab is kept in the URL (?tab=homes).
 */
export function CabinetHomesTabs({
  active,
  onSelect,
  labels,
  label,
  homesBadge = 0,
}: {
  active: CabinetTab;
  onSelect: (tab: CabinetTab) => void;
  labels: Record<CabinetTab, string>;
  label: string;
  /** New requests on the homes: a counter on the tab. */
  homesBadge?: number;
}) {
  const tabs: CabinetTab[] = ["tours", "homes"];
  return (
    <div
      role="tablist"
      aria-label={label}
      className="flex w-fit gap-1 rounded-[12px] border border-border bg-card p-1"
    >
      {tabs.map((tab) => (
        <button
          key={tab}
          type="button"
          role="tab"
          data-testid={`cabinet-tab-${tab}`}
          aria-selected={active === tab}
          onClick={() => onSelect(tab)}
          className={cn(
            "inline-flex min-h-10 items-center gap-2 rounded-[10px] px-4 py-1.5 text-[15px] font-semibold leading-tight transition-colors duration-150",
            active === tab
              ? "bg-primary text-primary-foreground"
              : "text-muted-foreground hover:bg-secondary hover:text-foreground",
          )}
        >
          {labels[tab]}
          {tab === "homes" && homesBadge > 0 ? (
            <span className="rounded-full bg-destructive px-1.5 text-[12px] font-bold tabular-nums text-white">
              {homesBadge}
            </span>
          ) : null}
        </button>
      ))}
    </div>
  );
}

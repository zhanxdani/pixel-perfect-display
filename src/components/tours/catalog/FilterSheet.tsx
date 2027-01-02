import { X } from "lucide-react";
import { FilterPanel, type SetSearch } from "@/components/tours/catalog/CatalogFilters";
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from "@/components/ui/drawer";
import { count, UNITS, useLang, useT } from "@/i18n";
import { clearAll } from "@/lib/catalog";
import { cn } from "@/lib/utils";

/**
 * «Фильтры» on a phone: the panel in a sheet from the bottom (docs/catalog.md).
 * A file of its own, asked for once the page is up (`useFilterSheet` in
 * CatalogPage): the drawer with its dialog is not in the catalog's first load
 * (docs/seo.md, «Скорость»; scripts/first-load.mjs).
 */
export function FilterSheet({
  open,
  onOpenChange,
  filterCount,
  onShow,
  ...panel
}: Omit<Parameters<typeof FilterPanel>[0], "set"> & {
  set: SetSearch;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** How many filters are on: none — nothing to reset. */
  filterCount: number;
  /** «Показать N туров». */
  onShow: () => void;
}) {
  const lang = useLang();
  const t = useT().catalog;
  const { set, facets } = panel;
  return (
    <Drawer open={open} onOpenChange={onOpenChange} shouldScaleBackground={false}>
      <DrawerContent className="max-h-[94dvh] rounded-t-[24px] border-0 bg-card lg:hidden">
        <div className="flex h-[52px] items-center justify-between border-b border-border pl-1 pr-2">
          <button
            type="button"
            aria-label={t.close}
            onClick={() => onOpenChange(false)}
            className="flex h-11 w-11 items-center justify-center text-foreground"
          >
            <X className="h-5 w-5" />
          </button>
          <DrawerTitle className="text-[17px] font-extrabold">{t.filters}</DrawerTitle>
          <button
            type="button"
            onClick={() => set(clearAll(), ["all", "reset"])}
            className="h-11 px-3 text-[14px] font-bold text-primary disabled:text-muted-foreground"
            disabled={filterCount === 0}
          >
            {t.resetAll}
          </button>
        </div>
        <DrawerDescription className="sr-only">{t.whereHint}</DrawerDescription>
        <div className="overflow-y-auto overscroll-contain px-5 pb-4 pt-4">
          <FilterPanel {...panel} />
        </div>
        <div className="border-t border-border px-5 pb-[calc(16px+var(--safe-bottom))] pt-3">
          <button
            type="button"
            onClick={onShow}
            className={cn(
              "flex h-[52px] w-full items-center justify-center rounded-[14px] text-[16px] font-extrabold text-primary-foreground transition-colors duration-150",
              facets.total > 0
                ? "bg-primary shadow-[0_4px_12px_rgb(15_110_116/0.3)] hover:bg-primary/90"
                : "bg-muted-foreground",
            )}
          >
            {facets.total > 0
              ? t.showTours.replace("{tours}", count(lang, facets.total, UNITS.tour))
              : t.nothingFound}
          </button>
        </div>
      </DrawerContent>
    </Drawer>
  );
}

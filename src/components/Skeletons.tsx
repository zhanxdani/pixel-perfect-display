import type { ReactNode } from "react";
import { useT } from "@/i18n";
import { cn } from "@/lib/utils";

/* Placeholders shaped like the content they stand in for, so the page does
   not jump when data arrives. Screen readers hear «Загрузка…» once. */

export function Bone({ className }: { className?: string }) {
  return (
    <span aria-hidden className={cn("block animate-pulse rounded-[8px] bg-muted", className)} />
  );
}

function Loading({ className, children }: { className?: string; children: ReactNode }) {
  const t = useT();
  return (
    <div role="status" aria-busy className={className}>
      <span className="sr-only">{t.common.loading}</span>
      {children}
    </div>
  );
}

/** Catalog cards: photo, place, title, price. */
export function CardGridSkeleton({ count = 6, className }: { count?: number; className?: string }) {
  return (
    <Loading className={cn("grid gap-5 sm:grid-cols-2 lg:grid-cols-3", className)}>
      {Array.from({ length: count }, (_, i) => (
        <div
          key={i}
          className="overflow-hidden rounded-[16px] border border-border bg-card shadow-[var(--shadow-card)]"
        >
          <Bone className="aspect-[4/3] rounded-none" />
          <div className="flex flex-col gap-3 p-5">
            <Bone className="h-3.5 w-1/3" />
            <Bone className="h-5 w-4/5" />
            <Bone className="h-4 w-full" />
            <Bone className="mt-2 h-6 w-2/5" />
          </div>
        </div>
      ))}
    </Loading>
  );
}

/** Stacked cards (bookings, reviews): a thumbnail and a few lines of text. */
export function ListSkeleton({
  count = 3,
  thumb = true,
  className,
}: {
  count?: number;
  thumb?: boolean;
  className?: string;
}) {
  return (
    <Loading className={cn("flex flex-col gap-4", className)}>
      {Array.from({ length: count }, (_, i) => (
        <div
          key={i}
          className="flex gap-4 rounded-[16px] border border-border bg-card p-5 shadow-[var(--shadow-card)]"
        >
          {thumb ? <Bone className="h-20 w-24 shrink-0 rounded-[12px]" /> : null}
          <div className="flex min-w-0 flex-1 flex-col gap-2.5">
            <Bone className="h-5 w-2/3" />
            <Bone className="h-4 w-1/2" />
            <Bone className="h-4 w-5/6" />
          </div>
        </div>
      ))}
    </Loading>
  );
}

/** Admin tables: a header row and a few body rows. */
export function TableSkeleton({ rows = 5, cols = 5 }: { rows?: number; cols?: number }) {
  return (
    <Loading className="overflow-hidden rounded-[12px] border border-border bg-card shadow-[var(--shadow-card)]">
      <div className="flex gap-4 border-b border-border bg-muted/60 px-3 py-3">
        {Array.from({ length: cols }, (_, i) => (
          <Bone key={i} className="h-3 flex-1 bg-border" />
        ))}
      </div>
      {Array.from({ length: rows }, (_, r) => (
        <div
          key={r}
          className="flex items-center gap-4 border-b border-border px-3 py-4 last:border-b-0"
        >
          {Array.from({ length: cols }, (_, c) => (
            <Bone key={c} className={cn("h-4 flex-1", c === 0 && "flex-[2]")} />
          ))}
        </div>
      ))}
    </Loading>
  );
}

/** Rows of number cards (dashboards). */
export function StatsSkeleton({ count = 4, className }: { count?: number; className?: string }) {
  return (
    <Loading className={cn("grid gap-4 sm:grid-cols-2 lg:grid-cols-4", className)}>
      {Array.from({ length: count }, (_, i) => (
        <div
          key={i}
          className="flex flex-col gap-3 rounded-[16px] border border-border bg-card p-5 shadow-[var(--shadow-card)]"
        >
          <Bone className="h-4 w-1/2" />
          <Bone className="h-8 w-1/3" />
        </div>
      ))}
    </Loading>
  );
}

/** Tour page: gallery, title, facts and the booking column. */
export function TourPageSkeleton() {
  return (
    <Loading className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-12">
      <div className="flex min-w-0 flex-col gap-4">
        <Bone className="aspect-[16/9] rounded-[20px]" />
        <Bone className="mt-4 h-4 w-40" />
        <Bone className="h-10 w-4/5" />
        <Bone className="h-24 w-full rounded-[16px]" />
        <Bone className="h-4 w-full" />
        <Bone className="h-4 w-11/12" />
      </div>
      <Bone className="h-64 rounded-[16px]" />
    </Loading>
  );
}

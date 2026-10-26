import { Link } from "@tanstack/react-router";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { useLang, useT } from "@/i18n";

export function EmptyState({
  icon: Icon,
  title,
  text,
  compact = false,
}: {
  icon: LucideIcon;
  title: string;
  text: string;
  compact?: boolean;
}) {
  const lang = useLang();
  const dict = useT();
  return (
    <div
      className={cn(
        "flex flex-col items-start rounded-[16px] border border-border bg-card shadow-[var(--shadow-card)]",
        compact ? "gap-4 p-6" : "gap-5 p-8 md:p-10",
      )}
    >
      <span className="flex h-12 w-12 items-center justify-center rounded-[12px] bg-secondary text-primary">
        <Icon className="h-6 w-6" />
      </span>
      <div>
        <h2 className={cn("text-foreground", compact ? "h3-display" : "h2-display")}>{title}</h2>
        <p className="mt-2 max-w-md text-[15px] text-muted-foreground">{text}</p>
      </div>
      <Link
        to={lang === "en" ? "/en/tours" : "/tours"}
        className="mt-auto inline-flex h-11 items-center justify-center rounded-[12px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
      >
        {dict.cabinet.account.findTour}
      </Link>
    </div>
  );
}

export function SectionTitle({ children }: { children: string }) {
  return <h1 className="h2-display text-foreground">{children}</h1>;
}

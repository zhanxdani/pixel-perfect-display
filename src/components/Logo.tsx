import { Link } from "@tanstack/react-router";
import { Mountain } from "lucide-react";
import ru from "@/i18n/ru";
import { cn } from "@/lib/utils";

export function Logo({ className, inverted = false }: { className?: string; inverted?: boolean }) {
  return (
    <Link
      to="/"
      className={cn(
        "inline-flex min-h-10 items-center gap-2 text-[20px] font-bold tracking-tight transition-opacity duration-150 hover:opacity-80",
        inverted ? "text-primary-foreground" : "text-foreground",
        className,
      )}
    >
      <Mountain
        className={cn("h-6 w-6 shrink-0", inverted ? "text-primary-foreground" : "text-primary")}
      />
      <span>{ru.brand.name}</span>
    </Link>
  );
}

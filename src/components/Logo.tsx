import { Link } from "@tanstack/react-router";
import { Mountain } from "lucide-react";
import { useLang, useT } from "@/i18n";
import { cn } from "@/lib/utils";

export function Logo({ className, inverted = false }: { className?: string; inverted?: boolean }) {
  const lang = useLang();
  const t = useT();
  return (
    <Link
      to={lang === "en" ? "/en" : "/"}
      className={cn(
        "inline-flex min-h-10 items-center gap-2 text-[20px] font-bold tracking-tight transition-opacity duration-150 hover:opacity-80",
        inverted ? "text-primary-foreground" : "text-foreground",
        className,
      )}
    >
      <Mountain
        className={cn("h-6 w-6 shrink-0", inverted ? "text-primary-foreground" : "text-primary")}
      />
      <span>{t.brand.name}</span>
    </Link>
  );
}

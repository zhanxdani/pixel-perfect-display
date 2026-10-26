import { Link } from "@tanstack/react-router";
import { routeTo, useLang, useT } from "@/i18n";
import { cn } from "@/lib/utils";
import { RamMark } from "@/components/RamMark";

export function Logo({ className, inverted = false }: { className?: string; inverted?: boolean }) {
  const lang = useLang();
  const t = useT();
  const name = t.brand.name;
  const split = name.indexOf("rr");
  return (
    <Link
      to={routeTo(lang, "/")}
      aria-label={name}
      className={cn(
        "inline-flex min-h-10 items-center text-[24px] font-extrabold tracking-tight transition-opacity duration-150 hover:opacity-80",
        inverted ? "text-primary-foreground" : "text-foreground",
        className,
      )}
    >
      {split === -1 ? (
        <span>{name}</span>
      ) : (
        <span aria-hidden="true" className="inline-flex items-baseline">
          {name.slice(0, split)}
          <RamMark
            className={cn(
              "mx-[0.02em] h-[0.74em] w-[1.25em]",
              inverted ? "text-primary-foreground" : "text-primary",
            )}
          />
          {name.slice(split + 2)}
        </span>
      )}
    </Link>
  );
}

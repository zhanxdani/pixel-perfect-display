import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";

/** A select with the site's own arrow. */
export function SelectBox({ children }: { children: ReactNode }) {
  return (
    <span className="relative block">
      {children}
      <ChevronDown
        className="pointer-events-none absolute right-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground"
        aria-hidden
      />
    </span>
  );
}

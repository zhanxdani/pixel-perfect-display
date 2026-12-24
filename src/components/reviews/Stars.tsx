import { Star } from "lucide-react";
import { useT } from "@/i18n";
import { cn } from "@/lib/utils";

/** A rating of a review, 1 to 5, in the language of the page. */
export function Stars({ value, className }: { value: number; className?: string }) {
  const texts = useT();
  return (
    <span
      className={cn("inline-flex gap-0.5", className)}
      aria-label={texts.home.liveFeed.rating.replace("{rating}", String(value))}
    >
      {[1, 2, 3, 4, 5].map((i) => (
        <Star
          key={i}
          className={cn("h-4 w-4", i <= value ? "fill-rating text-rating" : "text-border")}
        />
      ))}
    </span>
  );
}

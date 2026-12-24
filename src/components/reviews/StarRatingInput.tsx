import { Star } from "lucide-react";
import { useState } from "react";
import { useT } from "@/i18n";
import { cn } from "@/lib/utils";

/** Large 1–5 star picker with a word label for the hovered / chosen value. */
export function StarRatingInput({
  value,
  onChange,
  invalid = false,
}: {
  value: number;
  onChange: (v: number) => void;
  invalid?: boolean;
}) {
  const dict = useT();
  const labels = dict.reviews.ratingLabels;
  // The mouse only: a dialog puts the focus on the first star as it opens, and the
  // rating already left would read «Ужасно».
  const [hover, setHover] = useState(0);
  const shown = hover || value;
  return (
    <div className="flex flex-col items-center gap-2">
      <div
        role="radiogroup"
        aria-label={dict.reviews.ratingLabel}
        className="flex gap-1"
        onMouseLeave={() => setHover(0)}
      >
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            aria-label={`${n} — ${labels[n - 1]}`}
            onClick={() => onChange(n)}
            onMouseEnter={() => setHover(n)}
            className="rounded-[10px] p-1 transition-transform duration-100 hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Star
              className={cn(
                "h-10 w-10 transition-colors duration-100",
                n <= shown
                  ? "fill-rating text-rating"
                  : invalid
                    ? "text-destructive/40"
                    : "text-border",
              )}
            />
          </button>
        ))}
      </div>
      <span
        aria-live="polite"
        className={cn(
          "h-6 text-[16px] font-semibold",
          shown ? "text-foreground" : "text-muted-foreground",
        )}
      >
        {shown ? labels[shown - 1] : dict.reviews.ratingLabel}
      </span>
    </div>
  );
}

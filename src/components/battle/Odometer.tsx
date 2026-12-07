import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";

/**
 * A number that rolls to its new value (docs/battle.md, «Движение»): every
 * digit is a drum — a column «0…9» moved by translateY under a window one
 * line high — so a change is seen without reading the number. Tabular figures
 * keep the width. The drums are written by CSS (battle.css): the element's
 * text is the number alone, once, for readers and tests. With
 * prefers-reduced-motion the digits change at once.
 */
export function Odometer({
  text,
  className,
}: {
  /** The formatted number: «18 640», "18,640", «07». */
  text: string;
  className?: string | undefined;
}) {
  const chars = [...text];
  return (
    <span className={cn("battle-odo", className)}>
      <span className="sr-only">{text}</span>
      {chars.map((ch, i) => {
        // Keyed from the right: the ones stay the ones when the number grows a digit.
        const key = chars.length - i;
        return /\d/.test(ch) ? (
          <span key={`d${key}`} className="battle-odo-d" aria-hidden>
            <span
              className="battle-odo-col"
              style={{ transform: `translateY(-${Number(ch) * 10}%)` } as CSSProperties}
            />
          </span>
        ) : (
          <span key={`s${key}`} className="battle-odo-s" data-ch={ch} aria-hidden />
        );
      })}
    </span>
  );
}

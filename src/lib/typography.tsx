import type { ReactNode } from "react";

/** A word with a hyphen between letters: «Иссык-Куль», «Тур-пример:», «Ала-Арча,». */
const COMPOUND = /(\S*\p{L}-\p{L}\S*)/u;

/**
 * Text for a heading or a title where compound words stay whole: the browser
 * may break a line after their own hyphen («Иссык-» / «Куль»), which reads
 * like a word split with a dash. Each such word goes into a nowrap span; the
 * text itself (copying, search, screen readers) is unchanged. The site never
 * hyphenates words (styles.css), so this keeps every word on one line.
 *
 * A run longer than KEEP_MAX («Бишкек–Нарын–Таш-Рабат–Чатыр-Көл») is wider
 * than a phone's column: it wraps as usual instead of being cut at the edge.
 */
const KEEP_MAX = 18;

export function keepWords(text: string | null | undefined): ReactNode {
  if (!text || !text.includes("-")) return text;
  return text.split(COMPOUND).map((part, i) =>
    i % 2 === 1 && part.length <= KEEP_MAX ? (
      <span key={i} className="whitespace-nowrap">
        {part}
      </span>
    ) : (
      part
    ),
  );
}

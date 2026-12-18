import { TriangleAlert } from "lucide-react";
import { isItemsBlock, type GuideBlock } from "@/lib/hikeGuides";

/**
 * The body of a hike guide article (docs/hike-guides.md, «Формат текста»):
 * headings, paragraphs, numbered steps, bulleted lists and warnings. The site
 * page and the admin preview draw the same blocks the app draws natively.
 * A block of a kind this version does not know is skipped.
 */
export function GuideBody({
  blocks,
  warningLabel,
  lang,
}: {
  blocks: readonly GuideBlock[];
  /** Read out before a warning's text. */
  warningLabel: string;
  /** The language of the text, when it is not the page's. */
  lang?: string | undefined;
}) {
  return (
    <div lang={lang} className="flex flex-col gap-4 text-[16px] leading-relaxed text-foreground">
      {blocks.map((b, i) => {
        if (isItemsBlock(b)) {
          const items = b.items.filter((x) => x.trim());
          if (items.length === 0) return null;
          const List = b.type === "steps" ? "ol" : "ul";
          return (
            <List
              key={i}
              data-block={b.type}
              className={
                b.type === "steps"
                  ? "flex list-decimal flex-col gap-2 pl-6 marker:font-bold marker:text-primary"
                  : "flex list-disc flex-col gap-1.5 pl-6 marker:text-primary"
              }
            >
              {items.map((item, n) => (
                <li key={n} className="whitespace-pre-line pl-1">
                  {item}
                </li>
              ))}
            </List>
          );
        }
        if (typeof b.text !== "string" || !b.text.trim()) return null;
        if (b.type === "heading") {
          return (
            <h3 key={i} data-block="heading" className="mt-2 text-[19px] font-bold leading-snug">
              {b.text}
            </h3>
          );
        }
        if (b.type === "warning") {
          return (
            <p
              key={i}
              role="note"
              data-block="warning"
              className="flex gap-3 rounded-[12px] border border-warning/40 bg-warning/10 p-4"
            >
              <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0 text-warning" aria-hidden />
              <span className="whitespace-pre-line">
                <span className="sr-only">{warningLabel}: </span>
                {b.text}
              </span>
            </p>
          );
        }
        if (b.type === "paragraph") {
          return (
            <p key={i} data-block="paragraph" className="whitespace-pre-line">
              {b.text}
            </p>
          );
        }
        return null;
      })}
    </div>
  );
}

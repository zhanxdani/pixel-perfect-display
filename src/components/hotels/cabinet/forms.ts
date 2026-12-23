import { useEffect, useRef } from "react";

/* What the forms and the tabs of the cabinet share besides the components. */

export type FieldErrors = Record<string, string | undefined>;

/** aria-invalid and the error's id for an input `#<prefix>-<key>`. */
export const invalidProps = (prefix: string, key: string, errors: FieldErrors) =>
  errors[key]
    ? { "aria-invalid": true as const, "aria-describedby": `${prefix}-${key}-error` }
    : {};

/**
 * A row of tabs or steps that scrolls sideways on a phone: the chosen one is
 * brought into sight, without moving the page.
 */
export function useShowChosen(chosen: string) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const item = ref.current?.querySelector<HTMLElement>(
      '[aria-selected="true"], [aria-current="step"], [aria-pressed="true"]',
    );
    let row = item?.parentElement ?? null;
    while (row && row.scrollWidth <= row.clientWidth && row !== ref.current)
      row = row.parentElement;
    if (!item || !row) return;
    const [a, b] = [item.getBoundingClientRect(), row.getBoundingClientRect()];
    if (a.right > b.right) row.scrollLeft += a.right - b.right + 20;
    else if (a.left < b.left) row.scrollLeft -= b.left - a.left + 20;
  }, [chosen]);
  return ref;
}

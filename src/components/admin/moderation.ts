import { useState } from "react";
import { dialogButton } from "@/components/admin/AdminUi";

/** The looks and the hook of ModerationUi.tsx, for the queues that use it. */

export const empty =
  "rounded-[12px] border border-dashed border-border bg-card px-5 py-10 text-center text-[14px] text-muted-foreground";
export const card = "rounded-[12px] border border-border bg-card p-4 shadow-[var(--shadow-card)]";
export const primary = `${dialogButton} bg-primary text-primary-foreground hover:bg-primary/90`;
export const neutral = `${dialogButton} border border-border bg-card text-foreground hover:bg-secondary`;
export const danger = `${dialogButton} border border-border bg-card text-destructive hover:bg-destructive/10`;
export const destructive = `${dialogButton} bg-destructive text-destructive-foreground hover:bg-destructive/90`;

/** What a dialog was opened for, kept while it closes: its text does not flash away. */
export function useLast<T>(value: T | null): T | null {
  const [last, setLast] = useState(value);
  if (value && value !== last) setLast(value);
  return value ?? last;
}

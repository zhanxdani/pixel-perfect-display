import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Up to two initials for an avatar placeholder: "Aigul Sadykova" → "AS"; an
 * email uses its name part. Whole characters, so «🦊 Fox» gives «🦊F», never
 * half a surrogate pair.
 */
export function nameInitials(name: string | null | undefined) {
  const parts = (name ?? "")
    .replace(/@.*/, "")
    .split(/[\s._-]+/)
    .filter(Boolean);
  const letters = parts.slice(0, 2).map((p) => Array.from(p)[0]!.toUpperCase());
  return letters.join("") || "?";
}

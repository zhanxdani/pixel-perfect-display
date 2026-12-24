import staffTexts from "@/i18n/staffTexts";
import { tourErrorMessage } from "@/lib/tours";

/** admin_save_tour's own errors first, then the form's (they are the same checks). */
export function moderatorEditErrorMessage(error: unknown): string {
  const hint = (error as { hint?: string } | null)?.hint ?? "";
  const own: Record<string, string> = staffTexts.tourModerator.errors;
  return own[hint] ?? tourErrorMessage(error);
}

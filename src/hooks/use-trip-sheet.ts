import { usePagePart } from "@/hooks/use-page-part";
import { useT } from "@/i18n";

const loadTripSheet = () =>
  import("@/components/social/CreateTripSheet").then((m) => m.CreateTripSheet);

/**
 * The form of a trip together (docs/social.md) with its calendar, loaded when
 * it is opened (docs/seo.md, «Скорость»): the tour page, the match after 👍,
 * the bell, one's own «Хочу поехать».
 */
export function useTripSheet() {
  return usePagePart(loadTripSheet, { failed: useT().booking.sheetFailed, id: "trip-sheet" });
}

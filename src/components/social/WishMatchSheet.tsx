import { Loader2 } from "lucide-react";
import { primaryBtn, secondaryBtn } from "@/components/social/ProfileActions";
import { AvatarStack } from "@/components/social/SocialBits";
import type { TripTour } from "@/components/social/CreateTripSheet";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useTripSheet } from "@/hooks/use-trip-sheet";
import { useT } from "@/i18n";
import { firstName, namesLine, type Person } from "@/lib/social";
import { cn } from "@/lib/utils";

/**
 * Right after a 👍 that matched a friend's (docs/social.md): «Вы с Нурланом
 * оба хотите сюда» → «Собрать поездку» / «Позже». A bottom sheet above the
 * tab bar, with the safe area.
 */
export function WishMatchSheet({
  friends,
  tour,
  onClose,
}: {
  friends: Person[];
  tour: TripTour;
  onClose: () => void;
}) {
  const dict = useT();
  const t = dict.social.match;
  // The match stays until the form is here: it may not load (useTripSheet says so).
  const { Part: TripSheet, open, setOpen, opening } = useTripSheet();
  const collecting = open && !!TripSheet;
  const names = namesLine(friends, friends.length, dict.social) || firstName(friends[0]);
  return (
    <>
      <Sheet open={!collecting} onOpenChange={(o) => !o && !collecting && onClose()}>
        <SheetContent
          side="bottom"
          className="mx-auto max-w-[560px] rounded-t-[20px] p-6 pb-[max(1.5rem,var(--safe-bottom))]"
          data-testid="wish-match-sheet"
        >
          <SheetHeader className="space-y-2 text-left">
            <AvatarStack people={friends} size="h-10 w-10" />
            <SheetTitle className="h3-display text-foreground">
              {(friends.length > 1 ? t.titleMany : t.title).replace("{name}", names)}
            </SheetTitle>
            <SheetDescription className="text-[15px] text-muted-foreground">
              {t.text}
            </SheetDescription>
          </SheetHeader>
          <div className="mt-5 flex flex-col gap-3">
            <button
              type="button"
              className={cn(primaryBtn, "w-full")}
              aria-busy={opening}
              onClick={() => setOpen(true)}
            >
              {opening ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : null}
              {t.collect}
            </button>
            <button type="button" className={cn(secondaryBtn, "w-full")} onClick={onClose}>
              {t.later}
            </button>
          </div>
        </SheetContent>
      </Sheet>
      {collecting ? (
        <TripSheet
          tour={tour}
          open
          onOpenChange={(o) => {
            if (!o) onClose();
          }}
        />
      ) : null}
    </>
  );
}

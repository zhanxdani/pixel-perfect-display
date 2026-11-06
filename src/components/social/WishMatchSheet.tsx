import { lazy, Suspense, useState } from "react";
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
import { useT } from "@/i18n";
import { firstName, namesLine, type Person } from "@/lib/social";
import { cn } from "@/lib/utils";

const CreateTripSheet = lazy(() =>
  import("@/components/social/CreateTripSheet").then((m) => ({ default: m.CreateTripSheet })),
);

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
  const [collecting, setCollecting] = useState(false);
  const names = namesLine(friends, friends.length, dict.social) || firstName(friends[0]);
  return (
    <>
      <Sheet open={!collecting} onOpenChange={(o) => !o && !collecting && onClose()}>
        <SheetContent
          side="bottom"
          className="mx-auto max-w-[560px] rounded-t-[20px] p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))]"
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
              onClick={() => setCollecting(true)}
            >
              {t.collect}
            </button>
            <button type="button" className={cn(secondaryBtn, "w-full")} onClick={onClose}>
              {t.later}
            </button>
          </div>
        </SheetContent>
      </Sheet>
      {collecting ? (
        <Suspense fallback={null}>
          <CreateTripSheet
            tour={tour}
            open
            onOpenChange={(o) => {
              if (!o) onClose();
            }}
          />
        </Suspense>
      ) : null}
    </>
  );
}

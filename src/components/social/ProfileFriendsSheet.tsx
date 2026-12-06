import { Link } from "@tanstack/react-router";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { PersonAvatar } from "@/components/social/SocialBits";
import { ListSkeleton } from "@/components/Skeletons";
import { routeTo, useLang, useT } from "@/i18n";
import { useTravellerSection, type FriendItem } from "@/lib/social";
import { secondaryBtn } from "@/components/social/ProfileActions";
import { cn } from "@/lib/utils";
import { useXpLeagues } from "@/lib/xp";
import { LeagueFrameIf } from "@/components/xp/LeagueFrameIf";

/** A person's friends, when the list is visible to the viewer (friends_list). */
export function ProfileFriendsSheet({
  username,
  name,
  onClose,
}: {
  username: string;
  name: string;
  onClose: () => void;
}) {
  const lang = useLang();
  const t = useT().social.profile;
  const list = useTravellerSection<FriendItem>(username, "friends", lang, true);
  const items = list.data?.pages.flatMap((p) => p?.items ?? []) ?? [];
  // The league's frame of each friend (docs/xp.md), one request for the list.
  const leagues = useXpLeagues(items.map((f) => f.id));
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side="right"
        className="flex w-full flex-col gap-0 overflow-y-auto p-0 sm:max-w-[420px]"
      >
        <SheetHeader className="space-y-1 border-b border-border p-6 pr-12 text-left">
          <SheetTitle className="text-[22px] font-bold text-foreground">
            {t.friendsTitle}
          </SheetTitle>
          <SheetDescription className="text-[15px] text-muted-foreground">{name}</SheetDescription>
        </SheetHeader>
        <div className="flex flex-col gap-3 p-6">
          {list.isPending ? <ListSkeleton count={2} /> : null}
          <ul className="flex flex-col divide-y divide-border">
            {items.map((f) => (
              <li key={f.id}>
                <Link
                  to={routeTo(lang, "/u/$username")}
                  params={{ username: f.username ?? "" }}
                  onClick={onClose}
                  className="flex min-h-14 items-center gap-3 py-2 hover:text-primary"
                >
                  <LeagueFrameIf league={leagues[f.id]} size={40}>
                    <PersonAvatar person={f} />
                  </LeagueFrameIf>
                  <span className="min-w-0">
                    <span className="block truncate text-[15px] font-semibold text-foreground">
                      {f.name}
                    </span>
                    <span className="block truncate text-[13px] text-muted-foreground">
                      @{f.username}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {list.hasNextPage ? (
            <button
              type="button"
              className={cn(secondaryBtn, "self-center")}
              onClick={() => void list.fetchNextPage()}
            >
              {t.showMore}
            </button>
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  );
}

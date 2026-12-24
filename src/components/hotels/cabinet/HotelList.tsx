import { BedDouble, CalendarDays, Loader2, Pencil, Plus, Send, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog, EmptyPanel } from "@/components/hotels/cabinet/fields";
import type { GoTo } from "@/components/hotels/cabinet/search";
import { placesOfRu } from "@/components/hotels/cabinet/words";
import { panelClass, primaryButtonClass, smallButtonClass } from "@/components/hotels/styles";
import { ErrorBlock } from "@/components/LoadingBlock";
import { ListSkeleton } from "@/components/Skeletons";
import { Switch } from "@/components/ui/switch";
import ru from "@/i18n/ru";
import staffTexts from "@/i18n/staffTexts";
import {
  hotelErrorMessage,
  useDeleteHotel,
  useHostHotels,
  useSetHotelActive,
  useSubmitHotel,
  type HostHotelCard,
} from "@/lib/hotelCabinet";
import { formatPrice } from "@/lib/organizer";
import { cn } from "@/lib/utils";

const t = staffTexts.hotelCabinet.list;
const failed = (e: unknown) => toast.error(hotelErrorMessage(e));

/**
 * «Объекты» (docs/hotels-plan.md, О3): the owner's properties and what each
 * needs next. `host`: the owner the team works for (О4).
 */
export function HotelList({ canEdit, host, go }: { canEdit: boolean; host?: string; go: GoTo }) {
  const hotels = useHostHotels(true, host);
  if (hotels.isPending) return <ListSkeleton />;
  if (!hotels.data) return <ErrorBlock onRetry={() => void hotels.refetch()} />;

  const add = (
    <button
      type="button"
      disabled={!canEdit}
      onClick={() => go({ hotel: "new" })}
      className={cn(primaryButtonClass, "self-start")}
    >
      <Plus className="h-4 w-4" aria-hidden />
      {t.add}
    </button>
  );
  if (!hotels.data.length) {
    return (
      <EmptyPanel icon={BedDouble} title={t.emptyTitle} text={t.emptyText}>
        {add}
      </EmptyPanel>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      {add}
      <ul className="flex flex-col gap-3">
        {hotels.data.map((h) => (
          <li key={h.id}>
            <HotelCard h={h} canEdit={canEdit} go={go} />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** What the badge says: a published property its owner has hidden is «Скрыт». */
const badgeOf = (h: HostHotelCard) =>
  h.status === "published" && !h.is_active ? "hidden" : h.status;
const badgeTone: Record<ReturnType<typeof badgeOf>, string> = {
  draft: "bg-muted text-muted-foreground",
  pending: "bg-warning/15 text-foreground",
  published: "bg-success/15 text-success",
  hidden: "bg-muted text-muted-foreground",
  rejected: "bg-destructive/10 text-destructive",
};

function noteOf(h: HostHotelCard): string | null {
  switch (h.status) {
    case "draft":
      return t.draftNote;
    case "pending":
      return t.pendingNote;
    case "rejected":
      return h.reject_reason ? t.rejectedNote.replace("{reason}", h.reject_reason) : null;
    case "published":
      return h.edited_after_review ? t.editedNote : null;
  }
}

function HotelCard({ h, canEdit, go }: { h: HostHotelCard; canEdit: boolean; go: GoTo }) {
  const submit = useSubmitHotel();
  const setActive = useSetHotelActive();
  const remove = useDeleteHotel();
  const [deleting, setDeleting] = useState(false);
  const badge = badgeOf(h);
  const note = noteOf(h);

  return (
    <article data-testid="hotel-card" className={cn(panelClass, "flex flex-col gap-4")}>
      <div className="flex gap-4">
        <span className="flex h-20 w-24 shrink-0 items-center justify-center overflow-hidden rounded-[12px] bg-muted text-muted-foreground sm:h-24 sm:w-32">
          {h.photo ? (
            <img src={h.photo} alt="" loading="lazy" className="h-full w-full object-cover" />
          ) : (
            <BedDouble className="h-7 w-7" aria-hidden />
          )}
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span
            className={cn(
              "self-start rounded-full px-2 py-0.5 text-[12px] font-bold",
              badgeTone[badge],
            )}
          >
            {staffTexts.hotelCabinet.status[badge]}
          </span>
          <h3 className="break-words text-[18px] font-bold leading-snug text-foreground">
            {h.title}
          </h3>
          <p className="break-words text-[14px] text-muted-foreground">
            {ru.hotels.kinds[h.kind]} · {h.place ?? h.region}
          </p>
          <p className="text-[14px] text-foreground">
            {h.units ? placesOfRu(h.units) : t.noUnits}
            {h.price_from !== null && h.price_basis
              ? ` · ${t.from
                  .replace("{price}", formatPrice(h.price_from))
                  .replace("{basis}", staffTexts.hotelCabinet.priceBasis[h.price_basis])}`
              : null}
          </p>
        </div>
        {h.status === "published" ? (
          <Switch
            checked={h.is_active}
            disabled={!canEdit || setActive.isPending}
            aria-label={t.show.replace("{title}", h.title)}
            onCheckedChange={(active) =>
              setActive.mutate(
                { id: h.id, active },
                {
                  onSuccess: () => toast.success(active ? t.shown : t.hidden),
                  onError: failed,
                },
              )
            }
          />
        ) : null}
      </div>

      {note ? (
        <p
          className={cn(
            "break-words rounded-[12px] px-4 py-3 text-[14px] text-foreground",
            h.status === "rejected" ? "bg-destructive/5" : "bg-secondary",
          )}
        >
          {note}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {h.status === "draft" || h.status === "rejected" ? (
          <button
            type="button"
            disabled={!canEdit || submit.isPending}
            onClick={() =>
              submit.mutate(h.id, {
                onSuccess: () => toast.success(t.submitted),
                onError: failed,
              })
            }
            className={smallButtonClass}
          >
            {submit.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            ) : (
              <Send className="h-4 w-4 text-primary" aria-hidden />
            )}
            {t.submit}
          </button>
        ) : null}
        <button
          type="button"
          disabled={!canEdit}
          onClick={() => go({ hotel: h.id })}
          className={smallButtonClass}
        >
          <Pencil className="h-4 w-4 text-primary" aria-hidden />
          {t.edit}
        </button>
        {h.units ? (
          <button
            type="button"
            onClick={() => go({ tab: "calendar", hotel: h.id })}
            className={smallButtonClass}
          >
            <CalendarDays className="h-4 w-4 text-primary" aria-hidden />
            {t.calendar}
          </button>
        ) : null}
        {!h.has_requests ? (
          <button
            type="button"
            disabled={!canEdit}
            onClick={() => setDeleting(true)}
            className={smallButtonClass}
          >
            <Trash2 className="h-4 w-4 text-destructive" aria-hidden />
            {t.delete}
          </button>
        ) : null}
      </div>

      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={t.deleteTitle.replace("{title}", h.title)}
        text={t.deleteText}
        confirm={t.delete}
        pending={remove.isPending}
        onConfirm={() =>
          // A promise, not callbacks: the card is gone by the time it is deleted.
          void remove.mutateAsync(h.id).then(
            () => toast.success(t.deleted),
            (e: unknown) => {
              setDeleting(false);
              failed(e);
            },
          )
        }
      />
    </article>
  );
}

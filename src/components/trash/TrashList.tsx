import { ImageOff, Loader2, RotateCcw, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { FormAlert } from "@/components/auth/AuthForm";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { formatDate } from "@/i18n";
import staffTexts from "@/i18n/staffTexts";
import {
  purgeSoon,
  trashErrorMessage,
  usePurgeTrashNow,
  useRestoreTrash,
  type TrashEntry,
} from "@/lib/trash";
import { cn } from "@/lib/utils";

/*
 * Deleted tours and shop items (docs/trash.md): «Корзина» in the panel,
 * «Удалённые» in the organizer's and the shop's cabinets. Each entry says when
 * it is wiped out (in red within two days) or that it is kept (a tour with
 * travellers' requests); «Восстановить» for the staff and for what the author
 * deleted themselves; «Стереть сейчас» for administrators.
 */

const t = staffTexts.trash;

const day = (iso: string) => formatDate("ru", new Date(iso), { day: "numeric", month: "long" });

export function TrashList({
  entries,
  staff = false,
  canPurge = false,
}: {
  entries: TrashEntry[];
  /** The panel: anything may be restored; the owner and who deleted it are shown. */
  staff?: boolean;
  /** Administrators: «Стереть сейчас». */
  canPurge?: boolean;
}) {
  const restore = useRestoreTrash();
  const purge = usePurgeTrashNow();
  const [error, setError] = useState<string | null>(null);
  const [toPurge, setToPurge] = useState<TrashEntry | null>(null);

  const onRestore = (e: TrashEntry) => {
    setError(null);
    restore.mutate(e.id, {
      onSuccess: (res) => {
        toast.success(t.restored.replace("{title}", e.title));
        if (res?.hidden === "owner_blocked") toast.warning(t.restoredOwnerBlocked);
        if (res?.hidden === "owner_deleted") toast.warning(t.restoredOwnerDeleted);
      },
      onError: (err) => setError(trashErrorMessage(err, t.error)),
    });
  };
  const onPurge = () => {
    const e = toPurge;
    if (!e) return;
    setError(null);
    purge.mutate(e.id, {
      onSuccess: () => {
        setToPurge(null);
        toast.success(t.purged.replace("{title}", e.title));
      },
      onError: (err) => {
        setToPurge(null);
        setError(trashErrorMessage(err, t.error));
      },
    });
  };

  return (
    <>
      {error ? (
        <div className="mb-3">
          <FormAlert>{error}</FormAlert>
        </div>
      ) : null}
      <ul className="flex flex-col gap-3">
        {entries.map((e) => {
          const busy =
            (restore.isPending && restore.variables === e.id) ||
            (purge.isPending && purge.variables === e.id);
          const mayRestore = staff || e.by_owner;
          return (
            <li
              key={e.id}
              data-testid="trash-entry"
              className="flex flex-col gap-3 rounded-[14px] border border-border bg-card p-4 sm:flex-row sm:items-center"
            >
              <span className="flex h-14 w-20 shrink-0 items-center justify-center overflow-hidden rounded-[10px] bg-muted text-muted-foreground">
                {e.photo ? (
                  <img src={e.photo} alt="" loading="lazy" className="h-full w-full object-cover" />
                ) : (
                  <ImageOff className="h-5 w-5" aria-hidden />
                )}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[16px] font-semibold text-foreground">
                  {staff ? (
                    <span className="mr-2 text-[13px] font-medium text-muted-foreground">
                      {t.kinds[e.kind]}
                    </span>
                  ) : null}
                  {e.title || "—"}
                </p>
                <p className="mt-0.5 text-[13px] text-muted-foreground">
                  {[
                    staff ? e.place : null,
                    staff ? e.owner : null,
                    t.deletedAt.replace("{date}", day(e.deleted_at)),
                    staff
                      ? e.by_owner
                        ? t.byOwner
                        : e.deleted_by
                          ? t.deletedBy.replace("{name}", e.deleted_by)
                          : e.by === "unknown"
                            ? t.byUnknown
                            : null
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                {e.kind === "shop" && staff ? (
                  <p className="mt-0.5 text-[13px] text-muted-foreground" data-testid="trash-shop">
                    {[
                      e.reason ? t.shopReason.replace("{reason}", e.reason) : null,
                      e.items != null ? t.shopItems.replace("{n}", String(e.items)) : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                ) : null}
                <p
                  data-testid="trash-when"
                  className={cn(
                    "mt-1 text-[14px] font-medium",
                    e.kept
                      ? "text-muted-foreground"
                      : purgeSoon(e)
                        ? "text-destructive"
                        : "text-foreground",
                  )}
                >
                  {e.kept ? t.kept : t.purgeOn.replace("{date}", day(e.purge_after))}
                </p>
                {!mayRestore ? (
                  <p className="mt-1 text-[13px] text-muted-foreground">
                    {e.by === "unknown" ? t.notYoursUnknown : t.notYours}
                  </p>
                ) : null}
                {e.open_bookings ? (
                  <p
                    data-testid="trash-open-bookings"
                    className="mt-1 text-[13px] font-medium text-destructive"
                  >
                    {(staff
                      ? t.openBookingsStaff
                      : mayRestore
                        ? t.openBookingsOwn
                        : t.openBookingsAsk
                    ).replace("{n}", String(e.open_bookings))}
                  </p>
                ) : null}
              </div>
              <div className="flex shrink-0 flex-wrap gap-2">
                {mayRestore ? (
                  <button
                    type="button"
                    onClick={() => onRestore(e)}
                    disabled={busy}
                    className="inline-flex h-10 items-center gap-2 rounded-[10px] border border-border bg-card px-4 text-[14px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary disabled:opacity-60"
                  >
                    {restore.isPending && restore.variables === e.id ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <RotateCcw className="h-4 w-4" />
                    )}
                    {t.restore}
                  </button>
                ) : null}
                {canPurge && !e.kept ? (
                  <button
                    type="button"
                    onClick={() => setToPurge(e)}
                    disabled={busy}
                    className="inline-flex h-10 items-center gap-2 rounded-[10px] px-4 text-[14px] font-semibold text-destructive transition-colors duration-150 hover:bg-destructive/10 disabled:opacity-60"
                  >
                    <Trash2 className="h-4 w-4" />
                    {t.purgeNow}
                  </button>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>

      <AlertDialog
        open={!!toPurge}
        onOpenChange={(open) => !open && !purge.isPending && setToPurge(null)}
      >
        <AlertDialogContent className="max-w-[440px] rounded-[16px]">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-[20px]">
              {t.purgeTitle.replace("{title}", toPurge?.title ?? "")}
            </AlertDialogTitle>
            <AlertDialogDescription className="text-[15px]">{t.purgeText}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2 sm:gap-2">
            <AlertDialogCancel
              disabled={purge.isPending}
              className="h-10 rounded-[10px] px-4 text-[14px] font-semibold"
            >
              {t.cancel}
            </AlertDialogCancel>
            <button
              type="button"
              onClick={onPurge}
              disabled={purge.isPending}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-[10px] bg-destructive px-4 text-[14px] font-semibold text-destructive-foreground transition-colors duration-150 hover:bg-destructive/90 disabled:opacity-60"
            >
              {purge.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {t.purgeNow}
            </button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

/** «Удалённые» in a cabinet: the author's own deleted tours or items, if any. */
export function OwnerTrash({ entries, hint }: { entries: TrashEntry[]; hint: string }) {
  if (entries.length === 0) return null;
  return (
    <section data-testid="owner-trash" className="mt-10">
      <h2 className="text-[20px] font-bold text-foreground">
        {t.ownerTitle} <span className="text-muted-foreground">{entries.length}</span>
      </h2>
      <p className="mb-4 mt-1 max-w-2xl text-[14px] text-muted-foreground">{hint}</p>
      <TrashList entries={entries} />
    </section>
  );
}

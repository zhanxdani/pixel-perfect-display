import { CheckCircle2, Loader2, Pencil, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import {
  dialogButton,
  rowButton,
  TableMessage,
  Tag,
  Thumb,
  table,
} from "@/components/admin/AdminUi";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import ru from "@/i18n/ru";
import staffTexts from "@/i18n/staffTexts";
import { formatDateTime } from "@/lib/admin";
import { errorText } from "@/lib/errors";
import { useDeleteHeroMedia, useSetActiveHeroMedia } from "@/lib/livingHome";
import { cn } from "@/lib/utils";
import type { AdminHeroMedia } from "@/types/living";

const t = staffTexts.admin.home;

/** Every background: the active one first, then the newest. */
export function HeroMediaHistory({
  rows,
  editingId,
  onEdit,
}: {
  rows: AdminHeroMedia[];
  editingId: string | null;
  onEdit: (row: AdminHeroMedia) => void;
}) {
  const activate = useSetActiveHeroMedia();
  const [deleting, setDeleting] = useState<AdminHeroMedia | null>(null);

  const makeActive = (row: AdminHeroMedia) =>
    activate.mutate(row.id, {
      onSuccess: () => toast.success(t.activated),
      onError: (e) => toast.error(errorText(e) || ru.auth.errors.generic),
    });

  return (
    <section className="flex flex-col gap-3">
      <div>
        <h2 className="text-[18px] font-bold text-foreground">{t.history}</h2>
        <p className="mt-1 text-[14px] text-muted-foreground">{t.historyHint}</p>
      </div>
      <div className={table.wrap}>
        <table className={table.table}>
          <thead>
            <tr>
              <th className={table.th}>{t.columns.media}</th>
              <th className={cn(table.th, "hidden md:table-cell")}>{t.columns.kind}</th>
              <th className={cn(table.th, "hidden lg:table-cell")}>{t.columns.place}</th>
              <th className={cn(table.th, "hidden sm:table-cell")}>{t.columns.created}</th>
              <th className={table.th}>
                <span className="sr-only">{t.edit}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <TableMessage colSpan={5}>{t.historyEmpty}</TableMessage>
            ) : (
              rows.map((row) => {
                const pending = activate.isPending && activate.variables === row.id;
                return (
                  <tr key={row.id} className={table.row}>
                    <td className={table.td}>
                      <div className="flex min-w-[220px] items-center gap-3">
                        <Thumb url={row.kind === "video" ? row.poster_url : row.image_url} />
                        <div className="min-w-0">
                          <p className="line-clamp-2 font-semibold text-foreground">
                            {row.alt_ru || t.noAlt}
                          </p>
                          <div className="mt-1 flex flex-wrap gap-1">
                            {row.is_active ? <Tag tone="warning">{t.activeBadge}</Tag> : null}
                            {row.is_demo ? <Tag>{t.demoBadge}</Tag> : null}
                            <span className="md:hidden">
                              <Tag>{t.kinds[row.kind]}</Tag>
                            </span>
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className={cn(table.td, "hidden md:table-cell")}>
                      <Tag>{t.kinds[row.kind]}</Tag>
                    </td>
                    <td className={cn(table.td, "hidden text-muted-foreground lg:table-cell")}>
                      {row.place_label_ru || "—"}
                    </td>
                    <td
                      className={cn(
                        table.td,
                        "hidden whitespace-nowrap tabular-nums text-muted-foreground sm:table-cell",
                      )}
                    >
                      {formatDateTime(row.created_at)}
                    </td>
                    <td className={cn(table.td, "text-right")}>
                      <div className="flex flex-wrap justify-end gap-1">
                        {!row.is_active ? (
                          <button
                            type="button"
                            onClick={() => makeActive(row)}
                            disabled={activate.isPending}
                            className={cn(rowButton, "text-primary hover:bg-secondary")}
                          >
                            {pending ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <CheckCircle2 className="h-3.5 w-3.5" />
                            )}
                            {t.activate}
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => onEdit(row)}
                          disabled={editingId === row.id}
                          className={cn(rowButton, "text-primary hover:bg-secondary")}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          {t.edit}
                        </button>
                        {!row.is_active ? (
                          <button
                            type="button"
                            onClick={() => setDeleting(row)}
                            disabled={editingId === row.id}
                            className={cn(rowButton, "text-destructive hover:bg-destructive/5")}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            {t.delete}
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      <DeleteDialog row={deleting} onClose={() => setDeleting(null)} />
    </section>
  );
}

function DeleteDialog({ row, onClose }: { row: AdminHeroMedia | null; onClose: () => void }) {
  const remove = useDeleteHeroMedia();
  const confirm = () => {
    if (!row) return;
    remove.mutate(row.id, {
      onSuccess: () => {
        toast.success(t.deleted);
        onClose();
      },
      onError: (e) => {
        toast.error(errorText(e) || ru.auth.errors.generic);
        onClose();
      },
    });
  };
  return (
    <AlertDialog open={!!row} onOpenChange={(v) => !v && !remove.isPending && onClose()}>
      <AlertDialogContent className="max-w-[480px] rounded-[16px]">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-[20px]">{t.deleteTitle}</AlertDialogTitle>
          <AlertDialogDescription className="text-[15px]">{t.deleteText}</AlertDialogDescription>
        </AlertDialogHeader>
        {row ? (
          <div className="flex items-center gap-3 rounded-[10px] bg-muted px-3 py-2">
            <Thumb url={row.kind === "video" ? row.poster_url : row.image_url} />
            <p className="line-clamp-2 text-[14px] text-foreground">{row.alt_ru || t.noAlt}</p>
          </div>
        ) : null}
        <AlertDialogFooter className="gap-2 sm:gap-2">
          <AlertDialogCancel
            disabled={remove.isPending}
            className="h-10 rounded-[10px] px-4 text-[14px] font-semibold"
          >
            {t.cancel}
          </AlertDialogCancel>
          <button
            type="button"
            onClick={confirm}
            disabled={remove.isPending}
            className={cn(
              dialogButton,
              "bg-destructive text-destructive-foreground hover:bg-destructive/90",
            )}
          >
            {remove.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {t.delete}
          </button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

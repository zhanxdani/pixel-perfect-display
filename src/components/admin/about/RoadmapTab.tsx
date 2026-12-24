import { Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { rowButton } from "@/components/admin/AdminUi";
import { fillText } from "@/components/admin/about/AboutAdminUi";
import { RoadmapDialog } from "@/components/admin/about/RoadmapDialog";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { formatDateIn } from "@/i18n";
import ru from "@/i18n/ru";
import staffTexts from "@/i18n/staffTexts";
import {
  monthLabel,
  periodLabel,
  ROADMAP_STATUSES,
  sortRoadmap,
  useDeleteAboutRoadmapItem,
  type AboutRoadmapRow,
  type Promises,
} from "@/lib/about";
import { errorText } from "@/lib/errors";
import { cn } from "@/lib/utils";

const t = staffTexts.admin.about.roadmap;
const errorMessage = (e: unknown) => errorText(e) || ru.auth.errors.generic;

/** «Roadmap»: the items grouped by status, the live meter, the item dialog and deletion. */
export function RoadmapTab({
  items,
  promises,
}: {
  items: AboutRoadmapRow[];
  promises: Promises | null;
}) {
  const [editing, setEditing] = useState<AboutRoadmapRow | "new" | null>(null);
  const [deleting, setDeleting] = useState<AboutRoadmapRow | null>(null);
  const sorted = sortRoadmap(items);
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[14px] text-muted-foreground">
          {promises && promises.total >= 3
            ? fillText(t.meter, { kept: promises.kept, total: promises.total })
            : t.meterHidden}
        </p>
        <button
          type="button"
          onClick={() => setEditing("new")}
          className="inline-flex h-11 lg:h-10 items-center gap-2 rounded-[10px] bg-primary px-4 text-[14px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
        >
          <Plus className="h-4 w-4" />
          {t.add}
        </button>
      </div>
      {sorted.length === 0 ? (
        <p className="rounded-[12px] border border-border bg-card px-4 py-10 text-center text-[14px] text-muted-foreground">
          {t.empty}
        </p>
      ) : (
        ROADMAP_STATUSES.map((status) => {
          const group = sorted.filter((i) => i.status === status);
          if (group.length === 0) return null;
          return (
            <section
              key={status}
              className="rounded-[16px] border border-border bg-card shadow-[var(--shadow-card)]"
            >
              <h2 className="flex items-baseline gap-2 border-b border-border px-4 py-3 text-[15px] font-bold text-foreground">
                {t.groups[status]}
                <span className="text-[13px] font-semibold text-muted-foreground">
                  {group.length}
                </span>
              </h2>
              <ul className="divide-y divide-border">
                {group.map((item) => (
                  <li key={item.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-foreground">
                        {item.title_ru}
                        {!item.is_active ? (
                          <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">
                            {t.hidden}
                          </span>
                        ) : null}
                      </p>
                      <p className="text-[13px] text-muted-foreground">
                        {[
                          t.categories[item.category],
                          item.status === "done" && item.completed_on
                            ? monthLabel("ru", item.completed_on)
                            : item.target_date && item.target_precision
                              ? periodLabel("ru", item.target_date, item.target_precision)
                              : null,
                          item.status === "in_progress" && item.progress !== null
                            ? `${item.progress}%`
                            : null,
                          item.promised_on
                            ? fillText(t.promised, { date: formatDateIn("ru", item.promised_on) })
                            : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    </div>
                    <span className="inline-flex gap-1">
                      <button
                        type="button"
                        onClick={() => setEditing(item)}
                        className={cn(rowButton, "text-primary hover:bg-secondary")}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        {t.edit}
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleting(item)}
                        className={cn(rowButton, "text-destructive hover:bg-destructive/10")}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        {t.delete}
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          );
        })
      )}
      <RoadmapDialog value={editing} onClose={() => setEditing(null)} />
      <DeleteDialog item={deleting} onClose={() => setDeleting(null)} />
    </div>
  );
}

function DeleteDialog({ item, onClose }: { item: AboutRoadmapRow | null; onClose: () => void }) {
  const remove = useDeleteAboutRoadmapItem();
  const [last, setLast] = useState(item);
  if (item && item !== last) setLast(item);
  const shown = item ?? last;
  const promised = !!shown?.first_published_at && !!shown.promised_on;
  return (
    <AlertDialog open={!!item} onOpenChange={(v) => !v && !remove.isPending && onClose()}>
      <AlertDialogContent className="rounded-[16px]">
        <AlertDialogHeader>
          <AlertDialogTitle>
            {fillText(t.deleteTitle, { title: shown?.title_ru ?? "" })}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {promised ? t.form.promisedHint : t.deleteText}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={remove.isPending}>{t.cancel}</AlertDialogCancel>
          <button
            type="button"
            disabled={remove.isPending || promised}
            onClick={() =>
              shown &&
              remove.mutate(shown.id, {
                onSuccess: () => {
                  toast.success(t.deleted);
                  onClose();
                },
                onError: (e) => toast.error(errorMessage(e)),
              })
            }
            className="inline-flex h-11 lg:h-10 items-center justify-center rounded-[10px] bg-destructive px-4 text-[14px] font-semibold text-destructive-foreground hover:bg-destructive/90 disabled:opacity-60"
          >
            {t.deleteConfirm}
          </button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

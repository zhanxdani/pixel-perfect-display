import { createFileRoute } from "@tanstack/react-router";
import { ArrowDown, ArrowUp, ExternalLink, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { AdminPageHeader, rowButton, table, TableMessage } from "@/components/admin/AdminUi";
import { TutorialDialog } from "@/components/admin/tutorials/TutorialDialog";
import { ErrorBlock } from "@/components/LoadingBlock";
import { TableSkeleton } from "@/components/Skeletons";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Switch } from "@/components/ui/switch";
import ru from "@/i18n/ru";
import staffTexts from "@/i18n/staffTexts";
import { errorText } from "@/lib/errors";
import { staffHead } from "@/lib/seo";
import {
  formatDuration,
  tutorialHasVideo,
  tutorialPayload,
  useAdminTutorials,
  useDeleteTutorial,
  useReorderTutorials,
  useSaveTutorial,
  type TutorialVideo,
} from "@/lib/tutorials";
import { cn } from "@/lib/utils";

const t = staffTexts.admin.tutorials;
const errorMessage = (e: unknown) => errorText(e) || ru.auth.errors.generic;

export const Route = createFileRoute("/admin/tutorials")({
  head: staffHead((s) => `${s.admin.tutorials.title} — Tourricon`),
  component: TutorialsAdminPage,
});

/** /admin/tutorials (docs/tutorials.md): the skeleton of the video guides and their files. */
function TutorialsAdminPage() {
  const tutorials = useAdminTutorials();
  const reorder = useReorderTutorials();
  const save = useSaveTutorial();
  const [editing, setEditing] = useState<TutorialVideo | "new" | null>(null);
  const [deleting, setDeleting] = useState<TutorialVideo | null>(null);
  const rows = tutorials.data ?? [];

  // Swaps a tutorial with its neighbour and saves the whole order.
  const move = (index: number, by: -1 | 1) => {
    const ids = rows.map((v) => v.id);
    const other = index + by;
    if (other < 0 || other >= ids.length) return;
    [ids[index], ids[other]] = [ids[other]!, ids[index]!];
    reorder.mutate(ids, { onError: (e) => toast.error(errorMessage(e)) });
  };

  const toggle = (v: TutorialVideo, shown: boolean) =>
    save.mutate(
      { id: v.id, payload: { ...tutorialPayload(v), is_active: shown } },
      { onError: (e) => toast.error(errorMessage(e)) },
    );

  return (
    <div>
      <AdminPageHeader title={t.title} count={tutorials.data?.length}>
        <div className="flex flex-wrap gap-2">
          <a
            href="/tutorials"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-11 lg:h-10 items-center gap-2 rounded-[10px] border border-border bg-card px-4 text-[14px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary"
          >
            <ExternalLink className="h-4 w-4" />
            {t.openSite}
          </a>
          <button
            type="button"
            onClick={() => setEditing("new")}
            className="inline-flex h-11 lg:h-10 items-center gap-2 rounded-[10px] bg-primary px-4 text-[14px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
          >
            <Plus className="h-4 w-4" />
            {t.add}
          </button>
        </div>
      </AdminPageHeader>
      <p className="mb-4 max-w-3xl text-[14px] text-muted-foreground">{t.hint}</p>

      {tutorials.isPending ? (
        <TableSkeleton />
      ) : tutorials.isError ? (
        <ErrorBlock onRetry={() => void tutorials.refetch()} />
      ) : (
        <div className={table.wrap}>
          <table className={table.table}>
            <thead>
              <tr>
                <th className={cn(table.th, "w-24")}>{t.columns.order}</th>
                <th className={table.th}>{t.columns.video}</th>
                <th className={table.th}>{t.columns.title}</th>
                <th className={cn(table.th, "hidden md:table-cell")}>{t.columns.audience}</th>
                <th className={table.th}>{t.columns.shown}</th>
                <th className={table.th}>
                  <span className="sr-only">{t.columns.actions}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <TableMessage colSpan={6}>{t.empty}</TableMessage>
              ) : (
                rows.map((v, i) => {
                  const ready = tutorialHasVideo(v);
                  const duration = formatDuration(v.duration_seconds);
                  return (
                    <tr key={v.id} className={table.row} data-testid="tutorial-row">
                      <td className={table.td}>
                        <span className="inline-flex gap-1">
                          <button
                            type="button"
                            onClick={() => move(i, -1)}
                            disabled={i === 0 || reorder.isPending}
                            aria-label={t.up}
                            title={t.up}
                            className={rowButton}
                          >
                            <ArrowUp className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => move(i, 1)}
                            disabled={i === rows.length - 1 || reorder.isPending}
                            aria-label={t.down}
                            title={t.down}
                            className={rowButton}
                          >
                            <ArrowDown className="h-4 w-4" />
                          </button>
                        </span>
                      </td>
                      <td className={table.td}>
                        <span className="flex items-center gap-3">
                          <span className="flex h-20 w-12 shrink-0 items-center justify-center overflow-hidden rounded-[8px] border border-border bg-muted">
                            {v.poster_url ? (
                              <img
                                src={v.poster_url}
                                alt=""
                                className="h-full w-full object-cover"
                              />
                            ) : v.video_url ? (
                              <video
                                src={`${v.video_url}#t=0.1`}
                                muted
                                playsInline
                                preload="metadata"
                                className="h-full w-full object-cover"
                              />
                            ) : null}
                          </span>
                          <span className="flex flex-col gap-0.5 text-[13px]">
                            <span
                              className={cn(
                                "inline-flex w-fit rounded-full px-2 py-0.5 font-semibold",
                                !v.is_active
                                  ? "bg-muted text-muted-foreground"
                                  : ready
                                    ? "bg-secondary text-primary"
                                    : "bg-warning/15 text-foreground",
                              )}
                            >
                              {!v.is_active
                                ? t.status.hidden
                                : ready
                                  ? t.status.ready
                                  : t.status.soon}
                            </span>
                            {duration ? (
                              <span className="text-muted-foreground">{duration}</span>
                            ) : null}
                          </span>
                        </span>
                      </td>
                      <td className={table.td}>
                        <span className="font-semibold text-foreground">{v.title_ru}</span>
                        <span className="mt-0.5 block text-[12px] text-muted-foreground">
                          #{v.slug}
                        </span>
                      </td>
                      <td className={cn(table.td, "hidden md:table-cell")}>
                        {t.audiences[v.audience]}
                      </td>
                      <td className={table.td}>
                        <Switch
                          checked={v.is_active}
                          disabled={save.isPending}
                          onCheckedChange={(checked) => toggle(v, checked)}
                          aria-label={t.columns.shown}
                        />
                      </td>
                      <td className={cn(table.td, "text-right")}>
                        <span className="inline-flex gap-1">
                          <button
                            type="button"
                            onClick={() => setEditing(v)}
                            aria-label={t.edit}
                            title={t.edit}
                            className={rowButton}
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleting(v)}
                            aria-label={t.delete}
                            title={t.delete}
                            className={cn(rowButton, "text-destructive hover:bg-destructive/5")}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      <TutorialDialog value={editing} onClose={() => setEditing(null)} />
      <DeleteDialog value={deleting} onClose={() => setDeleting(null)} />
    </div>
  );
}

function DeleteDialog({ value, onClose }: { value: TutorialVideo | null; onClose: () => void }) {
  const remove = useDeleteTutorial();
  const [last, setLast] = useState(value);
  if (value && value !== last) setLast(value);
  const shown = value ?? last;
  const confirm = () => {
    if (!value) return;
    remove.mutate(value.id, {
      onSuccess: () => {
        toast.success(t.deleted);
        onClose();
      },
      onError: (e) => toast.error(errorMessage(e)),
    });
  };
  return (
    <AlertDialog open={!!value} onOpenChange={(v) => !v && !remove.isPending && onClose()}>
      <AlertDialogContent className="max-w-[460px] rounded-[16px]">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-[20px]">
            {t.deleteTitle.replace("{name}", shown?.title_ru ?? "")}
          </AlertDialogTitle>
          <AlertDialogDescription className="text-[15px]">{t.deleteText}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="gap-2 sm:gap-2">
          <AlertDialogCancel
            disabled={remove.isPending}
            className="h-10 rounded-[10px] px-4 text-[14px] font-semibold"
          >
            {t.form.cancel}
          </AlertDialogCancel>
          <button
            type="button"
            onClick={confirm}
            disabled={remove.isPending}
            className="inline-flex h-11 lg:h-10 items-center gap-2 rounded-[10px] bg-destructive px-4 text-[14px] font-semibold text-destructive-foreground hover:bg-destructive/90 disabled:opacity-60"
          >
            {remove.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {t.delete}
          </button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

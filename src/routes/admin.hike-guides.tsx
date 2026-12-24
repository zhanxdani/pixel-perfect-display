import { createFileRoute } from "@tanstack/react-router";
import { ArrowDown, ArrowUp, ExternalLink, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { AdminPageHeader, rowButton, table } from "@/components/admin/AdminUi";
import { GuideDialog } from "@/components/admin/hikeGuides/GuideDialog";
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
import { SITE_LANGS } from "@/i18n";
import ru from "@/i18n/ru";
import staffTexts from "@/i18n/staffTexts";
import { errorText } from "@/lib/errors";
import {
  GUIDE_CATEGORIES,
  REVIEWED_CATEGORIES,
  useAdminGuides,
  useDeleteGuide,
  usePublishGuide,
  useReorderGuides,
  type AdminGuide,
  type GuideCategory,
} from "@/lib/hikeGuides";
import { staffHead } from "@/lib/seo";
import { useFlagRollouts } from "@/lib/siteFlags";
import { cn } from "@/lib/utils";

const t = staffTexts.admin.hikeGuides;
const errorMessage = (e: unknown) => errorText(e) || ru.auth.errors.generic;

export const Route = createFileRoute("/admin/hike-guides")({
  head: staffHead((s) => `${s.admin.hikeGuides.title} — Tourricon`),
  component: HikeGuidesAdminPage,
});

/** The languages an article has a title and a body in: «RU, EN». */
const langsOf = (g: AdminGuide) =>
  SITE_LANGS.filter((l) => !!g[`title_${l}`]?.trim() && (g[`body_${l}`]?.length ?? 0) > 0)
    .map((l) => staffTexts.admin.about.langs[l])
    .join(", ");

/** /admin/hike-guides (docs/hike-guides.md): the articles of the app's «В походе» tab. */
function HikeGuidesAdminPage() {
  const guides = useAdminGuides();
  const reorder = useReorderGuides();
  const publish = usePublishGuide();
  const siteFlag = useFlagRollouts().hike_guides;
  const [editing, setEditing] = useState<AdminGuide | "new" | null>(null);
  const [newCategory, setNewCategory] = useState<GuideCategory>("clothing");
  const [deleting, setDeleting] = useState<AdminGuide | null>(null);
  const rows = guides.data ?? [];

  const add = (category: GuideCategory) => {
    setNewCategory(category);
    setEditing("new");
  };

  // Swaps an article with its neighbour in the category and saves the category's order.
  const move = (list: AdminGuide[], index: number, by: -1 | 1) => {
    const ids = list.map((g) => g.id);
    const other = index + by;
    if (other < 0 || other >= ids.length) return;
    [ids[index], ids[other]] = [ids[other]!, ids[index]!];
    reorder.mutate(
      { category: list[index]!.category, ids },
      { onError: (e) => toast.error(errorMessage(e)) },
    );
  };

  const toggle = (g: AdminGuide, on: boolean) =>
    publish.mutate(
      { id: g.id, on },
      {
        onSuccess: () => toast.success(on ? t.published : t.hidden),
        onError: (e) => toast.error(errorMessage(e)),
      },
    );

  return (
    <div>
      <AdminPageHeader title={t.title} count={guides.data?.length}>
        <div className="flex flex-wrap gap-2">
          <a
            href="/guides"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-11 lg:h-10 items-center gap-2 rounded-[10px] border border-border bg-card px-4 text-[14px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary"
          >
            <ExternalLink className="h-4 w-4" />
            {t.openSite}
          </a>
          <button
            type="button"
            onClick={() => add("clothing")}
            className="inline-flex h-11 lg:h-10 items-center gap-2 rounded-[10px] bg-primary px-4 text-[14px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
          >
            <Plus className="h-4 w-4" />
            {t.add}
          </button>
        </div>
      </AdminPageHeader>
      <p className="mb-2 max-w-3xl text-[14px] text-muted-foreground">{t.hint}</p>
      {siteFlag && siteFlag.audience !== "all" ? (
        <p
          className="mb-4 max-w-3xl text-[14px] text-muted-foreground"
          data-testid="guides-site-off"
        >
          {t.siteOff}
        </p>
      ) : null}

      {guides.isPending ? (
        <TableSkeleton />
      ) : guides.isError ? (
        <ErrorBlock onRetry={() => void guides.refetch()} />
      ) : (
        <div className="mt-6 flex flex-col gap-8">
          {GUIDE_CATEGORIES.map((category) => {
            const list = rows.filter((g) => g.category === category);
            return (
              <section
                key={category}
                aria-labelledby={`guides-${category}`}
                data-testid={`guides-${category}`}
              >
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <h2 id={`guides-${category}`} className="text-[18px] font-bold text-foreground">
                    {t.categories[category]}
                    <span className="ml-2 text-[14px] font-medium tabular-nums text-muted-foreground">
                      {list.length}
                    </span>
                  </h2>
                  <button
                    type="button"
                    onClick={() => add(category)}
                    aria-label={`${t.add}: ${t.categories[category]}`}
                    className={cn(rowButton, "border border-border bg-card hover:bg-secondary")}
                  >
                    <Plus className="h-4 w-4" />
                    {t.add}
                  </button>
                </div>
                {list.length === 0 ? (
                  <p className="rounded-[12px] border border-dashed border-border p-4 text-[14px] text-muted-foreground">
                    {t.emptyCategory}
                  </p>
                ) : (
                  <div className={table.wrap}>
                    <table className={table.table}>
                      <thead>
                        <tr>
                          <th className={cn(table.th, "w-24")}>{t.columns.order}</th>
                          <th className={cn(table.th, "w-[45%]")}>{t.columns.article}</th>
                          <th className={cn(table.th, "hidden w-56 md:table-cell")}>
                            {t.columns.status}
                          </th>
                          <th className={cn(table.th, "w-40")}>{t.columns.shown}</th>
                          <th className={table.th}>
                            <span className="sr-only">{t.columns.actions}</span>
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {list.map((g, i) => (
                          <tr key={g.id} className={table.row} data-testid="guide-row">
                            <td className={table.td}>
                              <span className="inline-flex gap-1">
                                <button
                                  type="button"
                                  onClick={() => move(list, i, -1)}
                                  disabled={i === 0 || reorder.isPending}
                                  aria-label={t.up}
                                  title={t.up}
                                  className={rowButton}
                                >
                                  <ArrowUp className="h-4 w-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => move(list, i, 1)}
                                  disabled={i === list.length - 1 || reorder.isPending}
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
                                {g.cover_url ? (
                                  <img
                                    src={g.cover_url}
                                    alt=""
                                    className="h-10 w-16 shrink-0 rounded-[8px] border border-border object-cover"
                                  />
                                ) : null}
                                <span>
                                  <span className="font-semibold text-foreground">
                                    {g.title_ru}
                                  </span>
                                  <span className="mt-0.5 block text-[12px] text-muted-foreground">
                                    #{g.slug} · {t.langs.replace("{list}", langsOf(g) || "—")}
                                  </span>
                                </span>
                              </span>
                            </td>
                            <td className={cn(table.td, "hidden md:table-cell")}>
                              <span className="flex flex-col items-start gap-1 text-[13px]">
                                <span
                                  className={cn(
                                    "inline-flex rounded-full px-2 py-0.5 font-semibold",
                                    g.is_published
                                      ? "bg-secondary text-primary"
                                      : "bg-muted text-muted-foreground",
                                  )}
                                >
                                  {g.is_published ? t.status.published : t.status.hidden}
                                </span>
                                {g.reviewed_by ? (
                                  <span className="text-muted-foreground">
                                    {t.reviewedBy.replace("{name}", g.reviewed_by)}
                                  </span>
                                ) : REVIEWED_CATEGORIES.includes(g.category) ? (
                                  <span className="inline-flex rounded-full bg-warning/15 px-2 py-0.5 font-semibold text-foreground">
                                    {t.notReviewed}
                                  </span>
                                ) : null}
                              </span>
                            </td>
                            <td className={table.td}>
                              <Switch
                                checked={g.is_published}
                                disabled={publish.isPending}
                                onCheckedChange={(checked) => toggle(g, checked)}
                                aria-label={t.columns.shown}
                              />
                            </td>
                            <td className={cn(table.td, "text-right")}>
                              <span className="inline-flex gap-1">
                                <button
                                  type="button"
                                  onClick={() => setEditing(g)}
                                  aria-label={t.edit}
                                  title={t.edit}
                                  className={rowButton}
                                >
                                  <Pencil className="h-4 w-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeleting(g)}
                                  aria-label={t.delete}
                                  title={t.delete}
                                  className={cn(
                                    rowButton,
                                    "text-destructive hover:bg-destructive/5",
                                  )}
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      <GuideDialog value={editing} category={newCategory} onClose={() => setEditing(null)} />
      <DeleteDialog value={deleting} onClose={() => setDeleting(null)} />
    </div>
  );
}

function DeleteDialog({ value, onClose }: { value: AdminGuide | null; onClose: () => void }) {
  const remove = useDeleteGuide();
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

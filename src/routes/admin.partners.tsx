import { createFileRoute } from "@tanstack/react-router";
import {
  ArrowDown,
  ArrowUp,
  ExternalLink,
  Globe,
  Instagram,
  Loader2,
  Pencil,
  Plus,
  Send,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { AdminPageHeader, rowButton, table, TableMessage } from "@/components/admin/AdminUi";
import { PartnerDialog } from "@/components/admin/partners/PartnerDialog";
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
import {
  partnerPayload,
  useAdminPartners,
  useDeletePartner,
  useReorderPartners,
  useSavePartner,
  type Partner,
} from "@/lib/partners";
import { cn } from "@/lib/utils";
import { staffHead } from "@/lib/seo";

const t = staffTexts.admin.partners;
const errorMessage = (e: unknown) => errorText(e) || ru.auth.errors.generic;

export const Route = createFileRoute("/admin/partners")({
  head: staffHead((s) => `${s.admin.partners.title} — Tourricon`),
  component: PartnersAdminPage,
});

/** /admin/partners (docs/partners.md): the logos under the home hero and their pages. */
function PartnersAdminPage() {
  const partners = useAdminPartners();
  const reorder = useReorderPartners();
  const [editing, setEditing] = useState<Partner | "new" | null>(null);
  const [deleting, setDeleting] = useState<Partner | null>(null);
  const rows = partners.data ?? [];

  // Swaps a partner with its neighbour and saves the whole order.
  const move = (index: number, by: -1 | 1) => {
    const ids = rows.map((p) => p.id);
    const other = index + by;
    if (other < 0 || other >= ids.length) return;
    [ids[index], ids[other]] = [ids[other]!, ids[index]!];
    reorder.mutate(ids, { onError: (e) => toast.error(errorMessage(e)) });
  };

  return (
    <div>
      <AdminPageHeader title={t.title} count={partners.data?.length}>
        <div className="flex flex-wrap gap-2">
          <a
            href="/partners"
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

      {partners.isPending ? (
        <TableSkeleton />
      ) : partners.isError ? (
        <ErrorBlock onRetry={() => void partners.refetch()} />
      ) : (
        <div className={table.wrap}>
          <table className={table.table}>
            <thead>
              <tr>
                <th className={cn(table.th, "w-24")}>{t.columns.order}</th>
                <th className={table.th}>{t.columns.logo}</th>
                <th className={table.th}>{t.columns.name}</th>
                <th className={cn(table.th, "hidden md:table-cell")}>{t.columns.slug}</th>
                <th className={table.th}>{t.columns.links}</th>
                <th className={table.th}>{t.columns.shown}</th>
                <th className={table.th}>
                  <span className="sr-only">{t.columns.actions}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <TableMessage colSpan={7}>{t.empty}</TableMessage>
              ) : (
                rows.map((p, i) => (
                  <tr key={p.id} className={table.row}>
                    <td className={table.td}>
                      <span className="inline-flex gap-1">
                        <button
                          type="button"
                          onClick={() => move(i, -1)}
                          disabled={i === 0 || reorder.isPending}
                          aria-label={t.moveUp.replace("{name}", p.name)}
                          title={t.up}
                          className={cn(rowButton, "text-foreground hover:bg-secondary")}
                        >
                          <ArrowUp className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => move(i, 1)}
                          disabled={i === rows.length - 1 || reorder.isPending}
                          aria-label={t.moveDown.replace("{name}", p.name)}
                          title={t.down}
                          className={cn(rowButton, "text-foreground hover:bg-secondary")}
                        >
                          <ArrowDown className="h-4 w-4" />
                        </button>
                      </span>
                    </td>
                    <td className={table.td}>
                      <span className="flex h-12 w-24 items-center justify-center rounded-[8px] border border-border bg-background p-1.5">
                        <img
                          src={p.logo_url}
                          alt=""
                          loading="lazy"
                          className="max-h-full max-w-full object-contain"
                        />
                      </span>
                    </td>
                    <td className={table.td}>
                      <p className="font-semibold text-foreground">{p.name}</p>
                    </td>
                    <td className={cn(table.td, "hidden md:table-cell")}>
                      <a
                        href={`/partners/${p.slug}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[13px] text-muted-foreground hover:text-primary hover:underline"
                      >
                        /partners/{p.slug}
                      </a>
                    </td>
                    <td className={table.td}>
                      <LinkIcons partner={p} />
                    </td>
                    <td className={table.td}>
                      <ShownSwitch partner={p} />
                    </td>
                    <td className={cn(table.td, "text-right")}>
                      <span className="inline-flex gap-1">
                        <button
                          type="button"
                          onClick={() => setEditing(p)}
                          className={cn(rowButton, "text-primary hover:bg-secondary")}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          {t.edit}
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleting(p)}
                          className={cn(rowButton, "text-destructive hover:bg-destructive/10")}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          {t.delete}
                        </button>
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      <PartnerDialog value={editing} onClose={() => setEditing(null)} />
      <DeleteDialog partner={deleting} onClose={() => setDeleting(null)} />
    </div>
  );
}

function LinkIcons({ partner: p }: { partner: Partner }) {
  const links = [
    { href: p.website_url, label: ru.partners.website, icon: Globe },
    { href: p.instagram_url, label: ru.partners.instagram, icon: Instagram },
    { href: p.telegram_url, label: ru.partners.telegram, icon: Send },
  ].filter((l) => l.href);
  if (links.length === 0) return <span className="text-muted-foreground">—</span>;
  return (
    <span className="inline-flex gap-1">
      {links.map(({ href, label, icon: Icon }) => (
        <a
          key={label}
          href={href!}
          target="_blank"
          rel="noopener noreferrer"
          title={`${label}: ${href}`}
          aria-label={`${label}: ${href}`}
          className="inline-flex h-11 lg:h-8 w-11 lg:w-8 items-center justify-center rounded-[8px] text-muted-foreground transition-colors duration-150 hover:bg-secondary hover:text-primary"
        >
          <Icon className="h-4 w-4" />
        </a>
      ))}
    </span>
  );
}

/** Shown on the site or hidden: saves the partner with the new flag. */
function ShownSwitch({ partner: p }: { partner: Partner }) {
  const save = useSavePartner();
  return (
    <Switch
      checked={p.is_active}
      disabled={save.isPending}
      aria-label={t.showLabel.replace("{name}", p.name)}
      onCheckedChange={(v) =>
        save.mutate(
          { id: p.id, payload: { ...partnerPayload(p), is_active: v } },
          {
            onSuccess: () =>
              toast.success((v ? t.shownNow : t.hiddenNow).replace("{name}", p.name)),
            onError: (e) => toast.error(errorMessage(e)),
          },
        )
      }
    />
  );
}

function DeleteDialog({ partner, onClose }: { partner: Partner | null; onClose: () => void }) {
  const remove = useDeletePartner();
  // Keep the name while the dialog animates closed.
  const [last, setLast] = useState(partner);
  if (partner && partner !== last) setLast(partner);
  const shown = partner ?? last;

  const confirm = () => {
    if (!partner) return;
    remove.mutate(partner.id, {
      onSuccess: () => {
        toast.success(t.deleted);
        onClose();
      },
      onError: (e) => toast.error(errorMessage(e)),
    });
  };

  return (
    <AlertDialog open={!!partner} onOpenChange={(v) => !v && !remove.isPending && onClose()}>
      <AlertDialogContent className="max-w-[460px] rounded-[16px]">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-[20px]">
            {t.deleteTitle.replace("{name}", shown?.name ?? "")}
          </AlertDialogTitle>
          <AlertDialogDescription className="text-[15px]">{t.deleteText}</AlertDialogDescription>
        </AlertDialogHeader>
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
            className="inline-flex h-11 lg:h-10 items-center justify-center gap-2 rounded-[10px] bg-destructive px-4 text-[14px] font-semibold text-destructive-foreground transition-colors duration-150 hover:bg-destructive/90 disabled:opacity-60"
          >
            {remove.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {t.deleteConfirm}
          </button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

import { createFileRoute, Link } from "@tanstack/react-router";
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
import { AdminPageHeader, dialogButton, rowButton, Tag } from "@/components/admin/AdminUi";
import {
  PartnerFormDialog,
  type PartnerEditor,
} from "@/components/admin/partners/PartnerFormDialog";
import { FormAlert } from "@/components/auth/AuthForm";
import { ErrorBlock, LoadingBlock } from "@/components/LoadingBlock";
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
import { errorText } from "@/lib/errors";
import {
  partnerToDraft,
  useAdminPartners,
  useDeletePartner,
  useReorderPartners,
  useSavePartner,
  type Partner,
} from "@/lib/partners";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/admin/partners")({
  component: AdminPartnersPage,
});

const t = ru.admin.partners;

/** Partners: the logos under the home hero and their pages (docs/partners.md). */
function AdminPartnersPage() {
  const partners = useAdminPartners();
  const reorder = useReorderPartners();
  const toggle = useSavePartner();
  const [editor, setEditor] = useState<PartnerEditor>(null);
  const [deleting, setDeleting] = useState<Partner | null>(null);

  const move = (list: Partner[], index: number, by: -1 | 1) => {
    const ids = list.map((p) => p.id);
    const [id] = ids.splice(index, 1);
    ids.splice(index + by, 0, id!);
    reorder.mutate(ids, { onError: () => toast.error(t.reorderFailed) });
  };

  const setShown = (p: Partner, shown: boolean) =>
    toggle.mutate(
      { id: p.id, draft: { ...partnerToDraft(p), is_active: shown } },
      { onError: (err) => toast.error(errorText(err) || ru.auth.errors.generic) },
    );

  return (
    <div className="flex flex-col gap-4">
      <AdminPageHeader title={t.title} count={partners.data?.length}>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/partners"
            target="_blank"
            className="inline-flex min-h-10 items-center gap-1.5 px-2 text-[14px] font-semibold text-primary hover:underline"
          >
            {t.openSite}
            <ExternalLink className="h-4 w-4" />
          </Link>
          <button
            type="button"
            onClick={() => setEditor({ partner: null })}
            className={cn(dialogButton, "bg-primary text-primary-foreground hover:bg-primary/90")}
          >
            <Plus className="h-4 w-4" />
            {t.add}
          </button>
        </div>
      </AdminPageHeader>
      <p className="-mt-3 text-[14px] text-muted-foreground">{t.lead}</p>

      {partners.isPending ? (
        <LoadingBlock />
      ) : partners.isError ? (
        <ErrorBlock onRetry={() => void partners.refetch()} />
      ) : partners.data.length === 0 ? (
        <p className="rounded-[12px] border border-dashed border-border bg-card px-4 py-10 text-center text-[14px] text-muted-foreground">
          {t.empty}
        </p>
      ) : (
        <ol className="flex flex-col overflow-hidden rounded-[12px] border border-border bg-card shadow-[var(--shadow-card)]">
          {partners.data.map((p, i, list) => (
            <li
              key={p.id}
              className={cn(
                "flex flex-wrap items-center gap-3 border-b border-border px-3 py-3 last:border-b-0 md:flex-nowrap",
                !p.is_active && "bg-muted/40",
              )}
            >
              <div className="flex shrink-0 flex-col">
                <button
                  type="button"
                  onClick={() => move(list, i, -1)}
                  disabled={i === 0 || reorder.isPending}
                  aria-label={`${t.up}: ${p.name}`}
                  className={cn(
                    rowButton,
                    "h-8 px-2 text-muted-foreground hover:bg-secondary lg:h-7",
                  )}
                >
                  <ArrowUp className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => move(list, i, 1)}
                  disabled={i === list.length - 1 || reorder.isPending}
                  aria-label={`${t.down}: ${p.name}`}
                  className={cn(
                    rowButton,
                    "h-8 px-2 text-muted-foreground hover:bg-secondary lg:h-7",
                  )}
                >
                  <ArrowDown className="h-4 w-4" />
                </button>
              </div>
              <span className="flex h-14 w-24 shrink-0 items-center justify-center rounded-[10px] border border-border bg-background p-2">
                <img
                  src={p.logo_url}
                  alt=""
                  loading="lazy"
                  className="max-h-full max-w-full object-contain"
                />
              </span>
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 font-semibold text-foreground">
                  {p.name}
                  {p.is_active ? null : <Tag>{t.hidden}</Tag>}
                </p>
                <p className="flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
                  /partners/{p.slug}
                  {p.website_url ? <Globe className="h-3.5 w-3.5" aria-label={t.website} /> : null}
                  {p.instagram_url ? (
                    <Instagram className="h-3.5 w-3.5" aria-label={t.instagram} />
                  ) : null}
                  {p.telegram_url ? <Send className="h-3.5 w-3.5" aria-label={t.telegram} /> : null}
                </p>
              </div>
              <div className="flex w-full items-center justify-end gap-1 md:w-auto">
                <label className="mr-2 flex items-center gap-2 text-[13px] font-semibold text-muted-foreground">
                  <Switch
                    checked={p.is_active}
                    disabled={toggle.isPending}
                    onCheckedChange={(v) => setShown(p, v)}
                    aria-label={`${p.is_active ? t.hide : t.show}: ${p.name}`}
                  />
                  {p.is_active ? t.shown : t.hidden}
                </label>
                {p.is_active ? (
                  <Link
                    to="/partners/$slug"
                    params={{ slug: p.slug }}
                    target="_blank"
                    aria-label={`${t.open}: ${p.name}`}
                    title={t.open}
                    className={cn(rowButton, "px-2 text-muted-foreground hover:bg-secondary")}
                  >
                    <ExternalLink className="h-4 w-4" />
                  </Link>
                ) : null}
                <button
                  type="button"
                  onClick={() => setEditor({ partner: p })}
                  className={cn(rowButton, "text-primary hover:bg-secondary")}
                >
                  <Pencil className="h-4 w-4" />
                  {t.edit}
                </button>
                <button
                  type="button"
                  onClick={() => setDeleting(p)}
                  aria-label={`${t.delete}: ${p.name}`}
                  title={t.delete}
                  className={cn(rowButton, "px-2 text-destructive hover:bg-destructive/5")}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </li>
          ))}
        </ol>
      )}

      <PartnerFormDialog editor={editor} onClose={() => setEditor(null)} />
      <DeletePartnerDialog partner={deleting} onClose={() => setDeleting(null)} />
    </div>
  );
}

function DeletePartnerDialog({
  partner,
  onClose,
}: {
  partner: Partner | null;
  onClose: () => void;
}) {
  const remove = useDeletePartner();
  const [error, setError] = useState<string | null>(null);

  const confirm = () => {
    if (!partner) return;
    setError(null);
    remove.mutate(partner.id, {
      onSuccess: () => {
        toast.success(t.deleted);
        onClose();
      },
      onError: (err) => setError(errorText(err) || ru.auth.errors.generic),
    });
  };

  return (
    <AlertDialog
      open={!!partner}
      onOpenChange={(v) => {
        if (v || remove.isPending) return;
        setError(null);
        onClose();
      }}
    >
      <AlertDialogContent className="max-w-[440px] rounded-[16px]">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-[20px]">
            {t.deleteTitle.replace("{name}", partner?.name ?? "")}
          </AlertDialogTitle>
          <AlertDialogDescription className="text-[15px]">{t.deleteText}</AlertDialogDescription>
        </AlertDialogHeader>
        {error ? <FormAlert>{error}</FormAlert> : null}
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
            className="inline-flex h-10 items-center justify-center gap-2 rounded-[10px] bg-destructive px-4 text-[14px] font-semibold text-destructive-foreground transition-colors duration-150 hover:bg-destructive/90 disabled:opacity-60"
          >
            {remove.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {t.delete}
          </button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

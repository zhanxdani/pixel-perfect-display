import {
  ArrowDown,
  ArrowUp,
  Globe,
  Instagram,
  Linkedin,
  Pencil,
  Plus,
  Send,
  Trash2,
  UserRound,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { rowButton, table, TableMessage } from "@/components/admin/AdminUi";
import { fillText } from "@/components/admin/about/AboutAdminUi";
import { MemberDialog } from "@/components/admin/about/MemberDialog";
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
import {
  memberPayload,
  useDeleteAboutMember,
  useReorderAboutMembers,
  useSaveAboutMember,
  type AboutMemberRow,
} from "@/lib/about";
import { errorText } from "@/lib/errors";
import { cn } from "@/lib/utils";

const t = staffTexts.admin.about.team;
const errorMessage = (e: unknown) => errorText(e) || ru.auth.errors.generic;

/** «Команда»: the list in its order, show toggles, the member dialog and deletion. */
export function TeamTab({
  members,
  founderId,
}: {
  members: AboutMemberRow[];
  founderId: string | null;
}) {
  const reorder = useReorderAboutMembers();
  const [editing, setEditing] = useState<AboutMemberRow | "new" | null>(null);
  const [deleting, setDeleting] = useState<AboutMemberRow | null>(null);
  // Both groups in one order: the function takes every member once.
  const rows = [...members].sort(
    (x, y) => x.sort_order - y.sort_order || x.name_ru.localeCompare(y.name_ru, "ru"),
  );

  const move = (index: number, by: -1 | 1) => {
    const ids = rows.map((m) => m.id);
    const other = index + by;
    if (other < 0 || other >= ids.length) return;
    [ids[index], ids[other]] = [ids[other]!, ids[index]!];
    reorder.mutate(ids, {
      onSuccess: () => toast.success(t.orderSaved),
      onError: (e) => toast.error(errorMessage(e)),
    });
  };

  return (
    <div>
      <div className="mb-4 flex justify-end">
        <button
          type="button"
          onClick={() => setEditing("new")}
          className="inline-flex h-11 lg:h-10 items-center gap-2 rounded-[10px] bg-primary px-4 text-[14px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
        >
          <Plus className="h-4 w-4" />
          {t.add}
        </button>
      </div>
      <div className={table.wrap}>
        <table className={table.table}>
          <thead>
            <tr>
              <th className={cn(table.th, "w-24")}>{t.columns.order}</th>
              <th className={table.th}>{t.columns.photo}</th>
              <th className={table.th}>{t.columns.name}</th>
              <th className={cn(table.th, "hidden md:table-cell")}>{t.columns.group}</th>
              <th className={cn(table.th, "hidden md:table-cell")}>{t.columns.links}</th>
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
              rows.map((m, i) => (
                <tr key={m.id} className={table.row}>
                  <td className={table.td}>
                    <span className="inline-flex gap-1">
                      <button
                        type="button"
                        onClick={() => move(i, -1)}
                        disabled={i === 0 || reorder.isPending}
                        aria-label={fillText(t.moveUp, { name: m.name_ru })}
                        title={t.up}
                        className={cn(rowButton, "text-foreground hover:bg-secondary")}
                      >
                        <ArrowUp className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => move(i, 1)}
                        disabled={i === rows.length - 1 || reorder.isPending}
                        aria-label={fillText(t.moveDown, { name: m.name_ru })}
                        title={t.down}
                        className={cn(rowButton, "text-foreground hover:bg-secondary")}
                      >
                        <ArrowDown className="h-4 w-4" />
                      </button>
                    </span>
                  </td>
                  <td className={table.td}>
                    <span className="flex h-12 w-12 items-center justify-center overflow-hidden rounded-full border border-border bg-background">
                      {m.photo_url ? (
                        <img
                          src={m.photo_url}
                          alt=""
                          loading="lazy"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <UserRound className="h-5 w-5 text-muted-foreground" />
                      )}
                    </span>
                  </td>
                  <td className={table.td}>
                    <p className="font-semibold text-foreground">
                      {m.name_ru}
                      {m.id === founderId ? (
                        <span className="ml-2 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary">
                          {t.founderBadge}
                        </span>
                      ) : null}
                    </p>
                    {m.role_ru ? (
                      <p className="text-[13px] text-muted-foreground">{m.role_ru}</p>
                    ) : null}
                  </td>
                  <td className={cn(table.td, "hidden md:table-cell")}>
                    {t.groups[m.member_group]}
                  </td>
                  <td className={cn(table.td, "hidden md:table-cell")}>
                    <LinkIcons member={m} />
                  </td>
                  <td className={table.td}>
                    <ShownSwitch member={m} />
                  </td>
                  <td className={cn(table.td, "text-right")}>
                    <span className="inline-flex gap-1">
                      <button
                        type="button"
                        onClick={() => setEditing(m)}
                        className={cn(rowButton, "text-primary hover:bg-secondary")}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        {t.edit}
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleting(m)}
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
      <MemberDialog value={editing} onClose={() => setEditing(null)} />
      <DeleteDialog member={deleting} onClose={() => setDeleting(null)} />
    </div>
  );
}

function LinkIcons({ member: m }: { member: AboutMemberRow }) {
  const links = [
    { href: m.linkedin_url, label: "LinkedIn", icon: Linkedin },
    { href: m.telegram_url, label: "Telegram", icon: Send },
    { href: m.instagram_url, label: "Instagram", icon: Instagram },
    { href: m.website_url, label: ru.partners.website, icon: Globe },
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
          aria-label={label}
          title={label}
          className="flex h-11 lg:h-8 w-11 lg:w-8 items-center justify-center rounded-[8px] text-muted-foreground hover:bg-secondary hover:text-primary"
        >
          <Icon className="h-4 w-4" />
        </a>
      ))}
    </span>
  );
}

function ShownSwitch({ member: m }: { member: AboutMemberRow }) {
  const save = useSaveAboutMember();
  return (
    <Switch
      checked={m.is_active}
      disabled={save.isPending}
      aria-label={fillText(t.showLabel, { name: m.name_ru })}
      onCheckedChange={(v) =>
        save.mutate(
          { id: m.id, payload: { ...memberPayload(m), is_active: v } },
          { onError: (e) => toast.error(errorMessage(e)) },
        )
      }
    />
  );
}

function DeleteDialog({ member, onClose }: { member: AboutMemberRow | null; onClose: () => void }) {
  const remove = useDeleteAboutMember();
  const [last, setLast] = useState(member);
  if (member && member !== last) setLast(member);
  const shown = member ?? last;
  return (
    <AlertDialog open={!!member} onOpenChange={(v) => !v && !remove.isPending && onClose()}>
      <AlertDialogContent className="rounded-[16px]">
        <AlertDialogHeader>
          <AlertDialogTitle>
            {fillText(t.deleteTitle, { name: shown?.name_ru ?? "" })}
          </AlertDialogTitle>
          <AlertDialogDescription>{t.deleteText}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={remove.isPending}>{t.cancel}</AlertDialogCancel>
          <button
            type="button"
            disabled={remove.isPending}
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

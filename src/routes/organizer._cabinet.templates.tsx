import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowDown, ArrowLeft, ArrowUp, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { ErrorBlock } from "@/components/LoadingBlock";
import { ListSkeleton } from "@/components/Skeletons";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type { SiteLang } from "@/i18n";
import staffTexts from "@/i18n/staffTexts";
import { errorText } from "@/lib/errors";
import {
  REPLY_BODY_MAX,
  REPLY_TEMPLATES_MAX,
  REPLY_TITLE_MAX,
  useEditReplyTemplates,
  useReplyTemplates,
  type ReplyTemplate,
  type ReplyTemplateEdit,
} from "@/lib/replyTemplates";
import { staffHead } from "@/lib/seo";
import { useFlag } from "@/lib/siteFlags";
import { useRememberedLang } from "@/i18n/cabinet";

const tt = staffTexts.replyTemplates;
const t = tt.page;

/*
 * «Шаблоны ответов» of the organizer's cabinet (docs/booking-chat.md,
 * «Шаблоны ответов»): the templates «Шаблоны» in a booking's chat inserts.
 * Until the first change the list is the starter set from the dictionary; the
 * first change saves it together with the change. Behind the flag
 * reply_templates. Russian, like the rest of the cabinet.
 */
export const Route = createFileRoute("/organizer/_cabinet/templates")({
  head: staffHead((s) => `${s.replyTemplates.page.seoTitle} — Tourricon`),
  component: TemplatesPage,
});

const LANGS: SiteLang[] = ["ru", "en", "ky"];

function TemplatesPage() {
  const on = useFlag("reply_templates");
  return (
    <div className="flex flex-col gap-6">
      <Link
        to="/organizer/bookings"
        className="inline-flex items-center gap-1.5 self-start text-[14px] font-semibold text-primary hover:underline"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden />
        {t.back}
      </Link>
      <h1 className="h2-display text-foreground">{t.title}</h1>
      {on ? (
        <Templates />
      ) : (
        <p className="text-[15px] text-muted-foreground" data-testid="reply-templates-off">
          {t.off}
        </p>
      )}
    </div>
  );
}

function Templates() {
  const list = useReplyTemplates();
  const edit = useEditReplyTemplates(list.data);
  const lang = useRememberedLang();
  const [editing, setEditing] = useState<string | "new" | null>(null);
  // The template to delete; kept while the dialog closes, so its title stays.
  const [removing, setRemoving] = useState<ReplyTemplate | null>(null);
  const [confirm, setConfirm] = useState(false);

  if (list.isPending) return <ListSkeleton />;
  if (list.isError || !list.data) return <ErrorBlock onRetry={() => void list.refetch()} />;
  const { started, templates } = list.data;
  const full = templates.length >= REPLY_TEMPLATES_MAX;

  const run = (change: ReplyTemplateEdit, done: string, after?: () => void) =>
    edit.mutate(change, {
      onSuccess: () => {
        toast.success(done);
        after?.();
      },
      onError: (e) => toast.error(errorText(e) || t.errorGeneric),
    });
  const move = (index: number, by: -1 | 1) => {
    const ids = templates.map((x) => x.id);
    const [id] = ids.splice(index, 1);
    ids.splice(index + by, 0, id!);
    run({ kind: "order", ids }, t.saved);
  };

  return (
    <div className="flex max-w-[720px] flex-col gap-5">
      <p className="text-[15px] text-muted-foreground">{t.intro}</p>
      <div className="rounded-[16px] border border-border bg-secondary/50 p-4 text-[14px] text-foreground">
        <p className="font-semibold">{t.placeholders}</p>
        <ul className="mt-1.5 flex flex-col gap-0.5 text-muted-foreground">
          <li>{t.placeholderHelp.name}</li>
          <li>{t.placeholderHelp.tour}</li>
          <li>{t.placeholderHelp.date}</li>
          <li>{t.placeholderHelp.point}</li>
        </ul>
        <p className="mt-1.5 text-muted-foreground">{t.aliases}</p>
      </div>
      {!started ? (
        <p
          data-testid="reply-templates-starter"
          className="rounded-[12px] border border-primary/30 bg-primary/5 px-4 py-3 text-[14px] text-foreground"
        >
          {t.starterNote}
        </p>
      ) : null}

      <div className="flex items-center justify-between gap-3">
        <p className="text-[14px] text-muted-foreground" data-testid="reply-templates-count">
          {t.count
            .replace("{n}", String(templates.length))
            .replace("{max}", String(REPLY_TEMPLATES_MAX))}
        </p>
        {edit.isPending ? <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /> : null}
      </div>

      <ul className="flex flex-col gap-3">
        {templates.map((x, i) => (
          <li
            key={x.id}
            data-testid="reply-template-item"
            className="rounded-[16px] border border-border bg-card p-4 shadow-[var(--shadow-card)]"
          >
            {editing === x.id ? (
              <TemplateForm
                initial={x}
                pending={edit.isPending}
                onCancel={() => setEditing(null)}
                onSave={(v) =>
                  run({ kind: "save", id: x.id, ...v }, t.saved, () => setEditing(null))
                }
              />
            ) : (
              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <p className="flex items-center gap-2 text-[16px] font-bold text-foreground">
                    {x.title}
                    <span className="rounded-full bg-secondary px-2 py-0.5 text-[11px] font-bold text-muted-foreground">
                      {tt.langShort[x.lang]}
                    </span>
                  </p>
                  <div className="flex items-center gap-1">
                    <IconButton
                      label={t.up}
                      disabled={i === 0 || edit.isPending}
                      onClick={() => move(i, -1)}
                    >
                      <ArrowUp className="h-4 w-4" />
                    </IconButton>
                    <IconButton
                      label={t.down}
                      disabled={i === templates.length - 1 || edit.isPending}
                      onClick={() => move(i, 1)}
                    >
                      <ArrowDown className="h-4 w-4" />
                    </IconButton>
                    <IconButton label={t.editItem} onClick={() => setEditing(x.id)}>
                      <Pencil className="h-4 w-4" />
                    </IconButton>
                    <IconButton
                      label={t.remove}
                      onClick={() => {
                        setRemoving(x);
                        setConfirm(true);
                      }}
                    >
                      <Trash2 className="h-4 w-4" />
                    </IconButton>
                  </div>
                </div>
                <p className="whitespace-pre-wrap break-words text-[14px] text-muted-foreground">
                  {x.body}
                </p>
              </div>
            )}
          </li>
        ))}
      </ul>

      {editing === "new" ? (
        <div className="rounded-[16px] border border-primary/30 bg-card p-4 shadow-[var(--shadow-card)]">
          <TemplateForm
            initial={{ title: "", body: "", lang }}
            pending={edit.isPending}
            onCancel={() => setEditing(null)}
            onSave={(v) => run({ kind: "save", id: null, ...v }, t.saved, () => setEditing(null))}
          />
        </div>
      ) : full ? (
        <p className="text-[14px] text-muted-foreground" data-testid="reply-templates-limit">
          {t.limit.replace("{max}", String(REPLY_TEMPLATES_MAX))}
        </p>
      ) : (
        <button
          type="button"
          onClick={() => setEditing("new")}
          data-testid="reply-template-add"
          className="inline-flex h-11 items-center gap-2 self-start rounded-[12px] border border-dashed border-primary/50 bg-card px-4 text-[15px] font-semibold text-primary transition-colors duration-150 hover:bg-secondary"
        >
          <Plus className="h-4 w-4" aria-hidden />
          {t.add}
        </button>
      )}

      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t.removeConfirm.replace("{title}", removing?.title ?? "")}
            </AlertDialogTitle>
            <AlertDialogDescription>{removing?.body.slice(0, 160)}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.cancel}</AlertDialogCancel>
            <button
              type="button"
              disabled={edit.isPending}
              onClick={() =>
                removing &&
                run({ kind: "delete", id: removing.id }, t.removed, () => setConfirm(false))
              }
              className="inline-flex h-10 items-center justify-center rounded-[12px] bg-destructive px-4 text-[14px] font-semibold text-white transition-colors duration-150 hover:bg-destructive/90 disabled:opacity-50"
            >
              {t.remove}
            </button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function IconButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="inline-flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground transition-colors duration-150 hover:bg-secondary hover:text-foreground disabled:opacity-40"
    >
      {children}
    </button>
  );
}

type Fields = { title: string; body: string; lang: SiteLang };

function TemplateForm({
  initial,
  pending,
  onCancel,
  onSave,
}: {
  initial: Fields;
  pending: boolean;
  onCancel: () => void;
  onSave: (v: Fields) => void;
}) {
  const [title, setTitle] = useState(initial.title);
  const [body, setBody] = useState(initial.body);
  const [lang, setLang] = useState<SiteLang>(initial.lang);
  const ok = !!title.trim() && !!body.trim();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (ok && !pending) onSave({ title: title.trim(), body: body.trim(), lang });
  };
  const field =
    "w-full rounded-[12px] border border-input bg-card px-4 text-[16px] text-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20";
  return (
    <form onSubmit={submit} className="flex flex-col gap-3" data-testid="reply-template-form">
      <label className="flex flex-col gap-1.5">
        <span className="text-[14px] font-semibold text-foreground">{t.titleLabel}</span>
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={REPLY_TITLE_MAX}
          required
          className={`${field} h-11`}
        />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="text-[14px] font-semibold text-foreground">{t.bodyLabel}</span>
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          maxLength={REPLY_BODY_MAX}
          rows={5}
          required
          className={`${field} resize-y py-2.5`}
        />
        <span className="self-end text-[12px] text-muted-foreground">
          {body.length} / {REPLY_BODY_MAX}
        </span>
      </label>
      <label className="flex max-w-[240px] flex-col gap-1.5">
        <span className="text-[14px] font-semibold text-foreground">{t.langLabel}</span>
        <select
          value={lang}
          onChange={(e) => setLang(e.target.value as SiteLang)}
          className={`${field} h-11`}
        >
          {LANGS.map((l) => (
            <option key={l} value={l}>
              {t.langNames[l]}
            </option>
          ))}
        </select>
      </label>
      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          disabled={!ok || pending}
          className="inline-flex h-10 items-center gap-2 rounded-[12px] bg-primary px-4 text-[14px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90 disabled:opacity-50"
        >
          {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          {t.save}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex h-10 items-center rounded-[12px] border border-border bg-card px-4 text-[14px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary"
        >
          {t.cancel}
        </button>
      </div>
    </form>
  );
}

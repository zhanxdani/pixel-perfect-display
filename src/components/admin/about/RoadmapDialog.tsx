import { Loader2 } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { dialogButton } from "@/components/admin/AdminUi";
import { Field, fillText, input, LangFields, Toggle } from "@/components/admin/about/AboutAdminUi";
import { FormAlert } from "@/components/auth/AuthForm";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatDateIn } from "@/i18n";
import ru from "@/i18n/ru";
import staffTexts from "@/i18n/staffTexts";
import {
  EMPTY_ROADMAP_ITEM,
  ROADMAP_CATEGORIES,
  ROADMAP_STATUSES,
  roadmapPayload,
  TARGET_PRECISIONS,
  useSaveAboutRoadmapItem,
  type AboutRoadmapPayload,
  type AboutRoadmapRow,
  type RoadmapCategory,
  type RoadmapStatus,
  type TargetPrecision,
} from "@/lib/about";
import { errorText } from "@/lib/errors";
import { cn } from "@/lib/utils";

const t = staffTexts.admin.about.roadmap;
const f = t.form;
const errorMessage = (e: unknown) => errorText(e) || ru.auth.errors.generic;

/** Adding or editing a roadmap item. */
export function RoadmapDialog({
  value,
  onClose,
}: {
  value: AboutRoadmapRow | "new" | null;
  onClose: () => void;
}) {
  const [last, setLast] = useState(value);
  useEffect(() => {
    if (value) setLast(value);
  }, [value]);
  const shown = value ?? last;
  return (
    <Dialog open={!!value} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] max-w-[720px] overflow-y-auto rounded-[16px]">
        {shown ? (
          <RoadmapForm
            key={shown === "new" ? "new" : shown.id}
            item={shown === "new" ? null : shown}
            onClose={onClose}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function RoadmapForm({ item, onClose }: { item: AboutRoadmapRow | null; onClose: () => void }) {
  const save = useSaveAboutRoadmapItem();
  const [form, setForm] = useState<AboutRoadmapPayload>(
    item ? roadmapPayload(item) : EMPTY_ROADMAP_ITEM,
  );
  const [errors, setErrors] = useState<Partial<Record<"title" | "note", string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const set = <K extends keyof AboutRoadmapPayload>(key: K, v: AboutRoadmapPayload[K]) =>
    setForm((s) => ({ ...s, [key]: v }));
  const published = !!item?.first_published_at && !!item.promised_on;

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const payload: AboutRoadmapPayload = {
      ...form,
      title_ru: (form.title_ru ?? "").trim(),
      target_precision: form.target_date ? (form.target_precision ?? "month") : null,
      progress: form.status === "in_progress" ? form.progress : null,
      completed_on: form.status === "done" ? form.completed_on : null,
    };
    const next: typeof errors = {};
    if (!payload.title_ru || payload.title_ru.length > 100) next.title = f.titleRequired;
    if (payload.status === "changed" && !(payload.change_note_ru ?? "").trim())
      next.note = f.changeNoteRequired;
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    save.mutate(
      { id: item?.id ?? null, payload },
      {
        onSuccess: () => {
          toast.success(item ? t.saved : t.created);
          onClose();
        },
        onError: (err) => setFormError(errorMessage(err)),
      },
    );
  };

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle className="text-[20px]">
          {item ? fillText(f.editTitle, { title: item.title_ru }) : f.createTitle}
        </DialogTitle>
        <DialogDescription className="text-[14px]">
          {published
            ? `${fillText(t.promised, { date: formatDateIn("ru", item.promised_on!) })}. ${f.promisedHint}`
            : f.notPromised}
        </DialogDescription>
      </DialogHeader>
      {formError ? <FormAlert>{formError}</FormAlert> : null}

      <LangFields
        id="roadmap-title"
        label={`${f.title} *`}
        field="title"
        value={form}
        onChange={(key, v) => {
          set(key, v);
          setErrors(({ title: _t, ...rest }) => rest);
        }}
        maxLength={100}
      />
      {errors.title ? (
        <p role="alert" className="-mt-2 text-[13px] text-destructive">
          {errors.title}
        </p>
      ) : null}
      <LangFields
        id="roadmap-description"
        label={f.description}
        field="description"
        value={form}
        onChange={set}
        rows={2}
        maxLength={400}
      />

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="roadmap-status" label={f.status}>
          <select
            id="roadmap-status"
            value={form.status}
            onChange={(e) => set("status", e.target.value as RoadmapStatus)}
            className={input}
          >
            {ROADMAP_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t.groups[s]}
              </option>
            ))}
          </select>
        </Field>
        <Field id="roadmap-category" label={f.category}>
          <select
            id="roadmap-category"
            value={form.category}
            onChange={(e) => set("category", e.target.value as RoadmapCategory)}
            className={input}
          >
            {ROADMAP_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {t.categories[c]}
              </option>
            ))}
          </select>
        </Field>
        <Field id="roadmap-target" label={f.targetDate} hint={f.targetDateHint}>
          <input
            id="roadmap-target"
            type="date"
            value={form.target_date ?? ""}
            onChange={(e) => set("target_date", e.target.value || null)}
            className={input}
          />
        </Field>
        <Field id="roadmap-precision" label={f.precision}>
          <select
            id="roadmap-precision"
            value={form.target_precision ?? "month"}
            disabled={!form.target_date}
            onChange={(e) => set("target_precision", e.target.value as TargetPrecision)}
            className={input}
          >
            {TARGET_PRECISIONS.map((p) => (
              <option key={p} value={p}>
                {t.precisions[p]}
              </option>
            ))}
          </select>
        </Field>
        {form.status === "in_progress" ? (
          <Field id="roadmap-progress" label={`${f.progress}: ${form.progress ?? 0}`}>
            <input
              id="roadmap-progress"
              type="range"
              min={0}
              max={100}
              step={5}
              value={form.progress ?? 0}
              onChange={(e) => set("progress", Number(e.target.value))}
              className="h-10 w-full accent-primary"
            />
          </Field>
        ) : null}
        {form.status === "done" ? (
          <Field id="roadmap-completed" label={`${f.completedOn} *`}>
            <input
              id="roadmap-completed"
              type="date"
              value={form.completed_on ?? ""}
              onChange={(e) => set("completed_on", e.target.value || null)}
              className={input}
            />
          </Field>
        ) : null}
      </div>

      {form.status === "changed" ? (
        <>
          <LangFields
            id="roadmap-note"
            label={`${f.changeNote} *`}
            field="change_note"
            value={form}
            onChange={(key, v) => {
              set(key, v);
              setErrors(({ note: _n, ...rest }) => rest);
            }}
            rows={2}
            maxLength={300}
          />
          {errors.note ? (
            <p role="alert" className="-mt-2 text-[13px] text-destructive">
              {errors.note}
            </p>
          ) : null}
        </>
      ) : null}

      <Toggle label={f.active} checked={form.is_active} onChange={(v) => set("is_active", v)} />

      <DialogFooter className="gap-2 sm:gap-2">
        <button
          type="button"
          onClick={onClose}
          disabled={save.isPending}
          className={cn(
            dialogButton,
            "border border-border bg-card text-foreground hover:bg-secondary",
          )}
        >
          {f.cancel}
        </button>
        <button
          type="submit"
          disabled={save.isPending}
          className={cn(dialogButton, "bg-primary text-primary-foreground hover:bg-primary/90")}
        >
          {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          {item ? f.save : f.create}
        </button>
      </DialogFooter>
    </form>
  );
}

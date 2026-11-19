import { Languages, Loader2, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Field, FormAlert, SubmitButton, TextInput } from "@/components/auth/AuthForm";
import { ErrorBlock, LoadingBlock } from "@/components/LoadingBlock";
import { Section, textareaClass } from "@/components/tours/TourEditor";
import { useCabinetLang, useCabinetT } from "@/i18n/cabinet";
import { useEditableTour } from "@/lib/tours";
import {
  translationErrorMessage,
  useDeleteTourTranslation,
  useSaveTourTranslation,
  useTourTranslation,
  type TourTranslationData,
  type TourTranslationDraft,
} from "@/lib/translations";
import type { Lang } from "@/types/i18n";

/**
 * The tour's texts in another site language (upsert_tour_translation): one
 * editor per language, each in its own tab. Only texts: price, photos,
 * places and the rest come from the main version. The original is shown
 * under every field.
 */
export function TourTranslationEditor({
  tourId,
  lang,
  status,
}: {
  tourId: string;
  lang: Lang;
  status: string;
}) {
  const translation = useTourTranslation(tourId, lang);
  if (translation.isPending) return <LoadingBlock />;
  if (translation.isError || !translation.data) {
    return <ErrorBlock onRetry={() => void translation.refetch()} />;
  }
  // A new form when the saved days change (the main version was saved).
  const daysKey = translation.data.draft.days.map((d) => d.id).join(",");
  return <TranslationForm key={daysKey} tourId={tourId} status={status} data={translation.data} />;
}

/** The main version's texts, for the fields. */
type Originals = { [K in keyof Omit<TourTranslationDraft, "days">]: string };

function TranslationForm({
  tourId,
  status,
  data,
}: {
  tourId: string;
  status: string;
  data: TourTranslationData;
}) {
  const ui = useCabinetLang();
  const t = useCabinetT().tourEditor;
  const tr = t.translation;
  const save = useSaveTourTranslation();
  const remove = useDeleteTourTranslation();
  const originals = useOriginals(tourId);
  const [draft, setDraft] = useState<TourTranslationDraft>(data.draft);
  const [titleError, setTitleError] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const lang = data.lang;
  const original = data.original_language;
  // Every language's form is on the page at once: ids carry the language.
  const id = (name: string) => `tt-${lang}-${name}`;
  const published = status === "published" || status === "hidden";
  const busy = save.isPending || remove.isPending;

  const set = <K extends keyof TourTranslationDraft>(key: K, value: TourTranslationDraft[K]) => {
    setDraft((d) => ({ ...d, [key]: value }));
    if (key === "title") setTitleError(null);
  };
  const setDay = (i: number, patch: { title?: string; description?: string }) =>
    setDraft((d) => ({
      ...d,
      days: d.days.map((day, j) => (j === i ? { ...day, ...patch } : day)),
    }));

  const onSave = (e: FormEvent) => {
    e.preventDefault();
    setNotice(null);
    setConfirmRemove(false);
    const title = draft.title.trim();
    if (title.length < 3 || title.length > 120) {
      setTitleError(tr.titleRequired);
      setNotice({ tone: "error", text: tr.titleRequired });
      return;
    }
    save.mutate(
      { tourId, lang, draft },
      {
        onSuccess: () => setNotice({ tone: "success", text: tr.saved }),
        onError: (err) => setNotice({ tone: "error", text: translationErrorMessage(err, ui) }),
      },
    );
  };

  const onRemove = () => {
    setNotice(null);
    remove.mutate(
      { tourId, lang },
      {
        onSuccess: () => {
          setConfirmRemove(false);
          setDraft((d) => ({
            ...d,
            title: "",
            short_description: "",
            description: "",
            included: "",
            not_included: "",
            what_to_bring: "",
            requirements: "",
            days: d.days.map((day) => ({ ...day, title: "", description: "" })),
          }));
          setNotice({ tone: "success", text: tr.removed });
        },
        onError: (err) => setNotice({ tone: "error", text: translationErrorMessage(err, ui) }),
      },
    );
  };

  const o = originals.data;

  return (
    <form onSubmit={onSave} noValidate lang={lang} className="flex flex-col gap-6">
      <div className="flex flex-col gap-3" lang={ui}>
        <p className="text-[15px] text-muted-foreground">
          {tr.intro} {tr.emptyHint}
        </p>
        {data.source === "auto" ? (
          <Note>{tr.autoNote}</Note>
        ) : data.source === null ? (
          <Note>{tr.noneNote}</Note>
        ) : null}
        {published ? <Note>{tr.publishedNote}</Note> : null}
      </div>

      <Section title={t.sections.main}>
        <Field id={id("title")} label={t.title} error={titleError ?? undefined}>
          <TextInput
            id={id("title")}
            value={draft.title}
            maxLength={120}
            onChange={(e) => set("title", e.target.value)}
            aria-invalid={!!titleError}
          />
          <Original lang={original} text={o?.title} />
        </Field>
        <Field id={id("short")} label={t.shortDescription}>
          <textarea
            id={id("short")}
            rows={2}
            maxLength={300}
            value={draft.short_description}
            onChange={(e) => set("short_description", e.target.value)}
            className={textareaClass}
          />
          <Original lang={original} text={o?.short_description} />
        </Field>
        <Field id={id("descr")} label={t.description}>
          <textarea
            id={id("descr")}
            rows={7}
            maxLength={5000}
            value={draft.description}
            onChange={(e) => set("description", e.target.value)}
            className={textareaClass}
          />
          <Original lang={original} text={o?.description} />
        </Field>
        <Field id={id("req")} label={t.requirements}>
          <textarea
            id={id("req")}
            rows={3}
            maxLength={2000}
            value={draft.requirements}
            onChange={(e) => set("requirements", e.target.value)}
            className={textareaClass}
          />
          <Original lang={original} text={o?.requirements} />
        </Field>
      </Section>

      <Section title={t.sections.program}>
        <p className="text-[14px] text-muted-foreground" lang={ui}>
          {draft.days.length > 0 ? tr.daysHint : tr.noDays}
        </p>
        {draft.days.map((day, i) => (
          <fieldset
            key={day.id}
            className="flex flex-col gap-4 rounded-[12px] border border-border p-4"
          >
            <legend className="px-1 text-[15px] font-semibold text-foreground" lang={ui}>
              {tr.day.replace("{n}", String(day.day_number))}
            </legend>
            <Field id={id(`day-${day.id}-title`)} label={t.dayTitle}>
              <TextInput
                id={id(`day-${day.id}-title`)}
                value={day.title}
                maxLength={200}
                onChange={(e) => setDay(i, { title: e.target.value })}
              />
              <Original lang={original} text={day.original_title} />
            </Field>
            <Field id={id(`day-${day.id}-descr`)} label={t.dayDescription}>
              <textarea
                id={id(`day-${day.id}-descr`)}
                rows={3}
                maxLength={3000}
                value={day.description}
                onChange={(e) => setDay(i, { description: e.target.value })}
                className={textareaClass}
              />
              <Original lang={original} text={day.original_description} />
            </Field>
          </fieldset>
        ))}
      </Section>

      <Section title={t.sections.details}>
        <div className="grid gap-5 md:grid-cols-3">
          {(
            [
              ["included", t.included],
              ["not_included", t.notIncluded],
              ["what_to_bring", t.whatToBring],
            ] as const
          ).map(([key, label]) => (
            <Field key={key} id={id(key)} label={label} hint={t.listHint}>
              <textarea
                id={id(key)}
                rows={5}
                value={draft[key]}
                onChange={(e) => set(key, e.target.value)}
                className={textareaClass}
              />
              <Original lang={original} text={o?.[key]} />
            </Field>
          ))}
        </div>
      </Section>

      <div
        lang={ui}
        className="sticky bottom-[var(--tabbar-offset)] z-10 -mx-5 flex flex-col gap-3 border-t border-border bg-background/95 px-5 py-4 backdrop-blur md:mx-0 md:rounded-[16px] md:border md:bg-card md:px-6"
      >
        {notice ? <FormAlert tone={notice.tone}>{notice.text}</FormAlert> : null}
        <div className="flex items-center gap-3">
          <SubmitButton
            loading={save.isPending}
            disabled={busy}
            className="flex-1 sm:w-auto sm:flex-none sm:px-6"
          >
            {tr.save}
          </SubmitButton>
          {data.source !== null && !confirmRemove ? (
            <button
              type="button"
              onClick={() => setConfirmRemove(true)}
              disabled={busy}
              aria-label={tr.remove}
              className="inline-flex h-12 shrink-0 items-center justify-center gap-2 rounded-[12px] px-3 text-[15px] font-semibold text-destructive transition-colors duration-150 hover:bg-destructive/5 disabled:opacity-60 sm:ml-auto sm:px-4"
            >
              <Trash2 className="h-4 w-4" />
              <span className="hidden sm:inline">{tr.remove}</span>
            </button>
          ) : null}
        </div>
        {confirmRemove ? (
          <div className="flex flex-col gap-3 rounded-[12px] border border-destructive/30 bg-destructive/5 p-4 sm:flex-row sm:items-center">
            <p className="text-[15px] text-foreground">{tr.removeConfirm}</p>
            <div className="flex gap-2 sm:ml-auto">
              <button
                type="button"
                onClick={() => setConfirmRemove(false)}
                disabled={busy}
                className="inline-flex h-10 items-center rounded-[10px] border border-border bg-card px-4 text-[14px] font-semibold text-foreground hover:bg-secondary disabled:opacity-60"
              >
                {tr.cancel}
              </button>
              <button
                type="button"
                onClick={onRemove}
                disabled={busy}
                className="inline-flex h-10 items-center gap-2 rounded-[10px] bg-destructive px-4 text-[14px] font-semibold text-destructive-foreground hover:bg-destructive/90 disabled:opacity-60"
              >
                {remove.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                {tr.removeYes}
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </form>
  );
}

function Note({ children }: { children: string }) {
  return (
    <p className="flex items-start gap-2 rounded-[12px] border border-border bg-secondary px-4 py-3 text-[15px] text-foreground">
      <Languages className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
      {children}
    </p>
  );
}

/** The main version's text under a field. */
function Original({ lang, text }: { lang: Lang; text: string | undefined }) {
  const ui = useCabinetLang();
  const t = useCabinetT().tourEditor;
  const tr = t.translation;
  if (!text?.trim()) return null;
  return (
    <p className="line-clamp-4 whitespace-pre-line rounded-[10px] bg-muted px-3 py-2 text-[14px] text-muted-foreground">
      <span className="font-semibold" lang={ui}>
        {tr.original}:{" "}
      </span>
      <span lang={lang}>{text}</span>
    </p>
  );
}

/** The saved main version's texts (the form shows them under the fields). */
function useOriginals(tourId: string) {
  const tour = useEditableTour(tourId);
  const d = tour.data;
  return {
    data: d
      ? ({
          title: d.title,
          short_description: d.short_description,
          description: d.description,
          requirements: d.requirements,
          included: d.included,
          not_included: d.not_included,
          what_to_bring: d.what_to_bring,
        } satisfies Originals)
      : undefined,
  };
}

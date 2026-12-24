import { ArrowDown, ArrowUp, ImagePlus, Loader2, Plus, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Field, LangFields } from "@/components/admin/about/AboutAdminUi";
import { dialogButton, dialogField, rowButton } from "@/components/admin/AdminUi";
import { SegmentedTabs } from "@/components/SegmentedTabs";
import { FormAlert } from "@/components/auth/AuthForm";
import { GuideBody } from "@/components/guides/GuideBody";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { SITE_LANGS, type SiteLang, useDictionary } from "@/i18n";
import ru from "@/i18n/ru";
import staffTexts from "@/i18n/staffTexts";
import { errorText } from "@/lib/errors";
import {
  blockHasText,
  emptyBlock,
  GUIDE_BLOCK_TYPES,
  GUIDE_CATEGORIES,
  GUIDE_LIMITS,
  guidePayload,
  isItemsBlock,
  previewGuide,
  removeGuideFiles,
  retypeBlock,
  uploadGuideCover,
  useSaveGuide,
  type AdminGuide,
  type GuideBlock,
  type GuideBlockType,
  type GuideCategory,
  type GuidePayload,
} from "@/lib/hikeGuides";
import { MediaFileError } from "@/lib/livingHome";
import { cn } from "@/lib/utils";

const t = staffTexts.admin.hikeGuides;
const f = t.form;
const LANG_LABELS = staffTexts.admin.about.langs;

const empty = (category: GuideCategory): GuidePayload => ({
  slug: "",
  category,
  cover_url: null,
  reviewed_by: "",
  is_published: false,
  title_ru: "",
  title_en: "",
  title_ky: "",
  summary_ru: "",
  summary_en: "",
  summary_ky: "",
  body_ru: [],
  body_en: [],
  body_ky: [],
});

/** The blocks as the database keeps them: trimmed, without the empty ones. */
const cleanBody = (blocks: GuideBlock[]): GuideBlock[] =>
  blocks.filter(blockHasText).map((b) =>
    isItemsBlock(b)
      ? {
          type: b.type,
          items: b.items.map((i) => i.trim()).filter(Boolean),
        }
      : { type: b.type, text: b.text.trim() },
  );

/**
 * Adding or editing a hike guide article (docs/hike-guides.md): the texts in
 * three languages, the body as blocks, and «Как выглядит» — the article as
 * the site and the app show it. A cover uploaded here and then not saved is
 * removed; a saved replacement removes the previous file (useSaveGuide).
 */
export function GuideDialog({
  value,
  category,
  onClose,
}: {
  /** "new", an article to edit, or null when closed. */
  value: AdminGuide | "new" | null;
  /** The category a new article starts in. */
  category: GuideCategory;
  onClose: () => void;
}) {
  // Keep the last value while the dialog animates closed.
  const [last, setLast] = useState(value);
  useEffect(() => {
    if (value) setLast(value);
  }, [value]);
  const shown = value ?? last;
  const close = useRef<() => void>(onClose);

  return (
    <Dialog open={!!value} onOpenChange={(v) => !v && close.current()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] max-w-[860px] overflow-y-auto rounded-[16px]">
        {shown ? (
          <GuideForm
            key={shown === "new" ? `new-${category}` : shown.id}
            guide={shown === "new" ? null : shown}
            category={category}
            onClose={onClose}
            registerClose={(fn) => {
              close.current = fn;
            }}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function GuideForm({
  guide,
  category,
  onClose,
  registerClose,
}: {
  guide: AdminGuide | null;
  category: GuideCategory;
  onClose: () => void;
  registerClose: (fn: () => void) => void;
}) {
  const save = useSaveGuide();
  const [form, setForm] = useState<GuidePayload>(guide ? guidePayload(guide) : empty(category));
  const [tab, setTab] = useState<"edit" | "preview">("edit");
  const [bodyLang, setBodyLang] = useState<SiteLang>("ru");
  const [previewLang, setPreviewLang] = useState<SiteLang>("ru");
  const [titleError, setTitleError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [coverBusy, setCoverBusy] = useState(false);
  const [coverError, setCoverError] = useState<string | null>(null);
  // Covers uploaded in this form: removed unless the save keeps them.
  const uploaded = useRef<string[]>([]);
  const coverInput = useRef<HTMLInputElement>(null);
  const set = <K extends keyof GuidePayload>(key: K, v: GuidePayload[K]) =>
    setForm((s) => ({ ...s, [key]: v }));

  const busy = save.isPending || coverBusy;

  // Closing without saving: the fresh uploads are not needed.
  const cancel = () => {
    if (busy) return;
    void removeGuideFiles(uploaded.current);
    onClose();
  };
  useEffect(() => {
    registerClose(cancel);
  });

  const pickCover = async (file: File) => {
    setCoverError(null);
    setCoverBusy(true);
    try {
      const url = await uploadGuideCover(file);
      const previous = form.cover_url;
      // A new file replaces a previous unsaved upload.
      if (previous && uploaded.current.includes(previous)) void removeGuideFiles([previous]);
      uploaded.current = [...uploaded.current.filter((u) => u !== previous), url];
      set("cover_url", url);
    } catch (e) {
      setCoverError(e instanceof MediaFileError ? e.message : f.uploadFailed);
    } finally {
      setCoverBusy(false);
    }
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const payload: GuidePayload = {
      ...form,
      title_ru: form.title_ru.trim(),
      slug: form.slug.trim().toLowerCase(),
      reviewed_by: form.reviewed_by.trim(),
      body_ru: cleanBody(form.body_ru),
      body_en: cleanBody(form.body_en),
      body_ky: cleanBody(form.body_ky),
    };
    if (!payload.title_ru || payload.title_ru.length > GUIDE_LIMITS.title) {
      setTitleError(f.titleRequired);
      setTab("edit");
      return;
    }
    setTitleError(null);
    save.mutate(
      { id: guide?.id ?? null, payload, discard: [guide?.cover_url, ...uploaded.current] },
      {
        onSuccess: () => {
          uploaded.current = [];
          toast.success(guide ? t.saved : t.created);
          onClose();
        },
        onError: (err) => setFormError(errorText(err) || ru.auth.errors.generic),
      },
    );
  };

  const fileButton = cn(
    dialogButton,
    "border border-border bg-card text-foreground hover:bg-secondary",
  );
  const ghostButton =
    "inline-flex h-11 lg:h-10 items-center gap-1 rounded-[10px] px-3 text-[14px] font-semibold text-muted-foreground hover:bg-secondary hover:text-foreground disabled:opacity-60";
  const bodyKey = `body_${bodyLang}` as const;

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle className="text-[20px]">
          {guide ? f.editTitle.replace("{name}", guide.title_ru ?? "") : f.createTitle}
        </DialogTitle>
        <DialogDescription className="text-[14px]">{t.hint}</DialogDescription>
      </DialogHeader>
      {formError ? <FormAlert>{formError}</FormAlert> : null}

      <div className="-mb-4">
        <SegmentedTabs
          value={tab}
          onChange={setTab}
          items={[
            { value: "edit", label: f.tabs.edit },
            { value: "preview", label: f.tabs.preview },
          ]}
        />
      </div>

      {tab === "preview" ? (
        <GuidePreview form={form} lang={previewLang} onLang={setPreviewLang} />
      ) : (
        <>
          <LangFields
            id="guide-title"
            label={`${f.title} *`}
            field="title"
            value={form}
            maxLength={GUIDE_LIMITS.title}
            onChange={(key, v) => {
              set(key, v);
              if (key === "title_ru") setTitleError(null);
            }}
          />
          {titleError ? (
            <p role="alert" className="-mt-3 text-[13px] text-destructive">
              {titleError}
            </p>
          ) : null}
          <LangFields
            id="guide-summary"
            label={f.summary}
            hint={f.summaryHint}
            field="summary"
            value={form}
            rows={2}
            maxLength={GUIDE_LIMITS.summary}
            onChange={(key, v) => set(key, v)}
          />

          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="guide-category" label={f.category}>
              <select
                id="guide-category"
                value={form.category}
                onChange={(e) => set("category", e.target.value as GuideCategory)}
                className={cn(dialogField, "h-10")}
              >
                {GUIDE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {t.categories[c]}
                  </option>
                ))}
              </select>
            </Field>
            <Field id="guide-slug" label={f.slug} hint={f.slugHint}>
              <input
                id="guide-slug"
                value={form.slug}
                maxLength={60}
                autoCapitalize="none"
                spellCheck={false}
                onChange={(e) => set("slug", e.target.value.toLowerCase())}
                className={cn(dialogField, "h-10")}
              />
            </Field>
          </div>

          <Field id="guide-reviewed" label={f.reviewedBy} hint={f.reviewedByHint}>
            <input
              id="guide-reviewed"
              value={form.reviewed_by}
              maxLength={GUIDE_LIMITS.reviewedBy}
              onChange={(e) => set("reviewed_by", e.target.value)}
              className={cn(dialogField, "h-10")}
            />
          </Field>

          {/* The cover. */}
          <div className="flex flex-col gap-1.5">
            <span id="guide-cover-label" className="text-[13px] font-semibold text-foreground">
              {f.cover}
            </span>
            <div className="flex flex-wrap items-center gap-3">
              <span className="flex h-16 w-28 shrink-0 items-center justify-center overflow-hidden rounded-[12px] border border-border bg-background">
                {coverBusy ? (
                  <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                ) : form.cover_url ? (
                  <img src={form.cover_url} alt="" className="h-full w-full object-cover" />
                ) : (
                  <ImagePlus className="h-6 w-6 text-muted-foreground" />
                )}
              </span>
              <button
                type="button"
                onClick={() => coverInput.current?.click()}
                disabled={busy}
                className={fileButton}
              >
                {coverBusy
                  ? f.uploading
                  : form.cover_url
                    ? staffTexts.admin.about.replace
                    : staffTexts.admin.about.upload}
              </button>
              {form.cover_url ? (
                <button
                  type="button"
                  onClick={() => set("cover_url", null)}
                  disabled={busy}
                  className={ghostButton}
                >
                  <X className="h-4 w-4" />
                  {staffTexts.admin.about.remove}
                </button>
              ) : null}
              <input
                ref={coverInput}
                type="file"
                accept={GUIDE_LIMITS.imageTypes.join(",")}
                className="sr-only"
                tabIndex={-1}
                aria-labelledby="guide-cover-label"
                data-testid="guide-cover-input"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) void pickCover(file);
                }}
              />
            </div>
            {coverError ? (
              <p role="alert" className="text-[13px] text-destructive">
                {coverError}
              </p>
            ) : (
              <p className="text-[13px] text-muted-foreground">{f.coverHint}</p>
            )}
          </div>

          {/* The body: one list of blocks per language. */}
          <fieldset className="flex flex-col gap-3">
            <legend className="text-[13px] font-semibold text-foreground">{f.body}</legend>
            <p className="text-[13px] text-muted-foreground">{f.bodyHint}</p>
            <div className="-mb-4" aria-label={f.bodyLang}>
              <SegmentedTabs
                value={bodyLang}
                onChange={setBodyLang}
                items={SITE_LANGS.map((l) => ({
                  value: l,
                  label: LANG_LABELS[l],
                  count: form[`body_${l}`].filter(blockHasText).length,
                }))}
              />
            </div>
            {bodyLang !== "ru" && form[bodyKey].length === 0 ? (
              <div className="flex flex-wrap items-center gap-3 text-[13px] text-muted-foreground">
                <span>{f.bodyFallback}</span>
                {form.body_ru.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => set(bodyKey, structuredClone(form.body_ru))}
                    className={cn(rowButton, "border border-border bg-card hover:bg-secondary")}
                  >
                    {f.copyFromRu}
                  </button>
                ) : null}
              </div>
            ) : null}
            <BlockEditor
              key={bodyLang}
              lang={bodyLang}
              blocks={form[bodyKey]}
              onChange={(blocks) => set(bodyKey, blocks)}
            />
          </fieldset>

          <label className="flex items-center justify-between gap-4 rounded-[12px] border border-border px-4 py-2.5">
            <span>
              <span className="block text-[14px] font-semibold text-foreground">{f.published}</span>
              <span className="block text-[13px] text-muted-foreground">{f.publishedHint}</span>
            </span>
            <Switch
              checked={form.is_published}
              onCheckedChange={(v) => set("is_published", v)}
              aria-label={f.published}
            />
          </label>
        </>
      )}

      <DialogFooter className="gap-2 sm:gap-2">
        <button type="button" onClick={cancel} disabled={busy} className={fileButton}>
          {f.cancel}
        </button>
        <button
          type="submit"
          disabled={busy}
          className={cn(dialogButton, "bg-primary text-primary-foreground hover:bg-primary/90")}
        >
          {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          {guide ? f.save : f.create}
        </button>
      </DialogFooter>
    </form>
  );
}

/** The blocks of one language: each with its kind, its text, and its place. */
function BlockEditor({
  lang,
  blocks,
  onChange,
}: {
  lang: SiteLang;
  blocks: GuideBlock[];
  onChange: (blocks: GuideBlock[]) => void;
}) {
  const replace = (i: number, b: GuideBlock) => onChange(blocks.map((x, n) => (n === i ? b : x)));
  const move = (i: number, by: -1 | 1) => {
    const other = i + by;
    if (other < 0 || other >= blocks.length) return;
    const next = [...blocks];
    [next[i], next[other]] = [next[other]!, next[i]!];
    onChange(next);
  };

  return (
    <div className="flex flex-col gap-3">
      {blocks.length === 0 ? (
        <p className="rounded-[12px] border border-dashed border-border p-4 text-[14px] text-muted-foreground">
          {f.bodyEmpty}
        </p>
      ) : (
        <ol className="flex flex-col gap-3">
          {blocks.map((b, i) => {
            const name = f.block.replace("{n}", String(i + 1));
            const textLabel = `${f.blockText} ${i + 1}`;
            return (
              <li
                key={i}
                data-testid="guide-block"
                className={cn(
                  "flex flex-col gap-2 rounded-[12px] border p-3",
                  b.type === "warning" ? "border-warning/50 bg-warning/5" : "border-border",
                )}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <select
                    value={b.type}
                    aria-label={`${f.blockType} ${i + 1}`}
                    onChange={(e) => replace(i, retypeBlock(b, e.target.value as GuideBlockType))}
                    className={cn(dialogField, "h-10 w-auto min-w-44")}
                  >
                    {GUIDE_BLOCK_TYPES.map((type) => (
                      <option key={type} value={type}>
                        {f.blockTypes[type]}
                      </option>
                    ))}
                  </select>
                  <span className="inline-flex gap-1">
                    <button
                      type="button"
                      onClick={() => move(i, -1)}
                      disabled={i === 0}
                      aria-label={`${f.blockUp}: ${name}`}
                      title={f.blockUp}
                      className={rowButton}
                    >
                      <ArrowUp className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => move(i, 1)}
                      disabled={i === blocks.length - 1}
                      aria-label={`${f.blockDown}: ${name}`}
                      title={f.blockDown}
                      className={rowButton}
                    >
                      <ArrowDown className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onChange(blocks.filter((_, n) => n !== i))}
                      aria-label={`${f.blockRemove}: ${name}`}
                      title={f.blockRemove}
                      className={cn(rowButton, "text-destructive hover:bg-destructive/5")}
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </span>
                </div>
                {isItemsBlock(b) ? (
                  <textarea
                    lang={lang}
                    rows={Math.max(3, b.items.length + 1)}
                    value={b.items.join("\n")}
                    placeholder={f.itemsPlaceholder}
                    aria-label={textLabel}
                    onChange={(e) =>
                      replace(i, { type: b.type, items: e.target.value.split("\n") })
                    }
                    className={cn(dialogField, "resize-y")}
                  />
                ) : b.type === "heading" ? (
                  <input
                    lang={lang}
                    value={b.text}
                    maxLength={GUIDE_LIMITS.heading}
                    aria-label={textLabel}
                    onChange={(e) => replace(i, { type: b.type, text: e.target.value })}
                    className={cn(dialogField, "h-10 font-semibold")}
                  />
                ) : (
                  <textarea
                    lang={lang}
                    rows={3}
                    value={b.text}
                    maxLength={GUIDE_LIMITS.text}
                    aria-label={textLabel}
                    onChange={(e) => replace(i, { type: b.type, text: e.target.value })}
                    className={cn(dialogField, "resize-y")}
                  />
                )}
              </li>
            );
          })}
        </ol>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[13px] font-semibold text-muted-foreground">{f.addBlock}</span>
        {GUIDE_BLOCK_TYPES.map((type) => (
          <button
            key={type}
            type="button"
            disabled={blocks.length >= GUIDE_LIMITS.blocks}
            onClick={() => onChange([...blocks, emptyBlock(type)])}
            className={cn(rowButton, "border border-border bg-card hover:bg-secondary")}
          >
            <Plus className="h-3.5 w-3.5" />
            {f.blockTypes[type]}
          </button>
        ))}
      </div>
    </div>
  );
}

/** «Как выглядит»: the article in a phone-wide frame, in the chosen language. */
function GuidePreview({
  form,
  lang,
  onLang,
}: {
  form: GuidePayload;
  lang: SiteLang;
  onLang: (lang: SiteLang) => void;
}) {
  const g = previewGuide(form, lang);
  const d = useDictionary(lang).guides;
  return (
    <div className="flex flex-col gap-3">
      <div className="-mb-4" aria-label={f.previewLang}>
        <SegmentedTabs
          value={lang}
          onChange={onLang}
          items={SITE_LANGS.map((l) => ({ value: l, label: LANG_LABELS[l] }))}
        />
      </div>
      <article
        data-testid="guide-preview"
        lang={g.lang}
        className="mx-auto flex w-full max-w-[390px] flex-col gap-4 rounded-[24px] border border-border bg-background p-5 shadow-[var(--shadow-card)]"
      >
        <p className="text-[13px] font-semibold uppercase tracking-wide text-primary">
          {d.categories[g.category]}
        </p>
        {g.lang !== lang ? <p className="text-[13px] text-muted-foreground">{d.original}</p> : null}
        {g.cover_url ? (
          <img
            src={g.cover_url}
            alt=""
            className="aspect-[16/9] w-full rounded-[12px] object-cover"
          />
        ) : null}
        <h2 className="text-[24px] font-bold leading-tight text-foreground">{g.title}</h2>
        {g.summary ? <p className="text-[16px] text-muted-foreground">{g.summary}</p> : null}
        {g.body.length > 0 ? (
          <GuideBody blocks={g.body} warningLabel={d.warning} />
        ) : (
          <p className="text-[14px] text-muted-foreground">{f.previewEmpty}</p>
        )}
        {g.reviewed_by ? (
          <p className="text-[14px] text-muted-foreground">
            {d.reviewedBy.replace("{name}", g.reviewed_by)}
          </p>
        ) : null}
      </article>
    </div>
  );
}

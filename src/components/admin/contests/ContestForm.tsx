import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, ImagePlus, Loader2, Trash2 } from "lucide-react";
import { useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { AdminPageHeader } from "@/components/admin/AdminUi";
import {
  button,
  Card,
  Field,
  inputClass,
  SwitchField,
  textareaClass,
} from "@/components/admin/contests/ContestAdminUi";
import { FormAlert } from "@/components/auth/AuthForm";
import ru from "@/i18n/ru";
import staffTexts from "@/i18n/staffTexts";
import { contestErrorMessage } from "@/lib/contests";
import {
  contestSlug,
  COVER_MAX_BYTES,
  COVER_TYPES,
  fromBishkekInput,
  isContestSlug,
  toBishkekInput,
  uploadContestCover,
  useUpsertContest,
  type AdminContest,
} from "@/lib/contestsAdmin";
import { cn } from "@/lib/utils";
import type { AdminContestInput, ContestWinnerMode } from "@/types/contests";

const t = staffTexts.admin.contests.form;

const TABS = ["main", "dates", "entries", "voting", "comments", "scoring"] as const;
type Tab = (typeof TABS)[number];

const DATE_KEYS = [
  "announced_at",
  "entries_open_at",
  "entries_close_at",
  "voting_open_at",
  "voting_close_at",
  "results_due_at",
] as const;
type DateKey = (typeof DATE_KEYS)[number];

/** Numbers: the field, its range, whether it may be fractional, and its tab. */
const NUMBERS = {
  max_entries_per_user: { min: 1, max: 20, int: true, tab: "entries" },
  min_photo_width: { min: 0, max: 10000, int: true, tab: "entries" },
  min_voter_account_age_days: { min: 0, max: 365, int: true, tab: "voting" },
  max_likes_per_user: { min: 0, max: 100000, int: true, tab: "voting" },
  like_weight: { min: 0, max: 1000, int: false, tab: "scoring" },
  comment_weight: { min: 0, max: 1000, int: false, tab: "scoring" },
  min_comment_length: { min: 0, max: 1000, int: true, tab: "scoring" },
  jury_weight: { min: 0, max: 1000, int: false, tab: "scoring" },
  prize_places: { min: 1, max: 20, int: true, tab: "scoring" },
} as const;
type NumberKey = keyof typeof NUMBERS;

const FLAGS = {
  require_instagram_handle: "entries",
  require_instagram_post: "entries",
  require_adult: "entries",
  premoderate_entries: "entries",
  show_counts_during_voting: "voting",
  comments_enabled: "comments",
  premoderate_comments: "comments",
  audience_award: "scoring",
} as const;
type FlagKey = keyof typeof FLAGS;

type Texts = { title: string; short_description: string; rules: string; prizes: string };
type Draft = {
  slug: string;
  /** The slug follows the title until the admin edits it. */
  slugTouched: boolean;
  cover_url: string | null;
  ru: Texts;
  en: Texts;
  dates: Record<DateKey, string>;
  numbers: Record<NumberKey, string>;
  flags: Record<FlagKey, boolean>;
  winner_mode: ContestWinnerMode;
};

const LIMITS = { title: 120, short_description: 300, rules: 10000, prizes: 3000 } as const;

const DEFAULTS = {
  numbers: {
    max_entries_per_user: "1",
    min_photo_width: "1600",
    min_voter_account_age_days: "3",
    max_likes_per_user: "0",
    like_weight: "1",
    comment_weight: "0",
    min_comment_length: "20",
    jury_weight: "0",
    prize_places: "3",
  },
  flags: {
    require_instagram_handle: true,
    require_instagram_post: false,
    require_adult: true,
    premoderate_entries: true,
    show_counts_during_voting: true,
    comments_enabled: true,
    premoderate_comments: false,
    audience_award: false,
  },
};

const emptyTexts: Texts = { title: "", short_description: "", rules: "", prizes: "" };

function initialDraft(c: AdminContest | undefined): Draft {
  if (!c) {
    return {
      slug: "",
      slugTouched: false,
      cover_url: null,
      ru: emptyTexts,
      en: emptyTexts,
      dates: Object.fromEntries(DATE_KEYS.map((k) => [k, ""])) as Record<DateKey, string>,
      numbers: { ...DEFAULTS.numbers },
      flags: { ...DEFAULTS.flags },
      winner_mode: "score",
    };
  }
  const en = c.translations.find((x) => x.lang === "en");
  return {
    slug: c.slug,
    slugTouched: true,
    cover_url: c.cover_url,
    ru: {
      title: c.title,
      short_description: c.short_description ?? "",
      rules: c.rules ?? "",
      prizes: c.prizes ?? "",
    },
    en: en
      ? {
          title: en.title,
          short_description: en.short_description ?? "",
          rules: en.rules ?? "",
          prizes: en.prizes ?? "",
        }
      : emptyTexts,
    dates: Object.fromEntries(DATE_KEYS.map((k) => [k, toBishkekInput(c[k])])) as Record<
      DateKey,
      string
    >,
    numbers: Object.fromEntries(
      (Object.keys(NUMBERS) as NumberKey[]).map((k) => [k, String(c[k])]),
    ) as Record<NumberKey, string>,
    flags: Object.fromEntries((Object.keys(FLAGS) as FlagKey[]).map((k) => [k, c[k]])) as Record<
      FlagKey,
      boolean
    >,
    winner_mode: c.winner_mode,
  };
}

type Errors = Partial<Record<string, string>>;
const errorTab = (key: string): Tab => {
  if (key in NUMBERS) return NUMBERS[key as NumberKey].tab;
  if ((DATE_KEYS as readonly string[]).includes(key)) return "dates";
  return "main";
};

const num = (s: string) => Number(s.trim().replace(",", "."));

function validate(d: Draft): Errors {
  const e: Errors = {};
  const title = d.ru.title.trim();
  if (title.length < 3 || title.length > LIMITS.title) e["ru.title"] = t.errors.title;
  if (!isContestSlug(d.slug)) e["slug"] = t.errors.slug;
  for (const lang of ["ru", "en"] as const) {
    for (const k of ["short_description", "rules", "prizes"] as const) {
      if (d[lang][k].length > LIMITS[k])
        e[`${lang}.${k}`] = t.errors.length.replace("{max}", String(LIMITS[k]));
    }
  }
  if (d.en.title.trim().length > LIMITS.title) e["en.title"] = t.errors.enTitle;
  if (!d.en.title.trim() && (d.en.short_description || d.en.rules || d.en.prizes).trim())
    e["en.title"] = t.errors.enTitle;

  const at: Partial<Record<DateKey, number>> = {};
  for (const k of DATE_KEYS) {
    if (!d.dates[k]) continue;
    const iso = fromBishkekInput(d.dates[k]);
    if (!iso) e[k] = t.dateErrors.invalid;
    else at[k] = Date.parse(iso);
  }
  const lt = (a: DateKey, b: DateKey) =>
    at[a] !== undefined && at[b] !== undefined && at[a]! >= at[b]!;
  if (lt("entries_open_at", "entries_close_at")) e["entries_close_at"] = t.dateErrors.entriesOrder;
  if (lt("voting_open_at", "voting_close_at")) e["voting_close_at"] = t.dateErrors.votingOrder;
  if (
    at.voting_open_at !== undefined &&
    at.entries_open_at !== undefined &&
    at.voting_open_at < at.entries_open_at
  )
    e["voting_open_at"] = t.dateErrors.votingAfterEntries;
  if (
    at.announced_at !== undefined &&
    at.entries_open_at !== undefined &&
    at.announced_at > at.entries_open_at
  )
    e["announced_at"] = t.dateErrors.announcedBeforeEntries;
  if (
    at.results_due_at !== undefined &&
    at.voting_close_at !== undefined &&
    at.results_due_at < at.voting_close_at
  )
    e["results_due_at"] = t.dateErrors.resultsAfterVoting;

  for (const [k, r] of Object.entries(NUMBERS) as [NumberKey, (typeof NUMBERS)[NumberKey]][]) {
    const v = num(d.numbers[k]);
    const bad =
      d.numbers[k].trim() === "" ||
      !Number.isFinite(v) ||
      v < r.min ||
      v > r.max ||
      (r.int && !Number.isInteger(v));
    if (bad)
      e[k] = r.int
        ? t.errors.number.replace("{min}", String(r.min)).replace("{max}", String(r.max))
        : t.errors.weight;
  }
  return e;
}

function toInput(d: Draft, id: string | undefined): AdminContestInput {
  const text = (s: string) => (s.trim() ? s.trim() : null);
  const input: AdminContestInput = {
    ...(id ? { id } : { original_language: "ru" }),
    slug: d.slug,
    cover_url: d.cover_url,
    title: d.ru.title.trim(),
    short_description: text(d.ru.short_description),
    rules: text(d.ru.rules),
    prizes: text(d.ru.prizes),
    winner_mode: d.winner_mode,
    translations: {
      en: {
        title: d.en.title.trim(),
        short_description: text(d.en.short_description),
        rules: text(d.en.rules),
        prizes: text(d.en.prizes),
      },
    },
  };
  for (const k of DATE_KEYS) input[k] = d.dates[k] ? fromBishkekInput(d.dates[k]) : null;
  for (const k of Object.keys(NUMBERS) as NumberKey[]) input[k] = num(d.numbers[k]);
  for (const k of Object.keys(FLAGS) as FlagKey[]) input[k] = d.flags[k];
  return input;
}

/** Create a contest (a draft) or change one: six tabs, one save. */
export function ContestForm({ contest }: { contest?: AdminContest }) {
  const navigate = useNavigate();
  const save = useUpsertContest();
  const [draft, setDraft] = useState<Draft>(() => initialDraft(contest));
  const [tab, setTab] = useState<Tab>("main");
  const [lang, setLang] = useState<"ru" | "en">("ru");
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const patch = (p: Partial<Draft>) => setDraft((d) => ({ ...d, ...p }));
  const setText = (l: "ru" | "en", k: keyof Texts, v: string) =>
    setDraft((d) => {
      const next = { ...d, [l]: { ...d[l], [k]: v } };
      if (l === "ru" && k === "title" && !d.slugTouched) next.slug = contestSlug(v);
      return next;
    });
  const setDate = (k: DateKey, v: string) =>
    setDraft((d) => ({ ...d, dates: { ...d.dates, [k]: v } }));
  const setNumber = (k: NumberKey, v: string) =>
    setDraft((d) => ({ ...d, numbers: { ...d.numbers, [k]: v } }));
  const setFlag = (k: FlagKey, v: boolean) =>
    setDraft((d) => ({ ...d, flags: { ...d.flags, [k]: v } }));

  const tabsWithErrors = new Set(Object.keys(errors).map(errorTab));

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const found = validate(draft);
    setErrors(found);
    const keys = Object.keys(found);
    if (keys.length > 0) {
      setFormError(t.errors.fix);
      const first = errorTab(keys[0]!);
      setTab(first);
      if (keys[0]!.startsWith("en.")) setLang("en");
      else if (keys[0]!.startsWith("ru.")) setLang("ru");
      return;
    }
    save.mutate(toInput(draft, contest?.id), {
      onSuccess: (id) => {
        toast.success(contest ? t.saved : t.created);
        void navigate({ to: "/admin/contests/$contestId", params: { contestId: id } });
      },
      onError: (err) => setFormError(contestErrorMessage(err, "ru")),
    });
  };

  const numberField = (k: NumberKey) => (
    <Field
      id={`contest-${k}`}
      label={t.settings[k]}
      hint={(t.hints as Record<string, string>)[k]}
      error={errors[k]}
    >
      <input
        id={`contest-${k}`}
        inputMode={NUMBERS[k].int ? "numeric" : "decimal"}
        value={draft.numbers[k]}
        onChange={(e) => setNumber(k, e.target.value)}
        aria-invalid={!!errors[k]}
        className={cn(inputClass, "max-w-[200px]")}
      />
    </Field>
  );
  const flagField = (k: FlagKey) => (
    <SwitchField
      id={`contest-${k}`}
      label={t.settings[k]}
      hint={t.hints[k]}
      checked={draft.flags[k]}
      onChange={(v) => setFlag(k, v)}
    />
  );

  const formula = t.formula
    .replace("{like}", formatWeight(draft.numbers.like_weight))
    .replace("{comment}", formatWeight(draft.numbers.comment_weight))
    .replace("{jury}", formatWeight(draft.numbers.jury_weight));

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
      <div>
        <Link
          to={contest ? "/admin/contests/$contestId" : "/admin/contests"}
          params={contest ? { contestId: contest.id } : {}}
          className="inline-flex min-h-10 items-center gap-1.5 text-[14px] font-semibold text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
          {contest ? contest.title : staffTexts.admin.contests.back}
        </Link>
        <AdminPageHeader title={contest ? t.editTitle : t.newTitle} />
      </div>

      <div
        role="tablist"
        aria-label={t.tabsLabel}
        className="inline-flex max-w-full overflow-x-auto rounded-[12px] border border-border bg-card p-1"
      >
        {TABS.map((x) => (
          <button
            key={x}
            type="button"
            role="tab"
            id={`contest-tab-${x}`}
            aria-selected={tab === x}
            aria-controls={`contest-panel-${x}`}
            onClick={() => setTab(x)}
            className={cn(
              "inline-flex h-10 shrink-0 items-center gap-1.5 rounded-[8px] px-3 text-[14px] font-medium transition-colors duration-150",
              tab === x
                ? "bg-secondary font-semibold text-primary"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {t.tabs[x]}
            {tabsWithErrors.has(x) ? (
              <span className="h-2 w-2 rounded-full bg-destructive" aria-hidden />
            ) : null}
          </button>
        ))}
      </div>

      <Panel tab="main" active={tab}>
        <Card>
          <div
            role="tablist"
            aria-label={t.langLabel}
            className="flex w-fit gap-1 rounded-[12px] border border-border bg-card p-1"
          >
            {(["ru", "en"] as const).map((l) => (
              <button
                key={l}
                type="button"
                role="tab"
                aria-selected={lang === l}
                onClick={() => setLang(l)}
                className={cn(
                  "min-h-9 rounded-[10px] px-4 text-[14px] font-semibold transition-colors duration-150",
                  lang === l
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:bg-secondary hover:text-foreground",
                )}
              >
                {t.langTabs[l]}
                {Object.keys(errors).some((k) => k.startsWith(`${l}.`)) ? " •" : ""}
              </button>
            ))}
          </div>
          {lang === "en" ? <p className="text-[13px] text-muted-foreground">{t.langHint}</p> : null}
          {(["ru", "en"] as const).map((l) => (
            <div key={l} hidden={lang !== l} className="flex flex-col gap-4">
              <Field
                id={`contest-${l}-title`}
                label={t.title}
                hint={t.titleHint}
                error={errors[`${l}.title`]}
                counter={`${draft[l].title.length}/${LIMITS.title}`}
              >
                <input
                  id={`contest-${l}-title`}
                  value={draft[l].title}
                  maxLength={LIMITS.title}
                  onChange={(e) => setText(l, "title", e.target.value)}
                  aria-invalid={!!errors[`${l}.title`]}
                  className={inputClass}
                />
              </Field>
              <TextArea
                id={`contest-${l}-short`}
                label={t.shortDescription}
                hint={t.shortDescriptionHint}
                rows={2}
                max={LIMITS.short_description}
                value={draft[l].short_description}
                error={errors[`${l}.short_description`]}
                onChange={(v) => setText(l, "short_description", v)}
              />
              <TextArea
                id={`contest-${l}-rules`}
                label={t.rules}
                hint={t.rulesHint}
                rows={8}
                max={LIMITS.rules}
                value={draft[l].rules}
                error={errors[`${l}.rules`]}
                onChange={(v) => setText(l, "rules", v)}
              />
              <TextArea
                id={`contest-${l}-prizes`}
                label={t.prizes}
                hint={t.prizesHint}
                rows={4}
                max={LIMITS.prizes}
                value={draft[l].prizes}
                error={errors[`${l}.prizes`]}
                onChange={(v) => setText(l, "prizes", v)}
              />
            </div>
          ))}
        </Card>
        <Card>
          <Field
            id="contest-slug"
            label={t.slug}
            hint={t.slugHint.replace("{slug}", draft.slug || "…")}
            error={errors["slug"]}
          >
            <input
              id="contest-slug"
              value={draft.slug}
              placeholder={t.slugAuto}
              maxLength={80}
              onChange={(e) => patch({ slug: e.target.value.toLowerCase(), slugTouched: true })}
              aria-invalid={!!errors["slug"]}
              className={cn(inputClass, "max-w-md font-mono")}
            />
          </Field>
          <CoverField
            url={draft.cover_url}
            onChange={(cover_url) => patch({ cover_url })}
            onUploading={setUploading}
          />
        </Card>
      </Panel>

      <Panel tab="dates" active={tab}>
        <Card hint={t.timezone}>
          <p className="rounded-[12px] border border-border bg-secondary px-4 py-3 text-[14px] text-foreground">
            {t.datesRequired}
          </p>
          <div className="grid gap-4 md:grid-cols-2">
            {DATE_KEYS.map((k) => (
              <Field
                key={k}
                id={`contest-${k}`}
                label={`${t.dates[k]} (UTC+6)`}
                hint={t.datesHints[k]}
                error={errors[k]}
              >
                <input
                  id={`contest-${k}`}
                  type="datetime-local"
                  value={draft.dates[k]}
                  onChange={(e) => setDate(k, e.target.value)}
                  aria-invalid={!!errors[k]}
                  className={cn(inputClass, "max-w-[260px]")}
                />
              </Field>
            ))}
          </div>
        </Card>
      </Panel>

      <Panel tab="entries" active={tab}>
        <Card>
          <div className="grid gap-3 md:grid-cols-2">
            {flagField("require_instagram_handle")}
            {flagField("require_instagram_post")}
            {flagField("require_adult")}
            {flagField("premoderate_entries")}
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            {numberField("max_entries_per_user")}
            {numberField("min_photo_width")}
          </div>
        </Card>
      </Panel>

      <Panel tab="voting" active={tab}>
        <Card>
          <div className="grid gap-4 md:grid-cols-2">
            {numberField("min_voter_account_age_days")}
            {numberField("max_likes_per_user")}
          </div>
          {flagField("show_counts_during_voting")}
        </Card>
      </Panel>

      <Panel tab="comments" active={tab}>
        <Card>
          <div className="grid gap-3 md:grid-cols-2">
            {flagField("comments_enabled")}
            {flagField("premoderate_comments")}
          </div>
        </Card>
      </Panel>

      <Panel tab="scoring" active={tab}>
        <Card>
          <div
            className="rounded-[12px] border border-primary/30 bg-secondary px-4 py-3"
            aria-live="polite"
          >
            <p className="text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">
              {t.formulaTitle}
            </p>
            <p className="mt-1 text-[16px] font-semibold text-primary">{formula}</p>
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            {numberField("like_weight")}
            {numberField("comment_weight")}
            {numberField("jury_weight")}
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            {numberField("min_comment_length")}
            {numberField("prize_places")}
          </div>
          <Field
            id="contest-winner_mode"
            label={t.settings.winner_mode}
            hint={t.winnerModeHints[draft.winner_mode]}
          >
            <select
              id="contest-winner_mode"
              value={draft.winner_mode}
              onChange={(e) => patch({ winner_mode: e.target.value as ContestWinnerMode })}
              className={cn(inputClass, "max-w-[260px]")}
            >
              {(["score", "jury", "manual"] as const).map((m) => (
                <option key={m} value={m}>
                  {t.winnerModes[m]}
                </option>
              ))}
            </select>
          </Field>
          {flagField("audience_award")}
        </Card>
      </Panel>

      <div className="sticky bottom-0 z-10 -mx-4 flex flex-col gap-3 border-t border-border bg-background/95 px-4 py-4 backdrop-blur md:mx-0 md:rounded-[16px] md:border md:bg-card md:px-6">
        {formError ? <FormAlert>{formError}</FormAlert> : null}
        <div className="flex flex-wrap gap-2">
          <button
            type="submit"
            disabled={save.isPending || uploading}
            className={cn(button.primary, "h-11 px-5")}
          >
            {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {contest ? t.save : t.createSubmit}
          </button>
          <Link
            to={contest ? "/admin/contests/$contestId" : "/admin/contests"}
            params={contest ? { contestId: contest.id } : {}}
            className={cn(button.ghost, "h-11")}
          >
            {t.cancel}
          </Link>
        </div>
      </div>
    </form>
  );
}

function formatWeight(s: string) {
  const v = num(s);
  return Number.isFinite(v) ? String(v) : "?";
}

/** Panels stay mounted, so switching tabs keeps what was typed. */
function Panel({ tab, active, children }: { tab: Tab; active: Tab; children: ReactNode }) {
  return (
    <div
      role="tabpanel"
      id={`contest-panel-${tab}`}
      aria-labelledby={`contest-tab-${tab}`}
      hidden={tab !== active}
      className="flex flex-col gap-5"
    >
      {children}
    </div>
  );
}

function TextArea({
  id,
  label,
  hint,
  rows,
  max,
  value,
  error,
  onChange,
}: {
  id: string;
  label: string;
  hint: string;
  rows: number;
  max: number;
  value: string;
  error: string | undefined;
  onChange: (v: string) => void;
}) {
  return (
    <Field id={id} label={label} hint={hint} error={error} counter={`${value.length}/${max}`}>
      <textarea
        id={id}
        rows={rows}
        maxLength={max}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={!!error}
        className={textareaClass}
      />
    </Field>
  );
}

function CoverField({
  url,
  onChange,
  onUploading,
}: {
  url: string | null;
  onChange: (url: string | null) => void;
  onUploading: (on: boolean) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onPick = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError(null);
    if (!COVER_TYPES.includes(file.type)) return setError(t.coverBadType);
    if (file.size > COVER_MAX_BYTES) return setError(t.coverTooBig);
    setBusy(true);
    onUploading(true);
    try {
      onChange(await uploadContestCover(file));
    } catch {
      setError(t.coverFailed);
    } finally {
      setBusy(false);
      onUploading(false);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <span className="text-[13px] font-semibold text-foreground">{t.cover}</span>
      <input
        ref={fileRef}
        type="file"
        accept={COVER_TYPES.join(",")}
        onChange={(e) => void onPick(e)}
        className="sr-only"
        id="contest-cover"
        aria-label={t.coverUpload}
      />
      <div className="flex flex-wrap items-end gap-4">
        <div className="flex aspect-[21/9] w-full max-w-[420px] items-center justify-center overflow-hidden rounded-[12px] border border-border bg-muted text-muted-foreground">
          {url ? (
            <img src={url} alt="" className="h-full w-full object-cover" />
          ) : (
            <ImagePlus className="h-6 w-6" />
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={busy}
            className={button.outline}
          >
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <ImagePlus className="h-4 w-4" />
            )}
            {busy ? t.coverUploading : url ? t.coverReplace : t.coverUpload}
          </button>
          {url && !busy ? (
            <button type="button" onClick={() => onChange(null)} className={button.ghost}>
              <Trash2 className="h-4 w-4" />
              {t.coverRemove}
            </button>
          ) : null}
        </div>
      </div>
      {error ? (
        <p className="text-[13px] text-destructive">{error}</p>
      ) : (
        <p className="text-[13px] text-muted-foreground">{t.coverHint}</p>
      )}
    </div>
  );
}

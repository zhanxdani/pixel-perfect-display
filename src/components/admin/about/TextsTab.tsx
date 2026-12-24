import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { rowButton } from "@/components/admin/AdminUi";
import {
  Field,
  FileSlot,
  fillText,
  input,
  LangFields,
  Section,
  textarea,
  Toggle,
} from "@/components/admin/about/AboutAdminUi";
import { valueIcon } from "@/components/about/icons";
import staffTexts from "@/i18n/staffTexts";
import {
  ABOUT_PHOTO_LIMITS,
  removeAboutFiles,
  uploadAboutHeroPhoto,
  VALUE_ICONS,
  type AboutMemberRow,
  type AboutSettingsPayload,
  type AboutValueCard,
  type PublicStats,
} from "@/lib/about";
import { MediaFileError } from "@/lib/livingHome";
import { cn } from "@/lib/utils";

const t = staffTexts.admin.about.texts;
const a = staffTexts.admin.about;

export type DraftSetter = <K extends keyof AboutSettingsPayload>(
  key: K,
  value: AboutSettingsPayload[K],
) => void;

const EMPTY_VALUE: AboutValueCard = {
  icon: "sparkles",
  title_ru: "",
  title_en: "",
  title_ky: "",
  text_ru: "",
  text_en: "",
  text_ky: "",
};

/** «Тексты и фото»: the hero, the founder, the mission, the values, the roadmap texts, stats and hiring. */
export function TextsTab({
  draft,
  set,
  members,
  stats,
  onUploaded,
}: {
  draft: AboutSettingsPayload;
  set: DraftSetter;
  members: AboutMemberRow[];
  stats: PublicStats | null;
  /** A file uploaded in this session (removed if the form is left unsaved). */
  onUploaded: (url: string) => void;
}) {
  const [uploading, setUploading] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const teamMembers = members.filter((m) => m.member_group === "team" && m.is_active);

  const pickHero = async (file: File) => {
    setPhotoError(null);
    setUploading(true);
    try {
      const url = await uploadAboutHeroPhoto(file);
      onUploaded(url);
      set("hero_image_url", url);
    } catch (e) {
      setPhotoError(e instanceof MediaFileError ? e.message : staffTexts.admin.home.uploadFailed);
    } finally {
      setUploading(false);
    }
  };

  const values = draft.values;
  const setValue = (i: number, patch: Partial<AboutValueCard>) =>
    set(
      "values",
      values.map((v, j) => (j === i ? { ...v, ...patch } : v)),
    );
  const moveValue = (i: number, by: -1 | 1) => {
    const next = [...values];
    const j = i + by;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j]!, next[i]!];
    set("values", next);
  };

  return (
    <div className="flex flex-col gap-5">
      <Section title={t.hero} hint={t.heroHint}>
        <FileSlot
          label={t.heroPhoto}
          hint={t.heroPhotoHint}
          url={draft.hero_image_url}
          busy={uploading}
          error={photoError}
          accept={ABOUT_PHOTO_LIMITS.types.join(",")}
          testId="about-hero-input"
          onPick={(f) => void pickHero(f)}
          onRemove={() => set("hero_image_url", null)}
        />
        <LangFields
          id="about-hero-alt"
          label={t.heroAlt}
          field="hero_image_alt"
          value={draft}
          onChange={set}
          maxLength={200}
        />
        <LangFields
          id="about-hero-badge"
          label={t.heroBadge}
          field="hero_badge"
          value={draft}
          onChange={set}
          maxLength={40}
        />
        <LangFields
          id="about-hero-title"
          label={t.heroTitle}
          field="hero_title"
          value={draft}
          onChange={set}
          maxLength={120}
        />
        <LangFields
          id="about-hero-lead"
          label={t.heroLead}
          field="hero_lead"
          value={draft}
          onChange={set}
          rows={2}
          maxLength={300}
        />
      </Section>

      <Section title={t.founder} hint={t.founderHint}>
        <Field id="about-founder" label={t.founderMember}>
          <select
            id="about-founder"
            value={draft.founder_member_id ?? ""}
            onChange={(e) => set("founder_member_id", e.target.value || null)}
            className={input}
          >
            <option value="">{t.founderNone}</option>
            {teamMembers.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name_ru}
              </option>
            ))}
          </select>
        </Field>
        <LangFields
          id="about-founder-quote"
          label={t.founderQuote}
          field="founder_quote"
          value={draft}
          onChange={set}
          rows={2}
          maxLength={280}
        />
        <LangFields
          id="about-founder-story"
          label={t.founderStory}
          hint={t.founderStoryHint}
          field="founder_story"
          value={draft}
          onChange={set}
          rows={8}
          maxLength={6000}
        />
      </Section>

      <Section title={t.mission}>
        <LangFields
          id="about-mission-title"
          label={t.missionTitle}
          field="mission_title"
          value={draft}
          onChange={set}
          maxLength={80}
        />
        <LangFields
          id="about-mission"
          label={t.missionText}
          field="mission"
          value={draft}
          onChange={set}
          rows={4}
          maxLength={1200}
        />
      </Section>

      <Section
        title={t.values}
        hint={t.valuesHint}
        aside={
          <button
            type="button"
            disabled={values.length >= 6}
            onClick={() => set("values", [...values, EMPTY_VALUE])}
            className="inline-flex h-11 lg:h-10 items-center gap-2 rounded-[10px] border border-border bg-card px-4 text-[14px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            {t.valueAdd}
          </button>
        }
      >
        {values.map((v, i) => {
          const Icon = valueIcon(v.icon);
          return (
            <div
              key={i}
              className="flex flex-col gap-3 rounded-[12px] border border-border bg-background p-3"
              data-testid="about-value"
            >
              <div className="flex flex-wrap items-end gap-3">
                <Field id={`about-value-icon-${i}`} label={t.valueIcon} className="min-w-[200px]">
                  <span className="flex items-center gap-2">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-secondary text-primary">
                      <Icon className="h-5 w-5" />
                    </span>
                    <select
                      id={`about-value-icon-${i}`}
                      value={v.icon}
                      onChange={(e) => setValue(i, { icon: e.target.value })}
                      className={input}
                    >
                      {VALUE_ICONS.map((k) => (
                        <option key={k} value={k}>
                          {k}
                        </option>
                      ))}
                    </select>
                  </span>
                </Field>
                <span className="ml-auto inline-flex gap-1">
                  <button
                    type="button"
                    onClick={() => moveValue(i, -1)}
                    disabled={i === 0}
                    aria-label={t.valueUp}
                    className={cn(rowButton, "text-foreground hover:bg-secondary")}
                  >
                    <ArrowUp className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => moveValue(i, 1)}
                    disabled={i === values.length - 1}
                    aria-label={t.valueDown}
                    className={cn(rowButton, "text-foreground hover:bg-secondary")}
                  >
                    <ArrowDown className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      set(
                        "values",
                        values.filter((_, j) => j !== i),
                      )
                    }
                    aria-label={t.valueRemove}
                    className={cn(rowButton, "text-destructive hover:bg-destructive/10")}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </span>
              </div>
              <LangFields
                id={`about-value-title-${i}`}
                label={t.valueTitle}
                field="title"
                value={v}
                onChange={(key, val) => setValue(i, { [key]: val })}
                maxLength={60}
              />
              <LangFields
                id={`about-value-text-${i}`}
                label={t.valueText}
                field="text"
                value={v}
                onChange={(key, val) => setValue(i, { [key]: val })}
                rows={2}
                maxLength={200}
              />
            </div>
          );
        })}
      </Section>

      <Section title={t.roadmap}>
        <LangFields
          id="about-roadmap-title"
          label={t.roadmapTitle}
          field="roadmap_title"
          value={draft}
          onChange={set}
          maxLength={80}
        />
        <LangFields
          id="about-roadmap-lead"
          label={t.roadmapLead}
          field="roadmap_lead"
          value={draft}
          onChange={set}
          rows={2}
          maxLength={300}
        />
        <LangFields
          id="about-summit"
          label={t.summit}
          field="summit"
          value={draft}
          onChange={set}
          maxLength={140}
        />
      </Section>

      <Section title={t.stats} hint={t.statsHint}>
        <Toggle
          label={t.statsEnabled}
          checked={draft.stats_enabled}
          onChange={(v) => set("stats_enabled", v)}
        />
        <div className="flex flex-wrap items-end gap-4">
          <Field id="about-stats-min" label={t.statsMin} className="w-32">
            <input
              id="about-stats-min"
              type="number"
              min={0}
              max={10000}
              value={draft.stats_min}
              onChange={(e) => set("stats_min", Number(e.target.value) || 0)}
              className={input}
            />
          </Field>
          <p className="pb-2 text-[14px] text-muted-foreground">
            {stats
              ? fillText(t.statsNow, {
                  tours: stats.tours,
                  organizers: stats.organizers,
                  regions: stats.regions,
                })
              : t.statsUnknown}
          </p>
        </div>
      </Section>

      <Section title={t.hiring} hint={t.hiringHint}>
        <Toggle
          label={t.hiringEnabled}
          checked={draft.hiring_enabled}
          onChange={(v) => set("hiring_enabled", v)}
        />
        <LangFields
          id="about-hiring-text"
          label={t.hiringText}
          field="hiring_text"
          value={draft}
          onChange={set}
          maxLength={160}
        />
        <Field id="about-hiring-url" label={t.hiringUrl} hint={t.hiringUrlHint}>
          <input
            id="about-hiring-url"
            inputMode="url"
            value={draft.hiring_url ?? ""}
            onChange={(e) => set("hiring_url", e.target.value || null)}
            className={input}
          />
        </Field>
      </Section>
      <p className="sr-only">{a.hint}</p>
    </div>
  );
}

export { removeAboutFiles, textarea };

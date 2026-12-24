import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { rowButton } from "@/components/admin/AdminUi";
import {
  Field,
  FileSlot,
  input,
  LangFields,
  Section,
  Toggle,
} from "@/components/admin/about/AboutAdminUi";
import type { DraftSetter } from "@/components/admin/about/TextsTab";
import ru from "@/i18n/ru";
import staffTexts from "@/i18n/staffTexts";
import {
  aboutFilePath,
  uploadAboutDeck,
  type AboutMetricRow,
  type AboutSettingsPayload,
} from "@/lib/about";
import { errorText } from "@/lib/errors";
import { MediaFileError } from "@/lib/livingHome";
import { useSetInvestorsLink, useSiteFlags } from "@/lib/siteFlags";
import { cn } from "@/lib/utils";

const t = staffTexts.admin.about.investors;

const EMPTY_METRIC: AboutMetricRow = { value: "", label_ru: "", label_en: "", label_ky: "" };

/** «Инвесторам»: the toggle, the texts, up to four metrics, the email and the deck. */
export function InvestorsTab({
  draft,
  set,
  onUploaded,
}: {
  draft: AboutSettingsPayload;
  set: DraftSetter;
  onUploaded: (url: string) => void;
}) {
  // The footer's link is a switch of its own: it works at once, not with the draft.
  const flags = useSiteFlags();
  const setLink = useSetInvestorsLink();
  const [uploading, setUploading] = useState(false);
  const [deckError, setDeckError] = useState<string | null>(null);
  const metrics = draft.investor_metrics;
  const setMetric = (i: number, patch: Partial<AboutMetricRow>) =>
    set(
      "investor_metrics",
      metrics.map((m, j) => (j === i ? { ...m, ...patch } : m)),
    );
  const deckIsFile = !!aboutFilePath(draft.investor_deck_url);

  const pickDeck = async (file: File) => {
    setDeckError(null);
    setUploading(true);
    try {
      const url = await uploadAboutDeck(file);
      onUploaded(url);
      set("investor_deck_url", url);
    } catch (e) {
      setDeckError(e instanceof MediaFileError ? e.message : staffTexts.admin.home.uploadFailed);
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <Section title={t.title} hint={t.hint}>
        <Toggle
          label={t.footerLink}
          hint={t.footerLinkHint}
          checked={flags.investors_link}
          onChange={(v) =>
            setLink.mutate(v, {
              onSuccess: () => toast.success(v ? t.footerLinkOn : t.footerLinkOff),
              onError: (e) => toast.error(errorText(e) || ru.auth.errors.generic),
            })
          }
        />
        <Toggle
          label={t.enabled}
          checked={draft.investor_enabled}
          onChange={(v) => set("investor_enabled", v)}
        />
        <LangFields
          id="about-investor-title"
          label={t.titleField}
          field="investor_title"
          value={draft}
          onChange={set}
          maxLength={140}
        />
        <LangFields
          id="about-investor-text"
          label={t.text}
          field="investor_text"
          value={draft}
          onChange={set}
          rows={3}
          maxLength={600}
        />
        <Field id="about-investor-email" label={t.email} hint={t.emailHint}>
          <input
            id="about-investor-email"
            type="email"
            value={draft.investor_email ?? ""}
            onChange={(e) => set("investor_email", e.target.value || null)}
            className={input}
          />
        </Field>
      </Section>

      <Section
        title={t.metrics}
        aside={
          <button
            type="button"
            disabled={metrics.length >= 4}
            onClick={() => set("investor_metrics", [...metrics, EMPTY_METRIC])}
            className="inline-flex h-11 lg:h-10 items-center gap-2 rounded-[10px] border border-border bg-card px-4 text-[14px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            {t.metricAdd}
          </button>
        }
      >
        {metrics.map((m, i) => (
          <div
            key={i}
            className="flex flex-col gap-3 rounded-[12px] border border-border bg-background p-3"
            data-testid="about-metric"
          >
            <div className="flex items-end gap-3">
              <Field id={`about-metric-value-${i}`} label={t.metricValue} className="w-40">
                <input
                  id={`about-metric-value-${i}`}
                  value={m.value}
                  maxLength={16}
                  onChange={(e) => setMetric(i, { value: e.target.value })}
                  className={input}
                />
              </Field>
              <button
                type="button"
                onClick={() =>
                  set(
                    "investor_metrics",
                    metrics.filter((_, j) => j !== i),
                  )
                }
                aria-label={t.metricRemove}
                className={cn(rowButton, "ml-auto text-destructive hover:bg-destructive/10")}
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
            <LangFields
              id={`about-metric-label-${i}`}
              label={t.metricLabel}
              field="label"
              value={m}
              onChange={(key, val) => setMetric(i, { [key]: val })}
              maxLength={40}
            />
          </div>
        ))}
      </Section>

      <Section title={t.deck} hint={t.deckHint}>
        <FileSlot
          label={t.deck}
          url={deckIsFile ? draft.investor_deck_url : null}
          busy={uploading}
          error={deckError}
          accept="application/pdf"
          testId="about-deck-input"
          preview="file"
          onPick={(f) => void pickDeck(f)}
          onRemove={() => set("investor_deck_url", null)}
        />
        <Field id="about-deck-url" label={t.deckUrl}>
          <input
            id="about-deck-url"
            inputMode="url"
            value={deckIsFile ? "" : (draft.investor_deck_url ?? "")}
            disabled={deckIsFile}
            onChange={(e) => set("investor_deck_url", e.target.value || null)}
            className={input}
          />
        </Field>
        <Toggle
          label={t.deckPublic}
          checked={draft.investor_deck_public}
          onChange={(v) => set("investor_deck_public", v)}
        />
      </Section>
    </div>
  );
}

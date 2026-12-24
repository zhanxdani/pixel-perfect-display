import { Link, useNavigate } from "@tanstack/react-router";
import {
  AlertTriangle,
  CheckCircle2,
  Lightbulb,
  ArrowLeft,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Eye,
  ImagePlus,
  Loader2,
  Plus,
  Send,
  Star,
  Trash2,
} from "lucide-react";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type ReactNode,
} from "react";
import { Field, FormAlert, FormCard, SubmitButton, TextInput } from "@/components/auth/AuthForm";
import { DurationField } from "@/components/tours/DurationField";
import { RejectionNotice } from "@/components/tours/RejectionNotice";
import { WorldFields } from "@/components/tours/WorldFields";
import { TelegramConnectDialog } from "@/components/telegram/TelegramConnectDialog";
import { telegramConnected, useMyTelegramStatus } from "@/lib/telegram";
import { useKeyboardOpen } from "@/hooks/use-keyboard-open";
import { formatDate, refName } from "@/i18n";
import { useCabinetLang, useCabinetT } from "@/i18n/cabinet";
import staffTexts from "@/i18n/staffTexts";
import { moderatorEditErrorMessage } from "@/lib/tourModerator";
import { useAuth } from "@/lib/auth";
import { useMyOrganizer, useOrganizerTours, useRegions } from "@/lib/organizer";
import { ramTips, type RamTip, type WizardStep } from "@/lib/ramTips";
import {
  applyTemplate,
  tourTemplate,
  type TourTemplate,
  type TourTemplateId,
} from "@/lib/tourTemplates";
import {
  RamBox,
  StartStep,
  StepPills,
  TourPreviewCard,
  TourPreviewStrip,
  type PreviewData,
} from "@/components/tours/TourWizardParts";
import { formatWa, waDigits } from "@/lib/contactLinks";
import {
  MAX_PHOTOS,
  editFieldNames,
  emptyDraft,
  tourErrorMessage,
  uploadTourPhoto,
  useAdminSaveTour,
  useCategories,
  useDuplicateTour,
  useLocations,
  useMarkModerationEditsSeen,
  useMyTourModerationEdits,
  useSaveTour,
  useSubmitTour,
  type EditableTour,
  type TourDraft,
} from "@/lib/tours";
import { cn } from "@/lib/utils";
import { defaultSeasonMonths } from "@/lib/season";
import { SeasonPicker } from "@/components/tours/SeasonPicker";
import { isWorldCategory } from "@/lib/world";
import { tourQuality, type TourForQuality } from "@/lib/tourQuality";

const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
const PHOTO_MAX_BYTES = 5 * 1024 * 1024;

type Errors = Partial<Record<keyof TourDraft, string>>;

/** A new tour and a draft: step by step, from «Старт». */
const WIZARD_STEPS: readonly WizardStep[] = [
  "start",
  "main",
  "photos",
  "price",
  "program",
  "contact",
];
/** A tour that went to moderation: the same steps as tabs. */
const TAB_STEPS: readonly WizardStep[] = ["main", "photos", "price", "program", "contact"];
/** The step of a field with an error: a save that fails opens it. */
const FIELD_STEP: Partial<Record<keyof TourDraft, WizardStep>> = {
  title: "main",
  category_ids: "main",
  duration_hours: "main",
  price_kgs: "price",
  min_participants: "price",
  max_participants: "price",
  min_age: "price",
};
const stepOfField = (key: string): WizardStep => FIELD_STEP[key as keyof TourDraft] ?? "main";

export const textareaClass =
  "w-full resize-y rounded-[12px] border border-input bg-card px-4 py-3 text-[16px] text-foreground transition-colors duration-150 placeholder:text-muted-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 aria-[invalid=true]:border-destructive";
const selectClass =
  "h-12 w-full appearance-none rounded-[12px] border border-input bg-card px-4 pr-11 text-[16px] text-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20";

const isInt = (v: string) => v.trim() === "" || /^\d+$/.test(v.trim());

export function TourEditor({
  tour,
  initialError,
  header = true,
  openTelegram = false,
  onTelegramClose,
  moderator = false,
  initialStep,
}: {
  tour: EditableTour | null;
  /** Error to show on mount (a failed submit right after the first save of a new tour). */
  initialError?: string | undefined;
  /** false: the page shows the back link and the title itself (the edit page, with tabs). */
  header?: boolean;
  /** Open «Подключите Telegram» on mount: a new tour was saved on its way to moderation. */
  openTelegram?: boolean;
  onTelegramClose?: (() => void) | undefined;
  /**
   * A moderator or an admin edits the organizer's tour (docs/moderators.md):
   * admin_save_tour, the price locked, a comment for the organizer, no
   * moderation buttons.
   */
  moderator?: boolean;
  /** The step to open (?step= on the edit page, docs/tour-wizard.md). */
  initialStep?: WizardStep | undefined;
}) {
  const lang = useCabinetLang();
  const dict = useCabinetT();
  const t = dict.tourEditor;
  const { user } = useAuth();
  const navigate = useNavigate();
  const save = useSaveTour();
  const submit = useSubmitTour();
  const adminSave = useAdminSaveTour();
  const [note, setNote] = useState("");
  const categories = useCategories();
  const [draft, setDraft] = useState<TourDraft>(tour ?? emptyDraft);
  // «Вокруг света» (docs/world-tours.md): its «Куда едем» shows and is saved.
  const worldId = categories.data?.find(isWorldCategory)?.id;
  const isWorld = !!worldId && draft.category_ids.includes(worldId);
  const [errors, setErrors] = useState<Errors>({});
  // «Написать в WhatsApp» (docs/whatsapp-button.md): saved by set_tour_whatsapp, when changed.
  const [whatsapp, setWhatsapp] = useState(tour?.whatsapp ? formatWa(tour.whatsapp) : "");
  const [whatsappError, setWhatsappError] = useState<string | undefined>();
  const [savedWhatsapp, setSavedWhatsapp] = useState<string | null>(tour?.whatsapp ?? null);
  // «Лучший сезон» (docs/tour-wizard.md): saved by set_tour_season, when changed.
  const savedSeason = useRef((tour?.season_months ?? []).join(","));
  /** The months to send with a save: only when they changed, never by a moderator. */
  const seasonToSave = () =>
    moderator || draft.season_months.join(",") === savedSeason.current
      ? {}
      : { seasonMonths: draft.season_months };
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(
    initialError ? { tone: "error", text: initialError } : null,
  );

  const status = tour?.status ?? "draft";
  const canSubmit = !moderator && (status === "draft" || status === "rejected");

  // The wizard (docs/tour-wizard.md): a new tour and a draft go step by step; a tour that
  // went to moderation opens the same steps as tabs; a moderator sees the whole form.
  const mode: "wizard" | "tabs" | "all" = moderator
    ? "all"
    : !tour || status === "draft"
      ? "wizard"
      : "tabs";
  const steps = mode === "wizard" ? WIZARD_STEPS : TAB_STEPS;
  const [step, setStep] = useState<WizardStep>(() =>
    initialStep && steps.includes(initialStep)
      ? initialStep
      : mode === "wizard" && !tour
        ? "start"
        : "main",
  );
  const [templateId, setTemplateId] = useState<TourTemplateId | null>(null);
  const [ramOff, setRamOff] = useState(false);
  const [dismissed, setDismissed] = useState<string[]>([]);
  // Opened at a step right after a save (?step=, docs/tour-wizard.md): the draft is saved.
  const [savedNote, setSavedNote] = useState<"server" | "local" | null>(
    initialStep && tour ? "server" : null,
  );
  const [restored, setRestored] = useState(false);
  const [moreOpen, setMoreOpen] = useState(
    () =>
      !!tour &&
      [
        tour.min_participants,
        tour.min_age,
        tour.start_point,
        tour.end_point,
        tour.requirements,
      ].some((v) => v.trim() !== ""),
  );
  const organizer = useMyOrganizer();
  const locations = useLocations();
  const myTours = useOrganizerTours(mode === "wizard" && !tour ? organizer.data?.id : undefined);
  const duplicate = useDuplicateTour();

  // A new tour lives in this browser until it has a title and a price (the database needs
  // both): nothing is lost when the tab closes. Cleared on the first save.
  const localKey = !tour && user ? `tourricon:new-tour:${user.id}` : null;
  useEffect(() => {
    if (!localKey) return;
    try {
      const raw = window.localStorage.getItem(localKey);
      if (!raw) return;
      const saved = JSON.parse(raw) as {
        draft?: Partial<TourDraft>;
        step?: WizardStep;
        whatsapp?: string;
        template?: TourTemplateId | null;
      };
      if (!saved.draft) return;
      setDraft({ ...emptyDraft, ...saved.draft });
      if (saved.step && WIZARD_STEPS.includes(saved.step)) setStep(saved.step);
      if (typeof saved.whatsapp === "string") setWhatsapp(saved.whatsapp);
      if (saved.template) setTemplateId(saved.template);
      setRestored(true);
    } catch {
      // Unreadable or no storage: an empty form.
    }
  }, [localKey]);
  // The write waiting for its 400 ms, and «the tour is saved, this page is being left»:
  // a write that fired after the copy was cleared would bring the saved tour back
  // as the next new tour's draft.
  const localTimer = useRef<number | null>(null);
  const localDone = useRef(false);
  useEffect(() => {
    if (!localKey || step === "start" || localDone.current) return;
    const timer = window.setTimeout(() => {
      localTimer.current = null;
      try {
        window.localStorage.setItem(
          localKey,
          JSON.stringify({ draft, step, whatsapp, template: templateId }),
        );
      } catch {
        // No storage (a private window): the form still works, it is not kept.
      }
    }, 400);
    localTimer.current = timer;
    return () => window.clearTimeout(timer);
  }, [localKey, draft, step, whatsapp, templateId]);
  /** Forgets the browser's copy; `done` — for good: the tour is in the database now. */
  const clearLocal = (done = false) => {
    if (!localKey) return;
    if (done) localDone.current = true;
    if (localTimer.current !== null) window.clearTimeout(localTimer.current);
    localTimer.current = null;
    try {
      window.localStorage.removeItem(localKey);
    } catch {
      // Nothing kept.
    }
  };
  // Requests arrive in Telegram (docs/telegram.md): without the bot the database refuses the
  // review. Nothing about it while the tour is being filled in: «Опубликовать» saves the draft
  // and asks for the bot then, in a window that continues the submit once it is connected.
  const telegram = useMyTelegramStatus();
  const telegramReady = telegramConnected(telegram.data);
  const [telegramOpen, setTelegramOpen] = useState(openTelegram && canSubmit);
  // The action bar steps aside while the keyboard is up (phones): the form stays readable.
  const keyboardOpen = useKeyboardOpen();
  const set = <K extends keyof TourDraft>(key: K, value: TourDraft[K]) => {
    setDraft((d) => ({ ...d, [key]: value }));
    setErrors((e) => {
      if (!(key in e)) return e;
      const { [key]: _cleared, ...rest } = e;
      return rest;
    });
  };

  const validate = (): Errors => {
    const e: Errors = {};
    if (draft.title.trim().length < 3) e.title = t.titleShort;
    if (!draft.price_kgs.trim()) e.price_kgs = t.required;
    for (const k of [
      "price_kgs",
      "duration_hours",
      "min_participants",
      "max_participants",
      "min_age",
    ] as const) {
      if (!isInt(draft[k])) e[k] = t.numberInvalid;
    }
    const min = Number(draft.min_participants || 0);
    const max = Number(draft.max_participants || 0);
    if (draft.min_participants && draft.max_participants && max < min)
      e.max_participants = t.participantsRange;
    if (draft.category_ids.length > 1) e.category_ids = t.oneCategory;
    return e;
  };

  // A tour not yet published saves itself (docs/tour-wizard.md, «Когда тур сохраняется»):
  // two seconds after the last change, when the tab is hidden and when the editor
  // closes. Quietly: a form that does not pass the checks yet waits for «Далее» or
  // «Опубликовать» to say what is missing. Organizers see no «draft» to manage —
  // only «Опубликовать».
  const autosaveOn = !!tour && status === "draft" && !moderator;
  const snapshot = (wa = whatsapp) => JSON.stringify([draft, wa.trim()]);
  const lastSaved = useRef(snapshot());
  const autoSave = async () => {
    if (!autosaveOn || !tour || save.isPending || submit.isPending) return;
    const now = snapshot();
    if (now === lastSaved.current) return;
    if (Object.keys(validate()).length > 0) return;
    const wa = whatsapp.trim() ? waDigits(whatsapp) : null;
    if (whatsapp.trim() && !wa) {
      // The one check said at once: under the field, without stopping the person.
      setWhatsappError(t.whatsapp.invalid);
      return;
    }
    try {
      const world = categories.data ? isWorld : null;
      const season = seasonToSave();
      await save.mutateAsync({
        id: tour.id,
        draft,
        world,
        ...(wa === savedWhatsapp ? {} : { whatsapp: wa ?? "" }),
        ...season,
      });
      if (season.seasonMonths) savedSeason.current = season.seasonMonths.join(",");
      lastSaved.current = now;
      setSavedWhatsapp(wa);
      setSavedNote("server");
    } catch {
      // The next change, «Далее» or «Опубликовать» saves again and says why it could not.
    }
  };
  const autoSaveRef = useRef(autoSave);
  autoSaveRef.current = autoSave;
  useEffect(() => {
    if (!autosaveOn) return;
    const timer = window.setTimeout(() => void autoSaveRef.current(), 2000);
    return () => window.clearTimeout(timer);
  }, [autosaveOn, draft, whatsapp]);
  useEffect(() => {
    if (!autosaveOn) return;
    const onHide = () => {
      if (document.visibilityState === "hidden") void autoSaveRef.current();
    };
    document.addEventListener("visibilitychange", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      // Leaving the editor (another page of the cabinet): what was typed is kept.
      void autoSaveRef.current();
    };
  }, [autosaveOn]);

  /** Saves and returns the tour id, or null on failure. */
  const persist = async (): Promise<string | null> => {
    setNotice(null);
    const e = validate();
    setErrors(e);
    if (Object.keys(e).length > 0) {
      setNotice({ tone: "error", text: Object.values(e)[0]! });
      if (mode !== "all") setStep(stepOfField(Object.keys(e)[0]!));
      return null;
    }
    const wa = whatsapp.trim() ? waDigits(whatsapp) : null;
    if (whatsapp.trim() && !wa) {
      setWhatsappError(t.whatsapp.invalid);
      setNotice({ tone: "error", text: t.whatsapp.invalid });
      if (mode !== "all") setStep("contact");
      return null;
    }
    try {
      // Until the tour types load, «Куда едем» is left as it was saved.
      const world = categories.data ? isWorld : null;
      const season = seasonToSave();
      const id = await save.mutateAsync({
        id: tour?.id ?? null,
        draft,
        world,
        ...(wa === savedWhatsapp ? {} : { whatsapp: wa ?? "" }),
        ...season,
        // A new tour is written in the editor's language (src/i18n/cabinet.ts).
        ...(tour ? {} : { originalLanguage: lang }),
      });
      setSavedWhatsapp(wa);
      if (season.seasonMonths) savedSeason.current = season.seasonMonths.join(",");
      if (wa) setWhatsapp(formatWa(wa));
      lastSaved.current = snapshot(wa ? formatWa(wa) : whatsapp);
      return id;
    } catch (err) {
      setNotice({ tone: "error", text: tourErrorMessage(err, dict) });
      return null;
    }
  };

  /** The moderator's save: what changed is told to the organizer. */
  const saveAsModerator = async () => {
    setNotice(null);
    const e = validate();
    setErrors(e);
    if (Object.keys(e).length > 0) {
      setNotice({ tone: "error", text: Object.values(e)[0]! });
      return;
    }
    if (!tour) return;
    try {
      const world = categories.data ? isWorld : null;
      const r = await adminSave.mutateAsync({ id: tour.id, draft, world, note });
      if (r.fields.length === 0) {
        setNotice({ tone: "success", text: staffTexts.tourModerator.nothingChanged });
        return;
      }
      setNote("");
      setNotice({
        tone: "success",
        text: (r.notified
          ? staffTexts.tourModerator.savedNotified
          : staffTexts.tourModerator.saved
        ).replace("{fields}", editFieldNames(r.fields)),
      });
    } catch (err) {
      setNotice({ tone: "error", text: moderatorEditErrorMessage(err) });
    }
  };

  const onSave = async (ev: FormEvent) => {
    ev.preventDefault();
    if (moderator) return saveAsModerator();
    const id = await persist();
    if (!id) return;
    if (!tour) {
      clearLocal(true);
      void navigate({
        to: "/organizer/tours/$tourId/edit",
        params: { tourId: id },
        search: { step: step === "start" ? "main" : step },
        replace: true,
      });
      return;
    }
    setNotice({ tone: "success", text: t.saved });
    setSavedNote("server");
  };

  /** A trip abroad needs a country (it has no places in Kyrgyzstan). */
  const readyForReview = () => {
    if (isWorld && draft.world && draft.world.countries.length === 0) {
      setNotice({ tone: "error", text: t.world.needCountry });
      return false;
    }
    return true;
  };

  const onSubmitForReview = async () => {
    if (!readyForReview()) return;
    const id = await persist();
    if (!id) return;
    try {
      await submit.mutateAsync(id);
      void navigate({ to: "/organizer/tours" });
    } catch (err) {
      const hint = (err as { hint?: string } | null)?.hint;
      if (!tour) {
        // The tour now exists: continue on its edit page, carrying the error along.
        void navigate({
          to: "/organizer/tours/$tourId/edit",
          params: { tourId: id },
          search: hint ? { submitError: hint } : {},
          replace: true,
        });
        return;
      }
      setNotice({ tone: "error", text: tourErrorMessage(err, dict) });
    }
  };

  const onPublish = async () => {
    if (!readyForReview()) return;
    // Unknown status (still loading, or the request failed): let the database decide.
    if (telegramReady || !telegram.data) return onSubmitForReview();
    const id = await persist();
    if (!id) return;
    if (!tour) {
      // The new tour exists now: its edit page opens the window (and Telegram's sign-in returns there).
      void navigate({
        to: "/organizer/tours/$tourId/edit",
        params: { tourId: id },
        search: { telegram: "connect" },
        replace: true,
      });
      return;
    }
    setTelegramOpen(true);
  };

  const closeTelegram = (open: boolean) => {
    setTelegramOpen(open);
    if (!open) onTelegramClose?.();
  };

  if (!user) return null;
  const busy = save.isPending || submit.isPending || adminSave.isPending || duplicate.isPending;

  const at = Math.max(steps.indexOf(step), 0);
  const prevStep = steps[at - 1];
  const nextStep = steps[at + 1];
  const goTo = (next: WizardStep) => {
    setStep(next);
    setNotice(null);
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  };

  /** «Далее»: this step's checks, then a save — or, before the tour has a price, this browser. */
  const onNext = async () => {
    if (!nextStep) return;
    if (step === "start") return goTo(nextStep);
    const all = validate();
    const here = Object.fromEntries(
      Object.entries(all).filter(([key]) => stepOfField(key) === step),
    ) as Errors;
    if (Object.keys(here).length > 0) {
      setErrors(here);
      setNotice({ tone: "error", text: Object.values(here)[0]! });
      return;
    }
    setErrors({});
    if (!tour && Object.keys(all).length > 0) {
      setSavedNote("local");
      return goTo(nextStep);
    }
    const id = await persist();
    if (!id) return;
    if (!tour) {
      clearLocal(true);
      void navigate({
        to: "/organizer/tours/$tourId/edit",
        params: { tourId: id },
        search: { step: nextStep },
        replace: true,
      });
      return;
    }
    setSavedNote("server");
    goTo(nextStep);
  };

  const chooseTemplate = (tpl: TourTemplate) => {
    setDraft((d) => applyTemplate(d, tpl, categories.data ?? []));
    setTemplateId(tpl.id);
    goTo("main");
  };
  const copyTour = async (id: string) => {
    try {
      const copyId = (await duplicate.mutateAsync(id)) as string;
      clearLocal(true);
      void navigate({
        to: "/organizer/tours/$tourId/edit",
        params: { tourId: copyId },
        search: { step: "main" },
      });
    } catch (err) {
      setNotice({ tone: "error", text: tourErrorMessage(err, dict) });
    }
  };
  const restart = () => {
    clearLocal();
    setDraft(emptyDraft);
    setWhatsapp("");
    setTemplateId(null);
    setRestored(false);
    setSavedNote(null);
    goTo("start");
  };

  const category = categories.data?.find((c) => c.id === draft.category_ids[0]);
  const preview: PreviewData = {
    draft,
    categoryName: category ? refName(lang, category) : null,
    placeNames: draft.location_ids
      .map((id) => locations.data?.find((l) => l.id === id))
      .filter((l) => !!l)
      .map((l) => refName(lang, l)),
  };
  const multiDay = Number(draft.duration_hours || 0) > 24;
  const hasProgram = draft.days.some((d) => d.title.trim() || d.description.trim());
  const tips =
    mode === "all" || step === "start"
      ? []
      : ramTips(step, draft, {
          horse: templateId === "horse" || (category?.slug ?? "").startsWith("horse"),
          abroad: isWorld,
          whatsapp: !!waDigits(whatsapp) || !!organizer.data?.public_whatsapp,
          dict,
        }).filter((tip) => !dismissed.includes(tip.id));
  const applyTip = (tip: RamTip, index: number) => {
    const action = tip.actions?.[index];
    if (action) setDraft((d) => action.apply(d));
    setDismissed((d) => [...d, tip.id]);
  };
  const ram = (className?: string) =>
    ramOff || tips.length === 0 ? null : (
      <RamBox
        tips={tips}
        step={step}
        onApply={applyTip}
        onDismiss={(tip) => setDismissed((d) => [...d, tip.id])}
        onClose={() => setRamOff(true)}
        {...(className ? { className } : {})}
      />
    );
  const template = tourTemplate(templateId, lang);

  const mainSection = (
    <Section title={t.sections.main}>
      {template && mode === "wizard" ? (
        <p className="rounded-[12px] bg-secondary px-4 py-3 text-[14px] text-primary">
          {t.wizard.templateNote.replace("{name}", template.title)}
        </p>
      ) : null}
      <Field id="tr-title" label={t.title} error={errors.title}>
        <TextInput
          id="tr-title"
          placeholder={t.titlePlaceholder}
          value={draft.title}
          maxLength={120}
          onChange={(e) => set("title", e.target.value)}
          aria-invalid={!!errors.title}
        />
      </Field>
      <CategoriesPicker
        value={draft.category_ids}
        onChange={(v) => set("category_ids", v)}
        error={errors.category_ids}
      />
      {/* «Вокруг света»: the route is countries and cities in «Куда едем», no places here. */}
      {isWorld ? null : (
        <LocationsPicker value={draft.location_ids} onChange={(v) => set("location_ids", v)} />
      )}
      <div className="grid gap-5 sm:grid-cols-2">
        <DurationField
          id="tr-duration"
          value={draft.duration_hours}
          error={errors.duration_hours}
          onChange={(v) => set("duration_hours", v)}
        />
        <SelectField
          id="tr-format"
          label={t.format}
          value={draft.format}
          onChange={(v) => set("format", v as TourDraft["format"])}
          options={[
            ["group", t.formatGroup],
            ["individual", t.formatIndividual],
          ]}
        />
      </div>
      {/* «Лучший сезон»: the organizer's own, like WhatsApp — not for a moderator, not abroad. */}
      {isWorld || moderator ? null : (
        <SeasonPicker
          value={draft.season_months}
          onChange={(v) => set("season_months", v)}
          fallback={defaultSeasonMonths(category ? [category.slug] : [])}
        />
      )}
    </Section>
  );
  const priceSection = (
    <Section title={t.sections.price}>
      <div className="grid gap-5 sm:grid-cols-2">
        <NumberField
          id="tr-price"
          label={t.price}
          value={draft.price_kgs}
          error={errors.price_kgs}
          onChange={(v) => set("price_kgs", v)}
          // The price is agreed with the organizer: only they change it.
          {...(moderator ? { disabled: true, hint: staffTexts.tourModerator.priceLocked } : {})}
        />
        <NumberField
          id="tr-max"
          label={t.maxParticipants}
          value={draft.max_participants}
          error={errors.max_participants}
          onChange={(v) => set("max_participants", v)}
        />
        <SelectField
          id="tr-difficulty"
          label={t.difficulty}
          value={draft.difficulty}
          onChange={(v) => set("difficulty", v as TourDraft["difficulty"])}
          options={[
            ["easy", dict.tourPage.difficulty.easy],
            ["medium", dict.tourPage.difficulty.medium],
            ["hard", dict.tourPage.difficulty.hard],
          ]}
        />
      </div>
      <details
        open={moreOpen || mode === "all"}
        onToggle={(e) => setMoreOpen(e.currentTarget.open)}
        className="group rounded-[12px] border border-border"
      >
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-[15px] font-semibold text-foreground">
          {t.wizard.more}
          <ChevronDown className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180" />
        </summary>
        <div className="flex flex-col gap-5 border-t border-border p-4">
          <div className="grid gap-5 sm:grid-cols-2">
            <NumberField
              id="tr-min"
              label={t.minParticipants}
              value={draft.min_participants}
              error={errors.min_participants}
              onChange={(v) => set("min_participants", v)}
            />
            <NumberField
              id="tr-age"
              label={t.minAge}
              value={draft.min_age}
              error={errors.min_age}
              onChange={(v) => set("min_age", v)}
            />
          </div>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field id="tr-start" label={t.startPoint}>
              <TextInput
                id="tr-start"
                value={draft.start_point}
                maxLength={200}
                onChange={(e) => set("start_point", e.target.value)}
              />
            </Field>
            <Field id="tr-end" label={t.endPoint}>
              <TextInput
                id="tr-end"
                value={draft.end_point}
                maxLength={200}
                onChange={(e) => set("end_point", e.target.value)}
              />
            </Field>
          </div>
          <Field id="tr-req" label={t.requirements}>
            <textarea
              id="tr-req"
              rows={3}
              maxLength={2000}
              value={draft.requirements}
              onChange={(e) => set("requirements", e.target.value)}
              className={textareaClass}
            />
          </Field>
        </div>
      </details>
    </Section>
  );
  const descriptionSection = (
    <Section title={t.sections.description}>
      <Field id="tr-short" label={t.shortDescription} hint={t.shortDescriptionHint}>
        <textarea
          id="tr-short"
          rows={2}
          maxLength={300}
          value={draft.short_description}
          onChange={(e) => set("short_description", e.target.value)}
          className={textareaClass}
        />
      </Field>
      <Field
        id="tr-descr"
        label={multiDay || mode === "all" ? t.description : t.wizard.oneDay}
        hint={multiDay || mode === "all" ? undefined : t.wizard.oneDayHint}
      >
        <textarea
          id="tr-descr"
          rows={7}
          maxLength={5000}
          value={draft.description}
          onChange={(e) => set("description", e.target.value)}
          className={textareaClass}
        />
      </Field>
    </Section>
  );
  const programPart = (
    <>
      {multiDay || hasProgram || mode === "all" ? (
        <Section title={t.sections.program}>
          <DaysEditor value={draft.days} onChange={(v) => set("days", v)} />
        </Section>
      ) : null}
      {descriptionSection}
      <Section title={t.sections.details}>
        <div className={cn("grid gap-5 md:grid-cols-3", mode !== "all" && "xl:grid-cols-1")}>
          {(
            [
              ["included", t.included],
              ["not_included", t.notIncluded],
              ["what_to_bring", t.whatToBring],
            ] as const
          ).map(([key, label]) => (
            <Field key={key} id={`tr-${key}`} label={label} hint={t.listHint}>
              <textarea
                id={`tr-${key}`}
                rows={5}
                value={draft[key]}
                onChange={(e) => set(key, e.target.value)}
                className={textareaClass}
              />
            </Field>
          ))}
        </div>
      </Section>
    </>
  );
  const quality = <TourQualityCheck draft={draft} abroad={isWorld} moderator={moderator} />;
  const content: Record<WizardStep, ReactNode> = {
    start: (
      <StartStep
        myTours={myTours.data ?? []}
        copying={duplicate.isPending ? (duplicate.variables ?? null) : null}
        onTemplate={chooseTemplate}
        onCopy={(id) => void copyTour(id)}
        onEmpty={() => goTo("main")}
      />
    ),
    main: (
      <>
        {mainSection}
        {isWorld ? (
          <Section title={t.sections.world}>
            {draft.world ? (
              <WorldFields value={draft.world} onChange={(v) => set("world", v)} />
            ) : (
              <FormAlert tone="error">{t.world.routeLoadError}</FormAlert>
            )}
          </Section>
        ) : null}
      </>
    ),
    photos: (
      <Section title={t.sections.photos}>
        <PhotosEditor userId={user.id} value={draft.photos} onChange={(v) => set("photos", v)} />
      </Section>
    ),
    price: priceSection,
    program: programPart,
    contact: (
      <>
        {moderator ? null : (
          <Section title={t.sections.contact}>
            <ContactFields
              value={whatsapp}
              error={whatsappError}
              title={draft.title.trim()}
              onChange={(v) => {
                setWhatsapp(v);
                setWhatsappError(undefined);
              }}
            />
          </Section>
        )}
        {quality}
      </>
    ),
  };

  const stepped = mode !== "all";
  const withSide = stepped && step !== "start";
  const outlineButton =
    "inline-flex h-12 items-center justify-center gap-2 rounded-[12px] border border-border bg-card px-4 text-[15px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary disabled:opacity-60";
  const primaryButton =
    "inline-flex h-12 min-w-0 items-center justify-center gap-2 rounded-[12px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90 disabled:opacity-60";

  const actionBar = (
    <div
      className={cn(
        "glass z-10 flex flex-col gap-2 rounded-[20px] border border-border/60 p-3 shadow-[var(--shadow-card)] transition-[transform,opacity] duration-200 md:sticky md:bottom-4 md:gap-3 md:p-4",
        keyboardOpen && "md:pointer-events-none md:translate-y-[calc(100%+16px)] md:opacity-0",
      )}
    >
      {mode === "wizard" && nextStep ? (
        <>
          {notice ? <FormAlert tone={notice.tone}>{notice.text}</FormAlert> : null}
          <div className="flex items-center gap-2 md:gap-3">
            {prevStep ? (
              <button
                type="button"
                onClick={() => goTo(prevStep)}
                aria-label={t.wizard.back}
                className={cn(outlineButton, "w-12 shrink-0 px-0 md:w-auto md:px-5")}
              >
                <ChevronLeft className="h-4 w-4" />
                <span className="hidden md:inline">{t.wizard.back}</span>
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => void onNext()}
              disabled={busy}
              data-testid="wizard-next"
              className={cn(primaryButton, "flex-1 md:ml-auto md:flex-none md:px-6")}
            >
              {save.isPending ? <Loader2 className="h-4 w-4 shrink-0 animate-spin" /> : null}
              <span className="truncate">
                {t.wizard.next.replace("{step}", t.wizard.steps[nextStep].toLowerCase())}
              </span>
              <ChevronRight className="h-4 w-4 shrink-0" />
            </button>
          </div>
        </>
      ) : (
        <>
          {notice ? <FormAlert tone={notice.tone}>{notice.text}</FormAlert> : null}
          {moderator ? (
            <Field
              id="tr-moderator-note"
              label={staffTexts.tourModerator.note}
              hint={staffTexts.tourModerator.noteHint}
            >
              <textarea
                id="tr-moderator-note"
                rows={2}
                maxLength={500}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className={textareaClass}
              />
            </Field>
          ) : null}
          <div className="flex flex-col gap-2 md:flex-row md:items-center md:gap-3">
            {/* A tour not yet published: «Опубликовать» is the one action (it saves first);
                the tour saves itself meanwhile. A rejected one also keeps «Сохранить
                изменения»; a tour that went through moderation — only that. */}
            {canSubmit ? (
              <button
                type="button"
                onClick={() => void onPublish()}
                disabled={busy}
                title={t.submitHint}
                data-testid="tour-publish"
                className={cn(primaryButton, "w-full md:w-auto md:px-6")}
              >
                {submit.isPending ? (
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                ) : (
                  <Send className="h-4 w-4 shrink-0" />
                )}
                <span className="truncate">{t.submit}</span>
              </button>
            ) : null}
            {moderator || !canSubmit ? (
              <SubmitButton
                loading={(save.isPending && !submit.isPending) || adminSave.isPending}
                disabled={busy}
                className="w-full md:w-auto md:px-6"
              >
                {moderator ? staffTexts.tourModerator.save : t.saveChanges}
              </SubmitButton>
            ) : status === "rejected" ? (
              <button
                type="submit"
                disabled={busy}
                className={cn(outlineButton, "w-full md:w-auto md:px-6")}
              >
                {save.isPending && !submit.isPending ? (
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                ) : null}
                {t.saveChanges}
              </button>
            ) : null}
            {tour ? (
              <Link
                to="/tours/$slug"
                params={{ slug: tour.slug }}
                target="_blank"
                aria-label={t.preview}
                title={t.preview}
                className="inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-[12px] px-3 text-[15px] font-semibold text-primary transition-colors duration-150 hover:bg-secondary md:ml-auto md:h-12 md:w-auto"
              >
                {t.preview}
                <ExternalLink className="h-4 w-4" />
              </Link>
            ) : null}
          </div>
          {canSubmit ? (
            <p className="text-[13px] text-muted-foreground" data-testid="tour-publish-hint">
              {status === "draft" ? `${t.autosaveHint} ${t.submitHint}` : t.submitHint}
            </p>
          ) : null}
        </>
      )}
    </div>
  );

  const savedText =
    savedNote === "server" ? t.wizard.saved : savedNote === "local" ? t.wizard.savedLocal : null;

  return (
    <form onSubmit={onSave} noValidate className="flex flex-col gap-6">
      {header ? <TourEditorHeader title={tour ? t.editTitle : t.newTitle} /> : null}
      {tour && canSubmit ? (
        <TelegramConnectDialog
          open={telegramOpen}
          onOpenChange={closeTelegram}
          returnTo={`/organizer/tours/${tour.id}/edit?telegram=connect`}
          reason={t.telegram.savedReason}
          onReady={() => void onSubmitForReview()}
        />
      ) : null}
      {moderator ? (
        <p className="rounded-[12px] border border-warning/30 bg-warning/10 px-4 py-3 text-[15px] text-foreground">
          {staffTexts.tourModerator.intro}
        </p>
      ) : tour ? (
        <ModerationEditsNotice tourId={tour.id} />
      ) : null}
      {moderator ? null : status === "hidden" && tour?.admin_hidden_reason ? (
        <FormAlert tone="error">
          {t.hiddenByAdminNote.replace("{reason}", tour.admin_hidden_reason)}
        </FormAlert>
      ) : status === "published" || status === "hidden" ? (
        <FormAlert tone="error">{t.republishWarning}</FormAlert>
      ) : status === "pending_review" ? (
        <p className="rounded-[12px] border border-warning/30 bg-warning/10 px-4 py-3 text-[15px] text-foreground">
          {t.pendingNote}
        </p>
      ) : status === "rejected" && tour?.rejection_codes.length ? (
        <RejectionNotice
          codes={tour.rejection_codes}
          reason={tour.rejection_reason}
          onStep={goTo}
          onTranslation={() =>
            void navigate({
              to: "/organizer/tours/$tourId/edit",
              params: { tourId: tour.id },
              search: { tab: "translation" },
            })
          }
        />
      ) : status === "rejected" && tour?.rejection_reason ? (
        <FormAlert tone="error">
          {t.rejectedNote.replace("{reason}", tour.rejection_reason)}
        </FormAlert>
      ) : null}
      {restored && mode === "wizard" ? (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-[12px] bg-secondary px-4 py-3 text-[14px] text-foreground">
          {t.wizard.restored}
          <button
            type="button"
            onClick={restart}
            className="font-semibold text-primary hover:underline"
          >
            {t.wizard.restart}
          </button>
        </p>
      ) : null}
      {stepped ? (
        <div className="flex flex-col gap-2">
          <StepPills
            steps={steps}
            current={step}
            numbered={mode === "wizard"}
            done={(s) =>
              mode === "wizard" &&
              (steps.indexOf(s) < at || (s === "start" && (!!tour || !!templateId)))
            }
            onPick={goTo}
          />
          {mode === "wizard" && step !== "start" ? (
            <p className="flex flex-wrap items-center justify-between gap-2 text-[14px] font-semibold text-muted-foreground">
              <span>
                {t.wizard.stepOf
                  .replace("{i}", String(at + 1))
                  .replace("{n}", String(steps.length))
                  .replace("{step}", t.wizard.steps[step])}
              </span>
              {savedText ? (
                <span className="text-success" data-testid="wizard-saved">
                  {savedText}
                </span>
              ) : null}
            </p>
          ) : null}
        </div>
      ) : null}
      {withSide ? (
        <div className="xl:hidden">
          <TourPreviewStrip {...preview} />
        </div>
      ) : null}
      <div
        className={cn(
          "flex flex-col gap-6",
          withSide && "xl:grid xl:grid-cols-[minmax(0,1fr)_320px] xl:items-start xl:gap-8",
        )}
      >
        <div className="flex min-w-0 flex-col gap-6">
          {stepped ? (
            content[step]
          ) : (
            <>
              {mainSection}
              {isWorld ? (
                <Section title={t.sections.world}>
                  {draft.world ? (
                    <WorldFields value={draft.world} onChange={(v) => set("world", v)} />
                  ) : (
                    <FormAlert tone="error">{t.world.routeLoadError}</FormAlert>
                  )}
                </Section>
              ) : null}
              <Section title={t.sections.photos}>
                <PhotosEditor
                  userId={user.id}
                  value={draft.photos}
                  onChange={(v) => set("photos", v)}
                />
              </Section>
              {priceSection}
              {programPart}
              {quality}
            </>
          )}
          {withSide ? ram("xl:hidden") : null}
          {step === "start" && stepped ? null : actionBar}
        </div>
        {withSide ? (
          <aside className="hidden xl:sticky xl:top-24 xl:flex xl:flex-col xl:gap-4">
            <p className="flex items-center gap-1.5 text-[14px] font-semibold text-muted-foreground">
              <Eye className="h-4 w-4" aria-hidden />
              {t.wizard.preview.title}
            </p>
            <TourPreviewCard {...preview} />
            {ram()}
            {ramOff ? (
              <button
                type="button"
                onClick={() => setRamOff(false)}
                className="self-start text-[14px] font-semibold text-primary hover:underline"
              >
                {t.wizard.ram.show}
              </button>
            ) : null}
          </aside>
        ) : null}
      </div>
    </form>
  );
}

export function TourEditorHeader({ title }: { title: string }) {
  const dict = useCabinetT();
  const t = dict.tourEditor;
  return (
    <div>
      <Link
        to="/organizer/tours"
        className="inline-flex min-h-10 items-center gap-1.5 text-[15px] font-semibold text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
        {t.back}
      </Link>
      <h1 className="h2-display mt-3 text-foreground">{title}</h1>
    </div>
  );
}

/** «Связь с туристами»: this tour's WhatsApp, or the profile's public number when empty. */
function ContactFields({
  value,
  error,
  title,
  onChange,
}: {
  value: string;
  error: string | undefined;
  title: string;
  onChange: (value: string) => void;
}) {
  const dict = useCabinetT();
  const t = dict.tourEditor;
  const profile = useMyOrganizer().data;
  const fromProfile = profile?.public_whatsapp ?? null;
  return (
    <>
      <Field
        id="tr-whatsapp"
        label={t.whatsapp.label}
        error={error}
        hint={
          fromProfile
            ? t.whatsapp.fromProfile.replace("{number}", formatWa(fromProfile))
            : t.whatsapp.none
        }
      >
        <TextInput
          id="tr-whatsapp"
          type="tel"
          inputMode="tel"
          placeholder={fromProfile ? formatWa(fromProfile) : t.whatsapp.placeholder}
          value={value}
          maxLength={24}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={!!error}
          data-testid="tour-whatsapp"
        />
      </Field>
      <p className="text-[14px] text-muted-foreground">
        {t.whatsapp.hint.replace("{title}", title || "…")}{" "}
        <Link to="/organizer/profile" className="font-semibold text-primary hover:underline">
          {t.whatsapp.profileLink}
        </Link>
      </p>
    </>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <FormCard className="flex flex-col gap-5">
      <h2 className="h3-display text-foreground">{title}</h2>
      {children}
    </FormCard>
  );
}

function NumberField({
  id,
  label,
  hint,
  value,
  error,
  onChange,
  disabled = false,
}: {
  id: string;
  label: string;
  hint?: string;
  value: string;
  error?: string | undefined;
  onChange: (v: string) => void;
  disabled?: boolean;
}) {
  return (
    <Field id={id} label={label} hint={hint} error={error}>
      <TextInput
        id={id}
        inputMode="numeric"
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value.replace(/[^\d]/g, ""))}
        aria-invalid={!!error}
      />
    </Field>
  );
}

/**
 * What moderation changed in the organizer's tour (docs/moderators.md), until
 * they press «Понятно». Their own next save sends a published tour to review
 * as always, so they can undo an edit they do not agree with.
 */
function ModerationEditsNotice({ tourId }: { tourId: string }) {
  const lang = useCabinetLang();
  const dict = useCabinetT();
  const t = dict.tourEditor;
  const edits = useMyTourModerationEdits();
  const seen = useMarkModerationEditsSeen();
  const mine = (edits.data ?? []).filter((e) => e.tour_id === tourId);
  if (mine.length === 0) return null;
  return (
    <div
      role="status"
      data-testid="moderation-edits"
      className="flex flex-col gap-2 rounded-[12px] border border-primary/30 bg-primary/5 px-4 py-3 text-[15px] text-foreground"
    >
      <p className="font-semibold">{t.moderatorEdits.title}</p>
      <ul className="flex flex-col gap-1">
        {mine.slice(0, 3).map((e) => (
          <li key={e.id}>
            {t.moderatorEdits.line
              .replace("{date}", formatDate(lang, new Date(e.created_at), EDIT_DATE))
              .replace("{fields}", editFieldNames(e.fields, dict))}
            {e.note ? <> {t.moderatorEdits.note.replace("{note}", e.note)}</> : null}
          </li>
        ))}
      </ul>
      <p className="text-[14px] text-muted-foreground">{t.moderatorEdits.hint}</p>
      <button
        type="button"
        onClick={() => seen.mutate(tourId)}
        disabled={seen.isPending}
        className="inline-flex h-10 w-fit items-center rounded-[10px] border border-primary bg-card px-4 text-[14px] font-semibold text-primary transition-colors duration-150 hover:bg-secondary disabled:opacity-60"
      >
        {t.moderatorEdits.ok}
      </button>
    </div>
  );
}

const EDIT_DATE = { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" } as const;

function SelectField({
  id,
  label,
  value,
  onChange,
  options,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: [string, string][];
}) {
  return (
    <Field id={id} label={label}>
      <div className="relative">
        <select
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={selectClass}
        >
          {options.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
        <ChevronDown className="pointer-events-none absolute right-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
      </div>
    </Field>
  );
}

function Chip({
  selected,
  onClick,
  children,
  kind = "checkbox",
}: {
  selected: boolean;
  onClick: () => void;
  children: ReactNode;
  /** «radio»: one of a group (the tour's kind). */
  kind?: "checkbox" | "radio";
}) {
  return (
    <button
      type="button"
      role={kind}
      aria-checked={selected}
      onClick={onClick}
      className={cn(
        "inline-flex h-10 items-center rounded-full border px-3.5 text-[14px] font-semibold transition-colors duration-150",
        selected
          ? "border-primary bg-primary text-primary-foreground"
          : "border-border bg-card text-foreground hover:bg-secondary",
      )}
    >
      {children}
    </button>
  );
}

const toggle = (list: string[], id: string) =>
  list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

/**
 * The tour's kind (docs/catalog.md, «Один вид»): one per tour. A tap chooses
 * it instead of the one before; a tap on the chosen one clears it. A tour
 * saved with several before this rule shows them all and asks to keep one.
 */
function CategoriesPicker({
  value,
  onChange,
  error,
}: {
  value: string[];
  onChange: (v: string[]) => void;
  error?: string | undefined;
}) {
  const lang = useCabinetLang();
  const dict = useCabinetT();
  const t = dict.tourEditor;
  const categories = useCategories();
  if (!categories.data?.length) return null;
  const several = value.length > 1;
  return (
    <div className="flex flex-col gap-2">
      <div>
        <span id="tr-kind" className="text-[15px] font-semibold text-foreground">
          {t.categories}
        </span>
        <p className="text-[14px] text-muted-foreground">{t.categoriesHint}</p>
      </div>
      <div role="radiogroup" aria-labelledby="tr-kind" className="flex flex-wrap gap-2">
        {categories.data.map((c) => (
          <Chip
            key={c.id}
            kind="radio"
            selected={value.includes(c.id)}
            onClick={() => onChange(value.length === 1 && value[0] === c.id ? [] : [c.id])}
          >
            {refName(lang, c)}
          </Chip>
        ))}
      </div>
      {several || error ? (
        <p role="alert" className="text-[14px] font-medium text-destructive">
          {error ?? t.oneCategory}
        </p>
      ) : null}
    </div>
  );
}

function LocationsPicker({
  value,
  onChange,
}: {
  value: string[];
  onChange: (v: string[]) => void;
}) {
  const lang = useCabinetLang();
  const dict = useCabinetT();
  const t = dict.tourEditor;
  const regions = useRegions();
  const locations = useLocations();
  const [region, setRegion] = useState("");
  const byId = useMemo(
    () => new Map((locations.data ?? []).map((l) => [l.id, l])),
    [locations.data],
  );
  const placeName = (id: string) => {
    const l = byId.get(id);
    return l ? refName(lang, l) : "…";
  };
  const inRegion = (locations.data ?? []).filter((l) => l.region_id === region);
  const elsewhere = value.filter((id) => !region || byId.get(id)?.region_id !== region);

  return (
    <div className="flex flex-col gap-3">
      <div>
        <span className="text-[15px] font-semibold text-foreground">{t.locations}</span>
        <p className="text-[14px] text-muted-foreground">{t.locationsHint}</p>
      </div>
      {/* The chosen places of the other regions: the open region shows its own below. */}
      {elsewhere.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {elsewhere.map((id) => (
            <Chip key={id} selected onClick={() => onChange(toggle(value, id))}>
              {placeName(id)} ×
            </Chip>
          ))}
        </div>
      ) : null}
      <div className="relative max-w-sm">
        <select
          aria-label={t.pickRegion}
          value={region}
          onChange={(e) => setRegion(e.target.value)}
          className={cn(selectClass, !region && "text-muted-foreground")}
        >
          <option value="">{t.pickRegion}</option>
          {(regions.data ?? []).map((r) => (
            <option key={r.id} value={r.id} className="text-foreground">
              {refName(lang, r)}
            </option>
          ))}
        </select>
        <ChevronDown className="pointer-events-none absolute right-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
      </div>
      {region ? (
        <div className="flex flex-wrap gap-2">
          {inRegion.map((l) => (
            <Chip
              key={l.id}
              selected={value.includes(l.id)}
              onClick={() => onChange(toggle(value, l.id))}
            >
              {refName(lang, l)}
            </Chip>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function DaysEditor({
  value,
  onChange,
}: {
  value: TourDraft["days"];
  onChange: (v: TourDraft["days"]) => void;
}) {
  const dict = useCabinetT();
  const t = dict.tourEditor;
  const update = (i: number, patch: Partial<TourDraft["days"][number]>) =>
    onChange(value.map((d, j) => (j === i ? { ...d, ...patch } : d)));
  return (
    <div className="flex flex-col gap-4">
      {value.map((d, i) => (
        <div key={i} className="flex flex-col gap-3 rounded-[12px] border border-border p-4">
          <div className="flex items-center justify-between">
            <span className="text-[13px] font-semibold uppercase tracking-wide text-primary">
              {dict.tourPage.day.replace("{n}", String(i + 1))}
            </span>
            {value.length > 1 ? (
              <button
                type="button"
                onClick={() => onChange(value.filter((_, j) => j !== i))}
                aria-label={t.removeDay}
                className="flex h-10 w-10 items-center justify-center rounded-[10px] text-muted-foreground transition-colors duration-150 hover:bg-destructive/5 hover:text-destructive"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            ) : null}
          </div>
          <TextInput
            aria-label={t.dayTitle}
            placeholder={t.dayTitle}
            value={d.title}
            maxLength={200}
            onChange={(e) => update(i, { title: e.target.value })}
          />
          <textarea
            aria-label={t.dayDescription}
            placeholder={t.dayDescription}
            rows={3}
            maxLength={3000}
            value={d.description}
            onChange={(e) => update(i, { description: e.target.value })}
            className={textareaClass}
          />
        </div>
      ))}
      {value.length < 30 ? (
        <button
          type="button"
          onClick={() => onChange([...value, { title: "", description: "" }])}
          className="inline-flex h-11 items-center gap-2 self-start rounded-[12px] border border-dashed border-border px-4 text-[15px] font-semibold text-primary transition-colors duration-150 hover:bg-secondary"
        >
          <Plus className="h-4 w-4" />
          {t.addDay}
        </button>
      ) : null}
    </div>
  );
}

function PhotosEditor({
  userId,
  value,
  onChange,
}: {
  userId: string;
  value: string[];
  onChange: (v: string[]) => void;
}) {
  const dict = useCabinetT();
  const t = dict.tourEditor;
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(value);
  latest.current = value;

  const onPick = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.target.files ?? [])];
    e.target.value = "";
    setError(null);
    const room = MAX_PHOTOS - latest.current.length;
    const photo = dict.cabinet.account.profile.photo;
    const badType = files.some((f) => !PHOTO_TYPES.includes(f.type));
    const tooBig = files.some((f) => PHOTO_TYPES.includes(f.type) && f.size > PHOTO_MAX_BYTES);
    const accepted = files.filter((f) => PHOTO_TYPES.includes(f.type) && f.size <= PHOTO_MAX_BYTES);
    if (badType || tooBig)
      setError([badType && photo.badType, tooBig && photo.tooBig].filter(Boolean).join(". "));
    const batch = accepted.slice(0, Math.max(0, room));
    setUploading(batch.length);
    for (const file of batch) {
      try {
        const url = await uploadTourPhoto(userId, file);
        onChange([...latest.current, url]);
        latest.current = [...latest.current, url];
      } catch {
        setError(dict.auth.errors.generic);
      } finally {
        setUploading((n) => n - 1);
      }
    }
  };

  const move = (i: number, dir: -1 | 1) => {
    const next = [...value];
    const j = i + dir;
    [next[i], next[j]] = [next[j]!, next[i]!];
    onChange(next);
  };

  return (
    <div className="flex flex-col gap-3">
      <p className="text-[14px] text-muted-foreground">
        {t.photosHint.replace("{max}", String(MAX_PHOTOS))}
      </p>
      {error ? <p className="text-[14px] text-destructive">{error}</p> : null}
      <ul className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 sm:grid-cols-3 lg:grid-cols-4">
        {value.map((url, i) => (
          <li
            key={url}
            className="group relative aspect-[4/3] overflow-hidden rounded-[12px] border border-border bg-muted"
          >
            <img src={url} alt="" loading="lazy" className="h-full w-full object-cover" />
            {i === 0 ? (
              <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-primary px-2 py-0.5 text-[12px] font-semibold text-primary-foreground">
                <Star className="h-3 w-3" />
                {t.cover}
              </span>
            ) : null}
            <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-1 bg-foreground/60 p-1.5">
              <div className="flex gap-1">
                <IconButton label={t.moveLeft} disabled={i === 0} onClick={() => move(i, -1)}>
                  <ChevronLeft className="h-4 w-4" />
                </IconButton>
                <IconButton
                  label={t.moveRight}
                  disabled={i === value.length - 1}
                  onClick={() => move(i, 1)}
                >
                  <ChevronRight className="h-4 w-4" />
                </IconButton>
                {i > 0 ? (
                  <IconButton
                    label={t.makeCover}
                    onClick={() => onChange([url, ...value.filter((u) => u !== url)])}
                  >
                    <Star className="h-4 w-4" />
                  </IconButton>
                ) : null}
              </div>
              <IconButton
                label={t.removePhoto}
                onClick={() => onChange(value.filter((u) => u !== url))}
              >
                <Trash2 className="h-4 w-4" />
              </IconButton>
            </div>
          </li>
        ))}
        {uploading > 0 ? (
          <li className="flex aspect-[4/3] flex-col items-center justify-center gap-2 rounded-[12px] border border-dashed border-border text-[13px] text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin" />
            {t.uploading}
          </li>
        ) : null}
        {value.length + uploading < MAX_PHOTOS ? (
          <li>
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-2 rounded-[12px] border border-dashed border-border text-[14px] font-semibold text-primary transition-colors duration-150 hover:bg-secondary"
            >
              <ImagePlus className="h-6 w-6" />
              {t.addPhotos}
            </button>
          </li>
        ) : null}
      </ul>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={PHOTO_TYPES.join(",")}
        onChange={onPick}
        className="hidden"
      />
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
      className="flex h-10 w-10 items-center justify-center rounded-[8px] text-card transition-colors duration-150 hover:bg-card/20 disabled:opacity-40"
    >
      {children}
    </button>
  );
}

/** «Проверка перед модерацией»: what a moderator would send back, what sells better. */
export function TourQualityCheck({
  draft,
  abroad,
  moderator = false,
}: {
  draft: TourForQuality;
  abroad: boolean;
  moderator?: boolean;
}) {
  const dict = useCabinetT();
  const t = dict.tourEditor;
  const q = t.quality;
  const hints = tourQuality(draft, { abroad });
  return (
    <section
      aria-label={moderator ? q.moderatorTitle : q.title}
      data-testid="tour-quality"
      className="rounded-[16px] border border-border bg-card p-4 md:p-5"
    >
      <h2 className="text-[17px] font-bold text-foreground">
        {moderator ? q.moderatorTitle : q.title}
      </h2>
      {hints.length === 0 ? (
        <p
          className="mt-2 flex items-center gap-2 text-[15px] text-success"
          data-testid="tour-quality-ok"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden />
          {q.ok}
        </p>
      ) : (
        <>
          {moderator ? null : <p className="mt-1 text-[14px] text-muted-foreground">{q.intro}</p>}
          <ul className="mt-3 space-y-2">
            {hints.map((h) => (
              <li
                key={h.id}
                data-hint={h.id}
                data-level={h.level}
                className="flex items-start gap-2.5 text-[15px] text-foreground"
              >
                {h.level === "warn" ? (
                  <AlertTriangle
                    className="mt-0.5 h-4 w-4 shrink-0 text-warning"
                    aria-label={q.warn}
                  />
                ) : (
                  <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-label={q.tip} />
                )}
                <span>{q.hints[h.id]}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

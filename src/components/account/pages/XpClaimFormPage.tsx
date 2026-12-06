import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, Mountain, Sparkles } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { accountPath } from "@/components/account/paths";
import { SectionTitle } from "@/components/account/EmptyState";
import { Field, FormAlert, SubmitButton, TextInput } from "@/components/auth/AuthForm";
import { Checkbox } from "@/components/ui/checkbox";
import { ClaimPhotoField } from "@/components/xp/claims/ClaimPhotos";
import { useClaimPhotoPicker } from "@/components/xp/claims/useClaimPhotoPicker";
import { refName, useLang, useT } from "@/i18n";
import { useAuth } from "@/lib/auth";
import { useFlag } from "@/lib/siteFlags";
import { useLocations } from "@/lib/tours";
import {
  bishkekToday,
  claimDefaultXp,
  claimEarliestDate,
  claimErrorText,
  fill,
  cleanClaimOrphans,
  useClaimCatalog,
  useMyXpClaims,
  useSubmitXpClaim,
  XP_CLAIM_KINDS,
  XP_CLAIM_LIMITS,
  XP_CLAIM_REGIONS,
  type XpClaimKind,
} from "@/lib/xpClaims";

export const claimSelectClass =
  "h-12 w-full rounded-[12px] border border-input bg-card px-4 text-[16px] text-foreground transition-colors duration-150 focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20";
export const claimTextareaClass =
  "w-full resize-y rounded-[12px] border border-input bg-card px-4 py-3 text-[16px] text-foreground transition-colors duration-150 placeholder:text-muted-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20";

/** «Заявка на поход»: /account/xp/claim in every language (docs/xp-claims.md). */
export function XpClaimFormPage() {
  const lang = useLang();
  const t = useT().xpClaims;
  const open = useFlag("xp_claims");

  return (
    <div className="max-w-2xl">
      <Link
        to={accountPath(lang, "xpClaims")}
        className="inline-flex min-h-10 items-center gap-1.5 text-[15px] font-semibold text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden />
        {t.back}
      </Link>
      <div className="mt-3">
        <SectionTitle>{t.formTitle}</SectionTitle>
      </div>
      {open ? (
        <>
          <p className="mt-2 text-[16px] text-muted-foreground">{t.formIntro}</p>
          <ClaimForm />
        </>
      ) : (
        <div className="mt-6 flex flex-col items-start gap-3 rounded-[16px] border border-border bg-card p-6 shadow-[var(--shadow-card)]">
          <span className="flex h-12 w-12 items-center justify-center rounded-[12px] bg-secondary text-primary">
            <Mountain className="h-6 w-6" aria-hidden />
          </span>
          <h2 className="h3-display text-foreground">{t.closed}</h2>
          <p className="text-[15px] text-muted-foreground">{t.closedText}</p>
        </div>
      )}
    </div>
  );
}

function ClaimForm() {
  const lang = useLang();
  const t = useT().xpClaims;
  const { user } = useAuth();
  const navigate = useNavigate();
  const locations = useLocations().data;
  const rules = useClaimCatalog().data?.rules ?? [];
  const mine = useMyXpClaims().data;
  // Uploads left behind by an earlier, unsent form (docs/xp-claims.md, «Фото»).
  useEffect(() => {
    if (user && mine) void cleanClaimOrphans(user.id, mine).catch(() => undefined);
  }, [user, mine]);
  const submit = useSubmitXpClaim();
  const photos = useClaimPhotoPicker(XP_CLAIM_LIMITS.photosMax);

  const [kind, setKind] = useState<XpClaimKind>("peak");
  const [place, setPlace] = useState("");
  const [region, setRegion] = useState("");
  const [date, setDate] = useState("");
  const [altitude, setAltitude] = useState("");
  const [days, setDays] = useState("");
  const [description, setDescription] = useState("");
  const [truth, setTruth] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // A name from the catalog of places links the claim to it; any other text is a free place.
  const names = useMemo(
    () =>
      (locations ?? []).map((l) => ({
        id: l.id,
        name: refName(lang, l),
        keys: [refName(lang, l), l.name_ru].map((n) => n.trim().toLocaleLowerCase()),
      })),
    [locations, lang],
  );
  const placeKey = place.trim().toLocaleLowerCase();
  const location = placeKey ? names.find((n) => n.keys.includes(placeKey)) : undefined;

  const today = bishkekToday();
  const earliest = claimEarliestDate();
  const altitudeNum = altitude ? Number(altitude) : null;
  const daysNum = days ? Number(days) : null;
  const xp = claimDefaultXp(rules, altitudeNum, daysNum, date || null);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!user || busy) return;
    if (!place.trim() || (!location && !region) || !date) {
      setError(t.errors.invalid_data);
      return;
    }
    if (photos.ready.length < XP_CLAIM_LIMITS.photosMin) {
      setError(t.errors.xp_photos_count);
      return;
    }
    setBusy(true);
    try {
      await photos.uploadAndSend(user.id, (list) =>
        submit.mutateAsync({
          kind,
          locationId: location?.id ?? null,
          placeText: location ? null : place.trim(),
          regionCode: location ? null : region,
          hikeDate: date,
          altitude: altitudeNum,
          days: daysNum,
          description: description.trim(),
          photos: list,
        }),
      );
      toast.success(t.sent);
      await navigate({ to: accountPath(lang, "xpClaims") });
    } catch (err) {
      setError(claimErrorText(err, t.errors));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={onSubmit} noValidate className="mt-6 flex flex-col gap-6">
      <section className="flex flex-col gap-5 rounded-[16px] border border-border bg-card p-5 shadow-[var(--shadow-card)] md:p-6">
        <Field id="claim-kind" label={t.kind}>
          <select
            id="claim-kind"
            value={kind}
            onChange={(e) => setKind(e.target.value as XpClaimKind)}
            className={claimSelectClass}
          >
            {XP_CLAIM_KINDS.map((k) => (
              <option key={k} value={k}>
                {t.kinds[k]}
              </option>
            ))}
          </select>
        </Field>
        <Field id="claim-place" label={t.place} hint={t.placeHint}>
          <TextInput
            id="claim-place"
            value={place}
            maxLength={XP_CLAIM_LIMITS.placeMax}
            list="claim-place-list"
            autoComplete="off"
            onChange={(e) => setPlace(e.target.value)}
            required
          />
          <datalist id="claim-place-list">
            {names.map((n) => (
              <option key={n.id} value={n.name} />
            ))}
          </datalist>
        </Field>
        {!location ? (
          <Field id="claim-region" label={t.region}>
            <select
              id="claim-region"
              value={region}
              onChange={(e) => setRegion(e.target.value)}
              className={claimSelectClass}
              required
            >
              <option value="">{t.regionPick}</option>
              {XP_CLAIM_REGIONS.map((r) => (
                <option key={r} value={r}>
                  {t.regions[r]}
                </option>
              ))}
            </select>
          </Field>
        ) : null}
        <div className="grid gap-5 sm:grid-cols-3">
          <Field
            id="claim-date"
            label={t.date}
            hint={kind === "winter" ? t.winterHint : t.dateHint}
          >
            <TextInput
              id="claim-date"
              type="date"
              min={earliest}
              max={today}
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
            />
          </Field>
          <Field id="claim-altitude" label={t.altitude}>
            <TextInput
              id="claim-altitude"
              type="number"
              inputMode="numeric"
              min={0}
              max={8000}
              step={1}
              value={altitude}
              onChange={(e) => setAltitude(e.target.value.replace(/\D/g, "").slice(0, 4))}
            />
          </Field>
          <Field id="claim-days" label={t.days}>
            <TextInput
              id="claim-days"
              type="number"
              inputMode="numeric"
              min={1}
              max={60}
              step={1}
              value={days}
              onChange={(e) =>
                setDays(e.target.value.replace(/\D/g, "").replace(/^0+/, "").slice(0, 2))
              }
            />
          </Field>
        </div>
        <p className="-mt-2 text-[14px] text-muted-foreground">{t.altitudeHint}</p>
        <Field id="claim-description" label={t.description} hint={t.descriptionHint}>
          <textarea
            id="claim-description"
            rows={4}
            maxLength={XP_CLAIM_LIMITS.textMax}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className={claimTextareaClass}
          />
        </Field>
      </section>

      <section className="flex flex-col gap-3 rounded-[16px] border border-border bg-card p-5 shadow-[var(--shadow-card)] md:p-6">
        <h2 className="h3-display text-foreground">{t.photos}</h2>
        <ClaimPhotoField id="claim-photos" picker={photos} hint={t.photosHint} />
        {photos.error ? <FormAlert>{claimErrorText(photos.error, t.errors)}</FormAlert> : null}
      </section>

      <section className="flex flex-col gap-4 rounded-[16px] border border-border bg-card p-5 shadow-[var(--shadow-card)] md:p-6">
        {xp > 0 ? (
          <p className="inline-flex items-center gap-2 text-[16px] font-semibold text-foreground">
            <Sparkles className="h-5 w-5 text-primary" aria-hidden />
            {fill(t.xpPreview, { xp })}
          </p>
        ) : null}
        <p className="text-[14px] text-muted-foreground">{t.rules}</p>
        <p className="rounded-[12px] border border-warning/30 bg-warning/10 px-4 py-3 text-[15px] text-foreground">
          {t.warning}
        </p>
        <div className="flex items-start gap-3">
          <Checkbox
            id="claim-truth"
            checked={truth}
            onCheckedChange={(v) => setTruth(v === true)}
            className="mt-0.5 h-5 w-5 rounded-[6px]"
          />
          <label htmlFor="claim-truth" className="text-[15px] leading-snug text-foreground">
            {t.truth}
          </label>
        </div>
      </section>

      {error ? <FormAlert>{error}</FormAlert> : null}
      <SubmitButton
        loading={busy}
        disabled={!truth || busy || photos.preparing}
        className="sm:w-auto sm:self-start sm:px-8"
      >
        {busy ? t.sending : t.send}
      </SubmitButton>
    </form>
  );
}

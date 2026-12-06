import { Link } from "@tanstack/react-router";
import { Mountain, Plus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { accountPath } from "@/components/account/paths";
import { SectionTitle } from "@/components/account/EmptyState";
import { FormAlert, SubmitButton } from "@/components/auth/AuthForm";
import { ErrorBlock } from "@/components/LoadingBlock";
import { ListSkeleton } from "@/components/Skeletons";
import { ClaimPhotoField, StoredClaimPhoto } from "@/components/xp/claims/ClaimPhotos";
import { useClaimPhotoPicker } from "@/components/xp/claims/useClaimPhotoPicker";
import { claimTextareaClass } from "@/components/account/pages/XpClaimFormPage";
import { formatDateIn, useLang, useT } from "@/i18n";
import { useAuth } from "@/lib/auth";
import { useFlag } from "@/lib/siteFlags";
import { cn } from "@/lib/utils";
import {
  claimErrorText,
  claimPlace,
  fill,
  useAddXpClaimInfo,
  useMyXpClaims,
  XP_CLAIM_LIMITS,
  type MyXpClaim,
  type XpClaimStatus,
} from "@/lib/xpClaims";

const statusTone: Record<XpClaimStatus, string> = {
  pending: "bg-secondary text-primary",
  info_requested: "bg-warning/15 text-warning",
  approved: "bg-success/12 text-success",
  rejected: "bg-destructive/10 text-destructive",
};

/** «Мои заявки на походы»: /account/xp/claims in every language (docs/xp-claims.md). */
export function MyXpClaimsPage() {
  const lang = useLang();
  const t = useT().xpClaims;
  const open = useFlag("xp_claims");
  const claims = useMyXpClaims();

  const newLink = (
    <Link
      to={accountPath(lang, "xpClaim")}
      className="inline-flex h-11 items-center justify-center gap-2 rounded-[12px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
    >
      <Plus className="h-4 w-4" aria-hidden />
      {t.new}
    </Link>
  );

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SectionTitle>{t.listTitle}</SectionTitle>
        {open ? newLink : null}
      </div>
      <p className="mt-2 max-w-2xl text-[16px] text-muted-foreground">
        {open ? t.listIntro : t.closed}
      </p>
      <div className="mt-8">
        {claims.isPending ? (
          <ListSkeleton thumb={false} />
        ) : claims.isError ? (
          <ErrorBlock onRetry={() => void claims.refetch()} />
        ) : claims.data.length === 0 ? (
          <div className="flex flex-col items-start gap-4 rounded-[16px] border border-border bg-card p-8 shadow-[var(--shadow-card)]">
            <span className="flex h-12 w-12 items-center justify-center rounded-[12px] bg-secondary text-primary">
              <Mountain className="h-6 w-6" aria-hidden />
            </span>
            <div>
              <h2 className="h2-display text-foreground">{t.emptyTitle}</h2>
              <p className="mt-2 max-w-md text-[15px] text-muted-foreground">{t.emptyText}</p>
            </div>
            {open ? newLink : null}
          </div>
        ) : (
          <ul className="flex flex-col gap-4">
            {claims.data.map((claim) => (
              <li key={claim.id}>
                <ClaimCard claim={claim} open={open} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function ClaimCard({ claim, open }: { claim: MyXpClaim; open: boolean }) {
  const lang = useLang();
  const t = useT().xpClaims;
  const meta = [
    fill(t.hikeOn, { date: formatDateIn(lang, claim.hike_date) }),
    claim.altitude !== null ? fill(t.altitudeValue, { m: claim.altitude }) : null,
    claim.days !== null ? fill(t.daysValue, { n: claim.days }) : null,
  ].filter(Boolean);
  const asking = claim.status === "info_requested" && !claim.info_added_at;

  return (
    <article className="flex flex-col gap-3 rounded-[16px] border border-border bg-card p-5 shadow-[var(--shadow-card)]">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[13px] font-semibold uppercase tracking-wide text-muted-foreground">
            {t.kinds[claim.kind]}
          </p>
          <h2 className="h3-display mt-0.5 break-words text-foreground">{claimPlace(claim)}</h2>
        </div>
        <span
          className={cn(
            "inline-flex h-7 items-center rounded-full px-3 text-[13px] font-semibold",
            statusTone[claim.status],
          )}
        >
          {t.status[claim.status]}
        </span>
      </div>
      <p className="text-[14px] text-muted-foreground">{meta.join(" · ")}</p>
      {claim.description ? (
        <p className="whitespace-pre-line break-words text-[15px] text-foreground">
          {claim.description}
        </p>
      ) : null}
      {claim.photos.length ? (
        <ul className="grid grid-cols-4 gap-2 sm:grid-cols-6">
          {claim.photos.map((p, i) => (
            <li key={p.path}>
              <StoredClaimPhoto path={p.path} alt={fill(t.photoN, { n: i + 1 })} />
            </li>
          ))}
        </ul>
      ) : null}

      {claim.status === "approved" && claim.xp_awarded ? (
        <p className="text-[17px] font-bold text-success">
          {fill(t.xpAwarded, { xp: claim.xp_awarded })}
        </p>
      ) : null}
      {claim.status === "rejected" && claim.reason_code ? (
        <p className="text-[15px] text-destructive">{t.reasons[claim.reason_code]}</p>
      ) : null}

      {claim.info_request ? (
        <div className="rounded-[12px] bg-secondary/60 px-4 py-3">
          <p className="text-[13px] font-semibold text-muted-foreground">{t.infoAsked}</p>
          <p className="mt-1 whitespace-pre-line break-words text-[15px] text-foreground">
            {claim.info_request}
          </p>
          {claim.info_text ? (
            <>
              <p className="mt-3 text-[13px] font-semibold text-muted-foreground">{t.infoGiven}</p>
              <p className="mt-1 whitespace-pre-line break-words text-[15px] text-foreground">
                {claim.info_text}
              </p>
            </>
          ) : null}
        </div>
      ) : null}
      {asking && open ? <InfoAnswerForm claim={claim} /> : null}

      <p className="text-[13px] text-muted-foreground">
        {fill(t.filedOn, { date: formatDateIn(lang, claim.created_at) })}
      </p>
    </article>
  );
}

function InfoAnswerForm({ claim }: { claim: MyXpClaim }) {
  const t = useT().xpClaims;
  const { user } = useAuth();
  const add = useAddXpClaimInfo();
  const photos = useClaimPhotoPicker(XP_CLAIM_LIMITS.photosMax);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const id = `claim-info-${claim.id}`;

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || busy) return;
    setError(null);
    if (!text.trim() && photos.ready.length === 0) {
      setError(t.errors.invalid_data);
      return;
    }
    setBusy(true);
    try {
      await photos.uploadAndSend(user.id, (list) =>
        add.mutateAsync({ claimId: claim.id, text: text.trim(), photos: list }),
      );
      toast.success(t.infoSent);
    } catch (err) {
      setError(claimErrorText(err, t.errors));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-3">
      <label htmlFor={id} className="text-[15px] font-semibold text-foreground">
        {t.infoAnswer}
      </label>
      <textarea
        id={id}
        rows={3}
        maxLength={XP_CLAIM_LIMITS.textMax}
        value={text}
        onChange={(e) => setText(e.target.value)}
        className={claimTextareaClass}
      />
      <ClaimPhotoField id={`${id}-photos`} picker={photos} />
      {photos.error ? <FormAlert>{claimErrorText(photos.error, t.errors)}</FormAlert> : null}
      {error ? <FormAlert>{error}</FormAlert> : null}
      <SubmitButton
        loading={busy}
        disabled={busy || photos.preparing}
        className="sm:w-auto sm:self-start sm:px-6"
      >
        {t.infoSend}
      </SubmitButton>
    </form>
  );
}

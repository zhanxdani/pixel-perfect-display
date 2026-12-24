import { Link } from "@tanstack/react-router";
import { Hand, MapPin } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { AdminPageHeader, dialogButton, dialogField, Tag } from "@/components/admin/AdminUi";
import { SegmentedTabs } from "@/components/SegmentedTabs";
import { ErrorBlock } from "@/components/LoadingBlock";
import { ListSkeleton } from "@/components/Skeletons";
import { StoredClaimPhoto } from "@/components/xp/claims/ClaimPhotos";
import ru from "@/i18n/ru";
import staffTexts from "@/i18n/staffTexts";
import { useAuth } from "@/lib/auth";
import { useFlag } from "@/lib/siteFlags";
import { isAdminProfile } from "@/lib/staff";
import { cn } from "@/lib/utils";
import type { PhotoExif } from "@/lib/exif";
import {
  claimErrorText,
  claimPlace,
  claimXpBounds,
  fill,
  useClaimCatalog,
  useDecideXpClaim,
  useStaffXpClaims,
  useTakeXpClaim,
  useUndoXpClaim,
  XP_CLAIM_REJECT_REASONS,
  XP_CLAIM_UNDO_MS,
  type StaffQueueStatus,
  type StaffXpClaim,
  type XpClaimDecision,
  type XpClaimRejectReason,
  type XpClaimStatus,
} from "@/lib/xpClaims";

const t = staffTexts.admin.xpClaims;
const regions = ru.xpClaims.regions;
const leagues = ru.xp.leagues;

const TABS: readonly { value: StaffQueueStatus; label: string }[] = [
  { value: "pending", label: t.tabs.pending },
  { value: "approved", label: t.tabs.approved },
  { value: "rejected", label: t.tabs.rejected },
  { value: "all", label: t.tabs.all },
];

const statusTone: Record<XpClaimStatus, "muted" | "warning" | "destructive" | "success"> = {
  pending: "warning",
  info_requested: "muted",
  approved: "success",
  rejected: "destructive",
};

/** «2026-07-15» or «2026-07-15T09:30:00» → «15.07.2026» / «15.07.2026, 09:30». */
function dotDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(iso);
  if (!m) return iso;
  return `${m[3]}.${m[2]}.${m[1]}${m[4] ? `, ${m[4]}:${m[5]}` : ""}`;
}

/** A moment (timestamptz) as Bishkek's «06.12.2026». */
const dayOf = (ts: string) =>
  new Intl.DateTimeFormat("ru-RU", {
    timeZone: "Asia/Bishkek",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(new Date(ts));

const isOpen = (c: StaffXpClaim) => c.status === "pending" || c.status === "info_requested";

/** /admin/xp/claims: the queue of hike claims (docs/xp-claims.md). */
export function XpClaimsAdmin() {
  const [status, setStatus] = useState<StaffQueueStatus>("pending");
  const claims = useStaffXpClaims(status);
  const claimsOn = useFlag("xp_claims");
  const rules = useClaimCatalog().data?.rules ?? [];
  const pct = rules.find((r) => r.code === "claim_adjust_percent")?.amount ?? 50;
  // Decided here: kept on the screen with their new state until the tab changes.
  const [kept, setKept] = useState<Record<string, StaffXpClaim>>({});

  const data = claims.data ?? [];
  const shown = [
    ...data.map((c) => kept[c.id] ?? c),
    ...Object.values(kept).filter((k) => !data.some((c) => c.id === k.id)),
  ];

  return (
    <div>
      <AdminPageHeader title={t.title} />
      <p className="mb-4 max-w-3xl text-[14px] text-muted-foreground">{fill(t.hint, { pct })}</p>
      {!claimsOn ? (
        <p className="mb-4 rounded-[10px] bg-muted px-3 py-2 text-[14px] text-muted-foreground">
          {t.offNote}
        </p>
      ) : null}
      <SegmentedTabs
        value={status}
        onChange={(v) => {
          setStatus(v);
          setKept({});
        }}
        items={TABS}
      />
      {claims.isPending ? (
        <ListSkeleton thumb={false} />
      ) : claims.isError ? (
        <ErrorBlock onRetry={() => void claims.refetch()} />
      ) : shown.length === 0 ? (
        <p className="rounded-[12px] border border-border bg-card p-6 text-[14px] text-muted-foreground">
          {t.empty}
        </p>
      ) : (
        <ul className="flex flex-col gap-4">
          {shown.map((c) => (
            <li key={c.id}>
              <ClaimRow
                claim={c}
                pct={pct}
                onDecided={(next) => setKept((prev) => ({ ...prev, [next.id]: next }))}
                onUndone={(id) =>
                  setKept((prev) =>
                    Object.fromEntries(Object.entries(prev).filter(([k]) => k !== id)),
                  )
                }
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ClaimRow({
  claim: c,
  pct,
  onDecided,
  onUndone,
}: {
  claim: StaffXpClaim;
  pct: number;
  onDecided: (claim: StaffXpClaim) => void;
  onUndone: (id: string) => void;
}) {
  const { user, profile } = useAuth();
  const me = user?.id ?? null;
  const admin = isAdminProfile(profile);
  const take = useTakeXpClaim();
  const own = c.user_id === me;
  const takenByOther = !!c.claimed_by && c.claimed_by !== me;
  const canDecide = isOpen(c) && !own && (!takenByOther || admin);
  // staff_undo_xp_claim: a moderator — their own decision within a day, the admin — any.
  const canUndo =
    !own &&
    (admin ||
      (c.decided_by === me &&
        !!c.decided_at &&
        Date.now() - Date.parse(c.decided_at) < XP_CLAIM_UNDO_MS));
  const place = claimPlace(c);

  const onTake = () =>
    take.mutate(c.id, {
      onError: (e) => toast.error(claimErrorText(e, t.errors)),
    });

  return (
    <article className="rounded-[14px] border border-border bg-card p-4 shadow-[var(--shadow-card)] md:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Tag>{t.kinds[c.kind]}</Tag>
            <Tag tone={statusTone[c.status]}>{t.status[c.status]}</Tag>
            {c.status === "pending" && c.info_added_at ? <Tag>{t.answered}</Tag> : null}
          </div>
          <h2 className="mt-2 break-words text-[18px] font-bold text-foreground">
            {place}
            {c.location_id ? (
              <span className="ml-2 text-[13px] font-medium text-muted-foreground">
                {t.fromCatalog}
              </span>
            ) : null}
          </h2>
          <p className="mt-1 text-[14px] text-muted-foreground">
            {[
              fill(t.hikeDate, { date: dotDate(c.hike_date) }),
              c.region_code
                ? fill(t.region, {
                    region: regions[c.region_code as keyof typeof regions] ?? c.region_code,
                  })
                : null,
              c.altitude !== null
                ? fill(t.altitude, { m: c.altitude })
                : c.location_altitude !== null
                  ? fill(t.altitudeFromPlace, { m: c.location_altitude })
                  : null,
              c.days !== null ? fill(t.days, { n: c.days }) : null,
              fill(t.filed, { date: dayOf(c.created_at) }),
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        <ClaimHolder claim={c} me={me} onTake={onTake} taking={take.isPending} />
      </div>

      <UserLine claim={c} />

      {c.description ? (
        <p className="mt-3 whitespace-pre-line break-words text-[15px] text-foreground">
          {c.description}
        </p>
      ) : null}

      <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {c.photos.map((p, i) => (
          <li key={p.path} className="flex flex-col gap-1">
            <StoredClaimPhoto path={p.path} alt={fill(t.photoN, { n: i + 1 })} link />
            <ExifLines exif={p.exif} />
          </li>
        ))}
      </ul>

      {c.info_request ? (
        <div className="mt-3 rounded-[10px] bg-muted px-3 py-2 text-[14px] text-foreground">
          <p>{fill(t.infoAsked, { text: c.info_request })}</p>
          {c.info_text ? <p className="mt-1">{fill(t.infoAnswer, { text: c.info_text })}</p> : null}
        </div>
      ) : null}

      {c.user_claims.length ? (
        <details className="mt-3 text-[14px]">
          <summary className="cursor-pointer font-semibold text-foreground">
            {t.history} ({c.user_claims.length})
          </summary>
          <ul className="mt-2 flex flex-col gap-1 text-muted-foreground">
            {c.user_claims.map((h) => (
              <li key={h.id} className={cn(h.same_place && "font-semibold text-warning")}>
                {[
                  t.kinds[h.kind],
                  h.place,
                  dotDate(h.hike_date),
                  t.status[h.status],
                  h.xp_awarded ? `${h.xp_awarded} XP` : null,
                  h.reason_code ? t.reasons[h.reason_code] : null,
                  h.same_place ? t.samePlace : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      {canDecide ? (
        <DecisionPanel claim={c} pct={pct} onDecided={onDecided} />
      ) : isOpen(c) ? null : (
        <Decided claim={c} canUndo={canUndo} onUndone={onUndone} />
      )}
    </article>
  );
}

function ClaimHolder({
  claim: c,
  me,
  onTake,
  taking,
}: {
  claim: StaffXpClaim;
  me: string | null;
  onTake: () => void;
  taking: boolean;
}) {
  if (!isOpen(c)) return null;
  if (c.user_id === me) return null;
  if (c.claimed_by === me) {
    return (
      <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-primary">
        <Hand className="h-4 w-4" aria-hidden />
        {t.takenByMe}
      </span>
    );
  }
  if (c.claimed_by) {
    return (
      <span className="text-[13px] font-semibold text-muted-foreground">
        {fill(t.takenBy, { name: c.claimed_by_name ?? "—" })}
      </span>
    );
  }
  return (
    <button
      type="button"
      onClick={onTake}
      disabled={taking}
      className={cn(
        dialogButton,
        "border border-border bg-card text-foreground hover:bg-secondary",
      )}
    >
      <Hand className="h-4 w-4" aria-hidden />
      {t.take}
    </button>
  );
}

function UserLine({ claim: c }: { claim: StaffXpClaim }) {
  const league = leagues[c.league as keyof typeof leagues] ?? c.league;
  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-[10px] bg-secondary/50 px-3 py-2 text-[14px]">
      <span className="text-muted-foreground">{t.user}:</span>
      {c.nick ? (
        <Link
          to="/u/$username"
          params={{ username: c.nick }}
          target="_blank"
          className="font-semibold text-primary hover:underline"
        >
          @{c.nick}
        </Link>
      ) : null}
      {c.user_name ? <span className="text-foreground">{c.user_name}</span> : null}
      <span className="text-muted-foreground">{fill(t.league, { league, xp: c.total })}</span>
      <span className="text-muted-foreground">
        {fill(t.accountAge, { date: dayOf(c.account_created_at) })}
      </span>
      {c.claims_banned_until && new Date(c.claims_banned_until) > new Date() ? (
        <Tag tone="destructive">{fill(t.banned, { date: dayOf(c.claims_banned_until) })}</Tag>
      ) : null}
    </div>
  );
}

function ExifLines({ exif }: { exif: PhotoExif | null }) {
  if (!exif || (!exif.date && exif.lat === undefined && !exif.camera)) {
    return <span className="text-[12px] text-muted-foreground">{t.noExif}</span>;
  }
  return (
    <span className="flex flex-col text-[12px] leading-snug text-muted-foreground">
      {exif.date ? <span>{fill(t.exifDate, { date: dotDate(exif.date) })}</span> : null}
      {exif.lat !== undefined && exif.lng !== undefined ? (
        <span className="inline-flex flex-wrap items-center gap-1">
          <span>{fill(t.exifPlace, { lat: exif.lat, lng: exif.lng })}</span>
          <a
            href={`https://www.openstreetmap.org/?mlat=${exif.lat}&mlon=${exif.lng}#map=13/${exif.lat}/${exif.lng}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-0.5 font-semibold text-primary hover:underline"
          >
            <MapPin className="h-3 w-3" aria-hidden />
            {t.openMap}
          </a>
        </span>
      ) : null}
      {exif.camera ? <span>{fill(t.exifCamera, { camera: exif.camera })}</span> : null}
    </span>
  );
}

function DecisionPanel({
  claim: c,
  pct,
  onDecided,
}: {
  claim: StaffXpClaim;
  pct: number;
  onDecided: (claim: StaffXpClaim) => void;
}) {
  const { user } = useAuth();
  const decide = useDecideXpClaim();
  const bounds = claimXpBounds(c.default_xp, pct);
  // What an approval unlocks besides the XP (docs/xp-claims.md, «Достижения при одобрении»).
  const catalog = useClaimCatalog().data?.achievements ?? [];
  const achievementNames = (c.achievements ?? []).map((code) => {
    const a = catalog.find((x) => x.code === code);
    return a ? `${a.names.ru}${a.bonus ? ` (+${a.bonus} XP)` : ""}` : code;
  });
  const [xp, setXp] = useState(String(c.default_xp));
  const [approveComment, setApproveComment] = useState("");
  const [reason, setReason] = useState<XpClaimRejectReason | "">("");
  const [comment, setComment] = useState("");
  const [question, setQuestion] = useState("");
  const id = `claim-${c.id}`;
  const xpNum = Number(xp);
  const xpValid =
    xp !== "" && Number.isInteger(xpNum) && xpNum >= bounds.min && xpNum <= bounds.max;

  const run = (d: XpClaimDecision) =>
    decide.mutate(d, {
      onSuccess: () => {
        toast.success(t.done[d.decision]);
        if (d.decision === "request_info") return;
        onDecided({
          ...c,
          status: d.decision === "approve" ? "approved" : "rejected",
          xp_awarded: d.decision === "approve" ? (d.xp ?? c.default_xp) : 0,
          reason_code: d.decision === "reject" ? d.reason : null,
          staff_comment: d.comment.trim() || null,
          decided_by: user?.id ?? null,
          decided_by_nick: null,
          decided_at: new Date().toISOString(),
        });
      },
      onError: (e) => toast.error(claimErrorText(e, t.errors)),
    });

  return (
    <div className="mt-4 grid gap-4 border-t border-border pt-4 lg:grid-cols-3">
      <div className="flex flex-col gap-2">
        <label htmlFor={`${id}-xp`} className="text-[14px] font-semibold text-foreground">
          {t.xp}
        </label>
        <input
          id={`${id}-xp`}
          type="number"
          inputMode="numeric"
          min={bounds.min}
          max={bounds.max}
          value={xp}
          onChange={(e) => setXp(e.target.value)}
          aria-invalid={!xpValid}
          className={cn(dialogField, "h-10 py-0 aria-[invalid=true]:border-destructive")}
        />
        <p className="text-[12px] text-muted-foreground">
          {fill(t.xpDefault, { xp: c.default_xp, min: bounds.min, max: bounds.max })}
        </p>
        {achievementNames.length ? (
          <p className="text-[12px] text-muted-foreground">
            {fill(t.achievementsOnApprove, { list: achievementNames.join(", ") })}
          </p>
        ) : null}
        <textarea
          aria-label={t.approveComment}
          placeholder={t.approveComment}
          rows={2}
          maxLength={1000}
          value={approveComment}
          onChange={(e) => setApproveComment(e.target.value)}
          className={dialogField}
        />
        <button
          type="button"
          disabled={!xpValid || decide.isPending}
          onClick={() =>
            run({ claimId: c.id, decision: "approve", xp: xpNum, comment: approveComment })
          }
          className={cn(dialogButton, "bg-success text-white hover:bg-success/90")}
        >
          {t.approve}
        </button>
      </div>

      <div className="flex flex-col gap-2">
        <label htmlFor={`${id}-reason`} className="text-[14px] font-semibold text-foreground">
          {t.reason}
        </label>
        <select
          id={`${id}-reason`}
          value={reason}
          onChange={(e) => setReason(e.target.value as XpClaimRejectReason | "")}
          className={cn(dialogField, "h-10 py-0")}
        >
          <option value="">{t.reasonPick}</option>
          {XP_CLAIM_REJECT_REASONS.map((r) => (
            <option key={r} value={r}>
              {t.reasons[r]}
            </option>
          ))}
        </select>
        <label htmlFor={`${id}-comment`} className="text-[14px] font-semibold text-foreground">
          {t.comment}
        </label>
        <textarea
          id={`${id}-comment`}
          rows={2}
          maxLength={1000}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          aria-describedby={`${id}-comment-hint`}
          className={dialogField}
        />
        <p id={`${id}-comment-hint`} className="text-[12px] text-muted-foreground">
          {t.commentHint}
        </p>
        <button
          type="button"
          disabled={!reason || decide.isPending}
          onClick={() => reason && run({ claimId: c.id, decision: "reject", reason, comment })}
          className={cn(
            dialogButton,
            "bg-destructive text-destructive-foreground hover:bg-destructive/90",
          )}
        >
          {t.reject}
        </button>
      </div>

      {!c.info_requested_at ? (
        <div className="flex flex-col gap-2">
          <label htmlFor={`${id}-question`} className="text-[14px] font-semibold text-foreground">
            {t.question}
          </label>
          <textarea
            id={`${id}-question`}
            rows={3}
            maxLength={1000}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            aria-describedby={`${id}-question-hint`}
            className={dialogField}
          />
          <p id={`${id}-question-hint`} className="text-[12px] text-muted-foreground">
            {t.questionHint}
          </p>
          <button
            type="button"
            disabled={!question.trim() || decide.isPending}
            onClick={() =>
              run({ claimId: c.id, decision: "request_info", question: question.trim() })
            }
            className={cn(
              dialogButton,
              "border border-border bg-card text-foreground hover:bg-secondary",
            )}
          >
            {t.ask}
          </button>
        </div>
      ) : null}
    </div>
  );
}

function Decided({
  claim: c,
  canUndo,
  onUndone,
}: {
  claim: StaffXpClaim;
  canUndo: boolean;
  onUndone: (id: string) => void;
}) {
  return (
    <div className="mt-4 flex flex-col gap-1 border-t border-border pt-3 text-[14px] text-muted-foreground">
      <p>
        {fill(t.decidedBy, {
          name: c.decided_by_nick ? `@${c.decided_by_nick}` : "—",
          date: c.decided_at ? dayOf(c.decided_at) : "—",
        })}
      </p>
      {c.status === "approved" && c.xp_awarded ? (
        <p className="font-semibold text-success">{fill(t.awarded, { xp: c.xp_awarded })}</p>
      ) : null}
      {c.status === "rejected" && c.reason_code ? <p>{t.reasons[c.reason_code]}</p> : null}
      {c.staff_comment ? <p>{fill(t.staffComment, { text: c.staff_comment })}</p> : null}
      {canUndo ? <UndoDecision claim={c} onUndone={onUndone} /> : null}
    </div>
  );
}

/** «Отменить решение»: says what it takes back, then asks once more (docs/xp-claims.md, «Отмена решения»). */
function UndoDecision({
  claim: c,
  onUndone,
}: {
  claim: StaffXpClaim;
  onUndone: (id: string) => void;
}) {
  const undo = useUndoXpClaim();
  const [asking, setAsking] = useState(false);
  const [comment, setComment] = useState("");
  const id = `claim-${c.id}-undo`;

  // mutateAsync: the row may leave the tab before the callbacks of mutate() would run.
  const run = async () => {
    try {
      await undo.mutateAsync({ claimId: c.id, comment });
      toast.success(t.undone);
      onUndone(c.id);
    } catch (e) {
      toast.error(claimErrorText(e, t.errors));
    }
  };

  if (!asking) {
    return (
      <button
        type="button"
        onClick={() => setAsking(true)}
        className={cn(
          dialogButton,
          "mt-2 self-start border border-border bg-card text-foreground hover:bg-secondary",
        )}
      >
        {t.undo}
      </button>
    );
  }
  return (
    <div className="mt-2 flex max-w-xl flex-col gap-2 rounded-[10px] bg-muted p-3">
      <p className="text-foreground">{c.status === "approved" ? t.undoApproved : t.undoRejected}</p>
      <label htmlFor={id} className="font-semibold text-foreground">
        {t.undoComment}
      </label>
      <textarea
        id={id}
        rows={2}
        maxLength={1000}
        value={comment}
        onChange={(e) => setComment(e.target.value)}
        aria-describedby={`${id}-hint`}
        className={dialogField}
      />
      <p id={`${id}-hint`} className="text-[12px]">
        {t.commentHint}
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={undo.isPending}
          onClick={() => void run()}
          className={cn(
            dialogButton,
            "bg-destructive text-destructive-foreground hover:bg-destructive/90",
          )}
        >
          {t.undo}
        </button>
        <button
          type="button"
          disabled={undo.isPending}
          onClick={() => setAsking(false)}
          className={cn(
            dialogButton,
            "border border-border bg-card text-foreground hover:bg-secondary",
          )}
        >
          {t.undoKeep}
        </button>
      </div>
    </div>
  );
}

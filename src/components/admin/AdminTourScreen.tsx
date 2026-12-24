import { Link } from "@tanstack/react-router";
import { TourQualityCheck } from "@/components/tours/TourEditor";
import { qualityOfPublicTour } from "@/lib/tourQuality";
import { WORLD_CATEGORY_SLUG } from "@/lib/world";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  ExternalLink,
  Languages,
  ListChecks,
  Loader2,
  Pencil,
  Trash2,
  X,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { Tag, TourStatusBadge } from "@/components/admin/AdminUi";
import { TopPickButton } from "@/components/admin/TopPickButton";
import { TourDiff } from "@/components/admin/TourDiff";
import {
  DeleteTourDialog,
  HideTourDialog,
  PublishClaimedTourDialog,
  RejectTourDialog,
} from "@/components/admin/TourDialogs";
import { FormAlert } from "@/components/auth/AuthForm";
import { ErrorBlock } from "@/components/LoadingBlock";
import { TourView } from "@/components/tours/TourView";
import { SITE_LANGS, type SiteLang } from "@/i18n";
import ru from "@/i18n/ru";
import staffTexts from "@/i18n/staffTexts";
import {
  adminErrorMessage,
  canShowTour,
  claimedByOther,
  formatDateTime,
  timeAgo,
  useAdminTour,
  useAdminTourIn,
  useCanEditTours,
  useAdminTours,
  useMarkTourReviewed,
  usePublishTour,
  useSetTourHidden,
  useTourReviewClaim,
  type AdminTour,
} from "@/lib/admin";
import { useAuth } from "@/lib/auth";
import { useFlag } from "@/lib/siteFlags";
import { isAdminProfile } from "@/lib/staff";
import { cn } from "@/lib/utils";
import { TourPageSkeleton } from "@/components/Skeletons";
import { editFieldNames, useTourModerationEdits } from "@/lib/tours";

const t = staffTexts.admin.tour;

type Done = keyof typeof t.done;

/**
 * A tour as the site shows it, with moderation details and the actions its
 * status allows. Opened from the moderation queue or from the tours list.
 */
export function AdminTourScreen({ tourId, fromQueue }: { tourId: string; fromQueue: boolean }) {
  const tour = useAdminTour(tourId);
  const { profile, user } = useAuth();
  // Deleting a tour stays with the admin (docs/moderators.md).
  const canDelete = isAdminProfile(profile);
  // Opening a tour from the queue claims it (docs/moderators.md, «Кто проверяет тур»).
  const review = useTourReviewClaim(tourId, fromQueue && tour.data?.status === "pending_review");
  const queue = useAdminTours({ status: "pending_review", page: 1 });
  const publish = usePublishTour();
  const show = useSetTourHidden();
  const reviewed = useMarkTourReviewed();
  const [version, setVersion] = useState<SiteLang>("ru");
  // «Что изменилось» or the whole tour (flag review_diff, docs/flags.md).
  const reviewDiff = useFlag("review_diff");
  const [view, setView] = useState<"diff" | "tour">("diff");
  // The tour as visitors of the English or Kyrgyz site see it (get_tour_page).
  const translated = useAdminTourIn(tour.data?.page.slug, version, version !== "ru");
  // The latest edit by moderation and whether the organizer saw it (docs/moderators.md).
  const edits = useTourModerationEdits(tourId);
  const canEdit = useCanEditTours();
  const [dialog, setDialog] = useState<"reject" | "hide" | "delete" | null>(null);
  // The name of the moderator checking the tour when publishing asks to confirm.
  const [publishClaimed, setPublishClaimed] = useState<string | null>(null);
  const [claiming, setClaiming] = useState(false);
  const [done, setDone] = useState<Done | null>(null);
  const [error, setError] = useState<string | null>(null);

  const back = fromQueue ? (
    <BackLink to="/admin/moderation">{t.backToQueue}</BackLink>
  ) : (
    <BackLink to="/admin/tours">{t.backToTours}</BackLink>
  );

  if (tour.isPending) return <TourPageSkeleton />;
  if (tour.isError) return <ErrorBlock onRetry={() => void tour.refetch()} />;
  if (!tour.data) {
    return (
      <div>
        {back}
        <h1 className="mt-4 text-[24px] font-bold text-foreground">{t.notFound}</h1>
        <p className="mt-2 text-[15px] text-muted-foreground">{t.notFoundText}</p>
      </div>
    );
  }

  const a = tour.data;
  const ref = { id: a.page.id, title: a.page.title };
  // «Следующий» skips tours other moderators are checking.
  const next = queue.data?.rows.find((r) => r.id !== tourId && !claimedByOther(r, user?.id));
  const busy = publish.isPending || show.isPending || reviewed.isPending || claiming;
  const showDiff = reviewDiff && a.edited_after_review && a.status !== "deleted";
  // A published tour changed without moderation: its translation (docs/i18n.md).
  const translationEdited =
    a.edited_after_review && (a.status === "published" || a.status === "hidden");

  const run = (action: "publish" | "show" | "reviewed") => {
    setError(null);
    setDone(null);
    const options = {
      onSuccess: () =>
        setDone(action === "publish" ? "published" : action === "show" ? "shown" : "reviewed"),
      onError: (e: unknown) => setError(adminErrorMessage(e)),
    };
    if (action === "publish") publish.mutate(a.page.id, options);
    else if (action === "reviewed") reviewed.mutate(a.page.id, options);
    else show.mutate({ id: a.page.id, hidden: false }, options);
  };
  // Publishing a tour someone else is checking asks first: the claim is taken
  // (or renewed) right before, so a claim made since the page opened counts.
  const startPublish = async () => {
    setError(null);
    setDone(null);
    setClaiming(true);
    const other = await review.claim().finally(() => setClaiming(false));
    if (other) setPublishClaimed(other);
    else run("publish");
  };
  const openDialog = (d: "reject" | "hide" | "delete") => {
    setError(null);
    setDone(null);
    setDialog(d);
  };

  return (
    <div>
      {back}

      <div className="mt-3 rounded-[12px] border border-border bg-card/95 p-4 shadow-[var(--shadow-card)] backdrop-blur md:sticky md:top-[109px] md:z-30 lg:top-[113px]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <TourStatusBadge status={a.status} />
              {a.edited_after_review ? (
                <Tag tone="warning">{staffTexts.admin.tours.edited}</Tag>
              ) : null}
            </div>
            <h1 className="mt-1.5 text-[18px] font-bold leading-snug text-foreground">
              {a.page.title}
            </h1>
            <p className="mt-0.5 text-[13px] text-muted-foreground">
              {a.page.organizer
                ? t.organizer.replace("{name}", a.page.organizer.display_name)
                : null}
              <Meta tour={a} />
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {a.status === "published" ? (
              <Link
                to="/tours/$slug"
                params={{ slug: a.page.slug }}
                target="_blank"
                className={cn(
                  button,
                  "text-muted-foreground hover:bg-secondary hover:text-foreground",
                )}
              >
                <ExternalLink className="h-4 w-4" />
                {t.openOnSite}
              </Link>
            ) : null}
            {a.status === "deleted" ||
            a.status === "draft" ||
            canEdit.loading ? null : !canEdit.allowed ? (
              // A moderator without the right (docs/moderators.md, «Право править туры»).
              <span className="text-[13px] text-muted-foreground" data-testid="tour-edit-no-right">
                {t.editNoRight}
              </span>
            ) : (
              // Everything but the price (docs/moderators.md, «Правка тура модератором»).
              <Link
                to="/admin/tours/$tourId/edit"
                params={{ tourId: a.page.id }}
                search={fromQueue ? { from: "queue" as const } : {}}
                title={t.editHint}
                className={cn(
                  button,
                  "border border-border bg-card text-foreground hover:bg-secondary",
                )}
              >
                <Pencil className="h-4 w-4" />
                {t.edit}
              </Link>
            )}
            {a.status !== "deleted" ? (
              // «Топ-выбор» (docs/top-picks.md): admins and moderators.
              <TopPickButton
                tourId={a.page.id}
                published={a.status === "published"}
                className={button}
              />
            ) : null}
            {a.status !== "deleted" && canDelete ? (
              <button
                type="button"
                onClick={() => openDialog("delete")}
                disabled={busy}
                aria-label={staffTexts.admin.tours.delete}
                title={staffTexts.admin.tours.delete}
                className={cn(button, "w-10 px-0 text-destructive hover:bg-destructive/5")}
              >
                <Trash2 className="h-4 w-4" />
              </button>
            ) : null}
            {a.status === "pending_review" ? (
              <>
                <button
                  type="button"
                  onClick={() => openDialog("reject")}
                  disabled={busy}
                  className={cn(
                    button,
                    "border border-border bg-card text-destructive hover:bg-destructive/5",
                  )}
                >
                  <X className="h-4 w-4" />
                  {t.reject}
                </button>
                <button
                  type="button"
                  onClick={() => void startPublish()}
                  disabled={busy}
                  className={cn(button, "bg-primary text-primary-foreground hover:bg-primary/90")}
                >
                  {publish.isPending || claiming ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Check className="h-4 w-4" />
                  )}
                  {t.publish}
                </button>
              </>
            ) : null}
            {a.status === "published" ? (
              <button
                type="button"
                onClick={() => openDialog("hide")}
                disabled={busy}
                className={cn(
                  button,
                  "border border-border bg-card text-foreground hover:bg-secondary",
                )}
              >
                <EyeOff className="h-4 w-4" />
                {staffTexts.admin.tours.hide}
              </button>
            ) : null}
            {translationEdited ? (
              <button
                type="button"
                onClick={() => run("reviewed")}
                disabled={busy}
                className={cn(button, "bg-primary text-primary-foreground hover:bg-primary/90")}
              >
                {reviewed.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <ListChecks className="h-4 w-4" />
                )}
                {t.markReviewed}
              </button>
            ) : null}
            {canShowTour(a) ? (
              <button
                type="button"
                onClick={() => run("show")}
                disabled={busy}
                className={cn(
                  button,
                  "border border-border bg-card text-primary hover:bg-secondary",
                )}
              >
                {show.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
                {staffTexts.admin.tours.show}
              </button>
            ) : null}
          </div>
        </div>
      </div>

      <div className="mt-4 flex flex-col gap-2 empty:hidden">
        {done ? (
          <FormAlert tone="success">
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
              {t.done[done]}
              {fromQueue && (done === "published" || done === "rejected") ? (
                next ? (
                  <Link
                    to="/admin/moderation/$tourId"
                    params={{ tourId: next.id }}
                    className="inline-flex min-h-10 items-center gap-1 font-semibold text-primary hover:underline"
                  >
                    {t.next}: {next.title}
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                ) : queue.isFetching ? null : (
                  <span className="text-muted-foreground">{t.queueEmpty}</span>
                )
              ) : null}
            </span>
          </FormAlert>
        ) : null}
        {error ? <FormAlert>{error}</FormAlert> : null}
        {a.status === "pending_review" && review.claimedBy ? (
          <Note tone="warning">{t.claimedNote.replace("{name}", review.claimedBy)}</Note>
        ) : null}
        {a.status === "pending_review" && a.edited_after_review ? (
          <Note tone="warning">{t.editedNote}</Note>
        ) : null}
        {translationEdited ? <Note tone="warning">{t.translationEditedNote}</Note> : null}
        {edits.data?.[0] ? (
          <p className="rounded-[10px] border border-border bg-card px-3 py-2 text-[14px] text-foreground">
            {t.lastEdit
              .replace("{date}", formatDateTime(edits.data[0].created_at))
              .replace("{fields}", editFieldNames(edits.data[0].fields))}{" "}
            <span className="text-muted-foreground">
              {edits.data[0].seen_at ? t.lastEditSeen : t.lastEditUnseen}
            </span>
          </p>
        ) : null}
        {a.admin_hidden_reason ? (
          <Note tone="destructive">
            {(a.status === "hidden" ? t.hiddenNote : t.previouslyHidden).replace(
              "{reason}",
              a.admin_hidden_reason,
            )}
          </Note>
        ) : null}
        {a.status === "rejected" && a.rejection_codes.length ? (
          <Note tone="destructive">
            {t.rejectedCodes.replace(
              "{reasons}",
              a.rejection_codes.map((c) => ru.tourEditor.rejection.reasons[c].title).join("; "),
            )}
          </Note>
        ) : null}
        {a.status === "rejected" && a.rejection_reason ? (
          <Note tone="destructive">{t.rejectedNote.replace("{reason}", a.rejection_reason)}</Note>
        ) : null}
        {!a.organizer_active ? <Note tone="destructive">{t.organizerInactive}</Note> : null}
        {a.status === "deleted" ? <Note tone="destructive">{t.deletedNote}</Note> : null}
      </div>

      {showDiff ? (
        // «Что изменилось» (docs/moderators.md): open first for a tour edited after review.
        <div
          role="tablist"
          aria-label={t.tabDiff}
          className="mt-6 inline-flex rounded-[12px] border border-border bg-card p-1"
        >
          {(["diff", "tour"] as const).map((v) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={view === v}
              onClick={() => setView(v)}
              className={cn(
                "inline-flex h-10 items-center rounded-[8px] px-3 text-[14px] font-medium transition-colors duration-150 lg:h-8",
                view === v
                  ? "bg-secondary font-semibold text-primary"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {v === "diff" ? t.tabDiff : t.tabTour}
            </button>
          ))}
        </div>
      ) : null}

      {showDiff && view === "diff" ? (
        <div className="mt-4">
          <TourDiff tourId={a.page.id} />
        </div>
      ) : (
        <>
          {a.status !== "deleted" ? (
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <div
                role="group"
                aria-label={t.versions}
                className="flex gap-1 rounded-[12px] border border-border bg-card p-1"
              >
                {SITE_LANGS.map((l) => (
                  <button
                    key={l}
                    type="button"
                    aria-pressed={version === l}
                    onClick={() => setVersion(l)}
                    className={cn(
                      "min-h-9 rounded-[10px] px-3 py-1.5 text-[14px] font-semibold leading-tight transition-colors duration-150",
                      version === l
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:bg-secondary hover:text-foreground",
                    )}
                  >
                    {ru.tourEditor.versionNames[l]}
                  </button>
                ))}
              </div>
              {version !== "ru" && translated.data?.i18n ? (
                <span className="inline-flex items-center gap-1.5 text-[14px] text-muted-foreground">
                  <Languages className="h-4 w-4" />
                  {!translated.data.i18n.is_translated
                    ? t.translationNone
                    : translated.data.i18n.translation_source === "auto"
                      ? t.translationAuto
                      : t.translationOrganizer}
                </span>
              ) : null}
            </div>
          ) : null}

          {/* The same hints the organizer saw (src/lib/tourQuality.ts). */}
          <div className="mt-6">
            <TourQualityCheck
              draft={qualityOfPublicTour(a.page)}
              abroad={(a.page.categories ?? []).some((c) => c.slug === WORLD_CATEGORY_SLUG)}
              moderator
            />
          </div>

          <div className="mt-6">
            {version !== "ru" && translated.isPending ? (
              <TourPageSkeleton />
            ) : version !== "ru" && translated.isError ? (
              <ErrorBlock onRetry={() => void translated.refetch()} />
            ) : (
              <TourView
                tour={version === "ru" ? a.page : (translated.data ?? a.page)}
                banner={null}
                aside={
                  a.status === "published" ? undefined : (
                    <div className="rounded-[16px] border border-border bg-card p-6 text-[15px] text-muted-foreground shadow-[var(--shadow-card)]">
                      {t.previewAside}
                    </div>
                  )
                }
              />
            )}
          </div>
        </>
      )}

      <RejectTourDialog
        tour={dialog === "reject" ? ref : null}
        onClose={() => setDialog(null)}
        onDone={() => setDone("rejected")}
      />
      <HideTourDialog
        tour={dialog === "hide" ? ref : null}
        onClose={() => setDialog(null)}
        onDone={() => setDone("hidden")}
      />
      <PublishClaimedTourDialog
        claimedBy={publishClaimed}
        onClose={() => setPublishClaimed(null)}
        onConfirm={() => {
          setPublishClaimed(null);
          run("publish");
        }}
      />
      <DeleteTourDialog
        tour={dialog === "delete" ? ref : null}
        onClose={() => setDialog(null)}
        onDone={() => setDone("deleted")}
      />
    </div>
  );
}

const button =
  "inline-flex h-11 lg:h-10 items-center justify-center gap-2 rounded-[10px] px-4 text-[14px] font-semibold transition-colors duration-150 disabled:opacity-60";

function BackLink({
  to,
  children,
}: {
  to: "/admin/moderation" | "/admin/tours";
  children: ReactNode;
}) {
  return (
    <Link
      to={to}
      className="inline-flex min-h-10 items-center gap-1.5 text-[14px] font-semibold text-muted-foreground hover:text-foreground"
    >
      <ArrowLeft className="h-4 w-4" />
      {children}
    </Link>
  );
}

/** « · Отправлен на модерацию вчера» and similar, by status. */
function Meta({ tour: a }: { tour: AdminTour }) {
  const at =
    a.status === "pending_review" && a.submitted_at
      ? { text: t.submitted, iso: a.submitted_at }
      : a.status === "published" && a.published_at
        ? { text: t.published, iso: a.published_at }
        : { text: t.updated, iso: a.updated_at };
  return (
    <span title={formatDateTime(at.iso)}>
      {a.page.organizer ? " · " : ""}
      {at.text.replace("{date}", timeAgo(at.iso))}
    </span>
  );
}

function Note({ tone, children }: { tone: "warning" | "destructive"; children: ReactNode }) {
  return (
    <p
      className={cn(
        "rounded-[10px] border px-3 py-2 text-[14px]",
        tone === "warning"
          ? "border-warning/30 bg-warning/10 text-foreground"
          : "border-destructive/30 bg-destructive/5 text-destructive",
      )}
    >
      {children}
    </p>
  );
}

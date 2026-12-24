import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  BarChart3,
  CalendarDays,
  Copy,
  Eye,
  EyeOff,
  ImageOff,
  Loader2,
  Map,
  MessageCircle,
  Pencil,
  Percent,
  Plus,
  Send,
  ThumbsUp,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { ErrorBlock } from "@/components/LoadingBlock";
import { StatusBadge } from "@/components/organizer/StatusBadge";
import { TelegramConnectDialog, TelegramNudge } from "@/components/telegram/TelegramConnectDialog";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import ru from "@/i18n/ru";
import staffTexts from "@/i18n/staffTexts";
import { errorCode } from "@/lib/errors";
import {
  formatPrice,
  useMyOrganizer,
  useOrganizerTours,
  useMyWhatsappStats,
  useTourActions,
  type OrganizerTour,
} from "@/lib/organizer";
import { useFeatured } from "@/lib/featured";
import { useFlag } from "@/lib/siteFlags";
import { telegramConnected, useMyTelegramStatus } from "@/lib/telegram";
import {
  tourErrorMessage,
  useDuplicateTour,
  useMyTourModerationEdits,
  useSubmitTour,
} from "@/lib/tours";
import { CardGridSkeleton } from "@/components/Skeletons";
import { OwnerTrash } from "@/components/trash/TrashList";
import { staffHead } from "@/lib/seo";
import { useMyTrash } from "@/lib/trash";

export const Route = createFileRoute("/organizer/_cabinet/tours/")({
  head: staffHead((s) => `${s.organizer.tours.title} — Tourricon`),
  component: ToursPage,
});

const t = staffTexts.organizer.tours;

const createButtonClass =
  "inline-flex h-11 items-center gap-2 rounded-[12px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90";

function ToursPage() {
  const organizer = useMyOrganizer();
  const tours = useOrganizerTours(organizer.data?.id);
  const { setHidden, remove } = useTourActions();
  const submit = useSubmitTour();
  const duplicate = useDuplicateTour();
  // Tours moderation edited since the organizer last looked (docs/moderators.md).
  const edits = useMyTourModerationEdits();
  const edited = new Set((edits.data ?? []).map((e) => e.tour_id));
  const navigate = useNavigate();
  // «Удалённые» (docs/trash.md): 14 days before a deleted tour is wiped out.
  const trash = useMyTrash();
  const deleted = (trash.data ?? []).filter((e) => e.kind === "tour");
  const [toDelete, setToDelete] = useState<OrganizerTour | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  // «На модерацию» without the bot: the Telegram window, which sends the tour once it is connected.
  const telegram = useMyTelegramStatus();
  const [telegramFor, setTelegramFor] = useState<OrganizerTour | null>(null);
  const discountsOn = useFlag("league_discounts");

  const toggle = (tour: OrganizerTour) => {
    setActionError(null);
    setHidden.mutate(
      { id: tour.id, hidden: tour.status === "published" },
      { onError: () => setActionError(t.actionError) },
    );
  };

  const submitTour = (tour: OrganizerTour) =>
    submit.mutate(tour.id, { onError: (e) => setActionError(tourErrorMessage(e)) });
  const sendToReview = (tour: OrganizerTour) => {
    setActionError(null);
    if (telegram.data && !telegramConnected(telegram.data)) setTelegramFor(tour);
    else submitTour(tour);
  };

  // «Копировать» (docs/world-tours.md): the copy is a draft; its form opens.
  const copyTour = (tour: OrganizerTour) => {
    setActionError(null);
    duplicate.mutate(tour.id, {
      onSuccess: (id) => {
        toast.success(t.copied);
        void navigate({ to: "/organizer/tours/$tourId/edit", params: { tourId: id } });
      },
      onError: (e) => setActionError(tourErrorMessage(e)),
    });
  };

  const confirmDelete = () => {
    if (!toDelete) return;
    setActionError(null);
    remove.mutate(toDelete.id, {
      onSuccess: () => setToDelete(null),
      onError: (e) => {
        setToDelete(null);
        // A tour with open requests is not deleted (docs/trash.md).
        setActionError(errorCode(e) === "tour_open_bookings" ? tourErrorMessage(e) : t.actionError);
      },
    });
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="h2-display text-foreground">{t.title}</h1>
        <div className="flex flex-wrap items-center gap-2">
          {/* «Скидки по лигам» (docs/xp.md, «Награды»): the way in on phones too. */}
          {discountsOn ? (
            <Link
              to="/organizer/discounts"
              data-testid="league-discounts-link"
              className="inline-flex h-10 items-center gap-2 rounded-[12px] border border-border bg-card px-4 text-[14px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary"
            >
              <Percent className="h-4 w-4 text-primary" aria-hidden />
              {staffTexts.leagueDiscounts.nav}
            </Link>
          ) : null}
          {tours.data && tours.data.length > 0 ? (
            <Link to="/organizer/tours/new" className={createButtonClass}>
              <Plus className="h-5 w-5" />
              {t.create}
            </Link>
          ) : null}
        </div>
      </div>
      <TelegramNudge returnTo="/organizer/tours" />
      <TelegramConnectDialog
        open={!!telegramFor}
        onOpenChange={(open) => {
          if (!open) setTelegramFor(null);
        }}
        returnTo="/organizer/tours"
        onReady={() => {
          if (telegramFor) submitTour(telegramFor);
        }}
      />

      {actionError ? (
        <p role="alert" className="text-[15px] text-destructive">
          {actionError}
        </p>
      ) : null}

      {tours.isPending ? (
        <CardGridSkeleton count={4} className="lg:grid-cols-2" />
      ) : tours.isError ? (
        <ErrorBlock onRetry={() => void tours.refetch()} />
      ) : tours.data.length === 0 ? (
        <div className="flex flex-col items-start gap-5 rounded-[16px] border border-border bg-card p-8 shadow-[var(--shadow-card)] md:p-10">
          <span className="flex h-12 w-12 items-center justify-center rounded-[12px] bg-secondary text-primary">
            <Map className="h-6 w-6" />
          </span>
          <div>
            <h2 className="h2-display text-foreground">{t.emptyTitle}</h2>
            <p className="mt-2 max-w-md text-[15px] text-muted-foreground">{t.emptyText}</p>
          </div>
          <Link to="/organizer/tours/new" className={createButtonClass}>
            <Plus className="h-5 w-5" />
            {t.create}
          </Link>
        </div>
      ) : (
        <ul className="grid gap-5 lg:grid-cols-2">
          {tours.data.map((tour) => (
            <li key={tour.id}>
              <TourCard
                tour={tour}
                busy={
                  (setHidden.isPending && setHidden.variables?.id === tour.id) ||
                  (remove.isPending && remove.variables === tour.id) ||
                  (submit.isPending && submit.variables === tour.id) ||
                  (duplicate.isPending && duplicate.variables === tour.id)
                }
                copying={duplicate.isPending && duplicate.variables === tour.id}
                edited={edited.has(tour.id)}
                onCopy={() => copyTour(tour)}
                onToggle={() => toggle(tour)}
                onSubmit={() => sendToReview(tour)}
                onDelete={() => setToDelete(tour)}
              />
            </li>
          ))}
        </ul>
      )}

      <OwnerTrash entries={deleted} hint={staffTexts.trash.ownerToursHint} />

      <AlertDialog
        open={!!toDelete}
        onOpenChange={(open) => !open && !remove.isPending && setToDelete(null)}
      >
        <AlertDialogContent className="max-w-[440px] rounded-[16px]">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-[20px]">{t.deleteTitle}</AlertDialogTitle>
            <AlertDialogDescription className="text-[15px]">
              {t.deleteText.replace("{title}", toDelete?.title ?? "")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2 sm:gap-2">
            <AlertDialogCancel
              disabled={remove.isPending}
              className="h-11 rounded-[12px] px-5 text-[15px] font-semibold"
            >
              {t.cancel}
            </AlertDialogCancel>
            <button
              type="button"
              onClick={confirmDelete}
              disabled={remove.isPending}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-[12px] bg-destructive px-5 text-[15px] font-semibold text-destructive-foreground transition-colors duration-150 hover:bg-destructive/90 disabled:opacity-60"
            >
              {remove.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {t.deleteConfirm}
            </button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

const actionClass =
  "inline-flex h-10 items-center gap-1.5 rounded-[10px] px-3 text-[14px] font-semibold transition-colors duration-150 disabled:opacity-50";

function TourCard({
  tour,
  busy,
  copying,
  edited,
  onCopy,
  onToggle,
  onSubmit,
  onDelete,
}: {
  tour: OrganizerTour;
  busy: boolean;
  copying: boolean;
  /** Moderation edited the tour and the organizer has not seen it yet. */
  edited: boolean;
  onCopy: () => void;
  onToggle: () => void;
  onSubmit: () => void;
  onDelete: () => void;
}) {
  // A hidden tour can be shown again only if moderation already approved it,
  // it has not been edited since and it was not hidden by an admin.
  const canShow =
    tour.status === "hidden" &&
    !!tour.published_at &&
    !tour.edited_after_review &&
    !tour.admin_hidden_reason;
  const canToggle = tour.status === "published" || canShow;
  const likes = useFeatured().likes.get(tour.id) ?? 0;
  const whatsapp = useMyWhatsappStats().data?.get(tour.id);
  // «Статистика» (docs/funnel.md, «Аналитика тура для организатора»): a tour published at least once.
  const analytics = useFlag("organizer_analytics");
  const hasStats = analytics && (tour.status === "published" || !!tour.published_at);

  return (
    <article className="flex h-full flex-col overflow-hidden rounded-[16px] border border-border bg-card shadow-[var(--shadow-card)]">
      <div className="relative aspect-[16/10] bg-muted">
        {tour.cover_url ? (
          <img src={tour.cover_url} alt="" loading="lazy" className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-muted-foreground">
            <ImageOff className="h-6 w-6" />
            <span className="text-[13px]">{t.noPhoto}</span>
          </div>
        )}
        <div className="absolute left-3 top-3">
          {/* Tinted badges need a solid backing to stay readable over a photo. */}
          <span className="inline-flex rounded-full bg-card shadow-sm">
            <StatusBadge status={tour.status} />
          </span>
        </div>
      </div>

      <div className="flex flex-1 flex-col gap-2 p-5">
        <h2 className="line-clamp-2 text-[17px] font-bold leading-snug text-foreground">
          {tour.title}
        </h2>
        <p className="text-[16px] font-semibold text-foreground">
          {formatPrice(tour.price_kgs)} {t.perPerson}
        </p>
        {likes > 0 ? (
          // 👍 of travellers (docs/top-picks.md, «👍 и Популярное»).
          <p className="inline-flex items-center gap-1.5 text-[14px] text-muted-foreground">
            <ThumbsUp className="h-4 w-4" aria-hidden />
            {ru.likes.count.replace("{n}", String(likes))}
          </p>
        ) : null}
        {whatsapp ? (
          // «Написать в WhatsApp» presses (docs/whatsapp-button.md).
          <p
            className="inline-flex items-center gap-1.5 text-[14px] text-muted-foreground"
            data-testid="tour-whatsapp-clicks"
          >
            <MessageCircle className="h-4 w-4" aria-hidden />
            {t.whatsappClicks
              .replace("{n}", String(whatsapp.last_30))
              .replace("{total}", String(whatsapp.total))}
          </p>
        ) : null}
        {tour.status === "rejected" && tour.rejection_codes.length ? (
          // The reasons a moderator ticked (docs/moderators.md, «Причины отказа»); hints are in the form.
          <Link
            to="/organizer/tours/$tourId/edit"
            params={{ tourId: tour.id }}
            data-testid="tour-rejection-codes"
            className="rounded-[10px] bg-destructive/5 px-3 py-2 text-[14px] text-destructive hover:underline"
          >
            {t.rejectionReasons.replace(
              "{reasons}",
              tour.rejection_codes.map((c) => ru.tourEditor.rejection.reasons[c].title).join("; "),
            )}{" "}
            · <span className="font-semibold">{t.rejectionFix}</span>
          </Link>
        ) : null}
        {tour.status === "rejected" && tour.rejection_reason ? (
          <p className="rounded-[10px] bg-destructive/5 px-3 py-2 text-[14px] text-destructive">
            {t.rejectionReason.replace("{reason}", tour.rejection_reason)}
          </p>
        ) : null}
        {tour.status === "hidden" && tour.admin_hidden_reason ? (
          <p className="rounded-[10px] bg-destructive/5 px-3 py-2 text-[14px] text-destructive">
            {t.hiddenByAdmin.replace("{reason}", tour.admin_hidden_reason)}
          </p>
        ) : null}
        {edited ? (
          <Link
            to="/organizer/tours/$tourId/edit"
            params={{ tourId: tour.id }}
            className="rounded-[10px] bg-primary/5 px-3 py-2 text-[14px] font-medium text-primary hover:underline"
          >
            {t.moderatorEdited}
          </Link>
        ) : null}

        <div className="mt-auto flex flex-wrap gap-1 border-t border-border pt-3">
          <Link
            to="/organizer/tours/$tourId/edit"
            params={{ tourId: tour.id }}
            className={`${actionClass} text-primary hover:bg-secondary`}
          >
            <Pencil className="h-4 w-4" />
            {t.edit}
          </Link>
          {tour.format === "group" ? (
            // Departures and seats (docs/departures.md).
            <Link
              to="/organizer/tours/$tourId/departures"
              params={{ tourId: tour.id }}
              className={`${actionClass} text-foreground hover:bg-secondary`}
              data-testid="tour-departures"
            >
              <CalendarDays className="h-4 w-4" />
              {t.departures}
            </Link>
          ) : null}
          {hasStats ? (
            <Link
              to="/organizer/tours/$tourId/stats"
              params={{ tourId: tour.id }}
              className={`${actionClass} text-foreground hover:bg-secondary`}
              data-testid="tour-stats-link"
            >
              <BarChart3 className="h-4 w-4" />
              {t.stats}
            </Link>
          ) : null}
          {tour.status === "draft" || tour.status === "rejected" ? (
            <button
              type="button"
              onClick={onSubmit}
              disabled={busy}
              className={`${actionClass} text-foreground hover:bg-secondary`}
            >
              <Send className="h-4 w-4" />
              {t.submit}
            </button>
          ) : null}
          {canToggle ? (
            <button
              type="button"
              onClick={onToggle}
              disabled={busy}
              className={`${actionClass} text-foreground hover:bg-secondary`}
            >
              {tour.status === "published" ? (
                <EyeOff className="h-4 w-4" />
              ) : (
                <Eye className="h-4 w-4" />
              )}
              {tour.status === "published" ? t.hide : t.show}
            </button>
          ) : null}
          <button
            type="button"
            onClick={onCopy}
            disabled={busy}
            title={t.copyHint}
            className={`${actionClass} text-foreground hover:bg-secondary`}
          >
            {copying ? <Loader2 className="h-4 w-4 animate-spin" /> : <Copy className="h-4 w-4" />}
            {t.copy}
          </button>
          <button
            type="button"
            onClick={onDelete}
            disabled={busy}
            aria-label={t.delete}
            title={t.delete}
            className="ml-auto inline-flex h-10 w-10 items-center justify-center rounded-[10px] text-destructive transition-colors duration-150 hover:bg-destructive/5 disabled:opacity-50"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>
    </article>
  );
}

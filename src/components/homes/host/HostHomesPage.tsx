import { Link } from "@tanstack/react-router";
import {
  CalendarDays,
  Eye,
  EyeOff,
  ImageOff,
  Inbox,
  Loader2,
  Pencil,
  Plus,
  Send,
  Tent,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { HostHomesGate } from "@/components/homes/host/HostHomesGate";
import { panelClass, primaryButtonClass } from "@/components/homes/host/styles";
import { CardGridSkeleton } from "@/components/Skeletons";
import { ErrorBlock } from "@/components/LoadingBlock";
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
import {
  homeErrorMessage,
  homeShownStatus,
  upToGuestsRu,
  useHomeActions,
  useHostHomes,
  type HomeShownStatus,
  type HostApplicationState,
  type HostHomeCard,
} from "@/lib/homes";
import { formatPrice } from "@/lib/organizer";
import { telegramConnected, useMyTelegramStatus } from "@/lib/telegram";
import { cn } from "@/lib/utils";

const t = ru.hostHomes.list;

/**
 * /organizer/homes — «Дома кочевника» (docs/nomad-homes.md, «Кабинет
 * хозяина»): the host's homes with their state and actions. Before the
 * application is approved — the way to it.
 */
export function HostHomesPage() {
  return (
    <HostHomesGate>
      {(state) => (state.is_host ? <Homes /> : <NotHost state={state} />)}
    </HostHomesGate>
  );
}

function NotHost({ state }: { state: HostApplicationState }) {
  const app = state.application;
  return (
    <div className="flex flex-col gap-6">
      <h1 className="h2-display text-foreground">{t.title}</h1>
      <div
        data-testid="homes-not-host"
        className="flex flex-col items-start gap-5 rounded-[20px] border border-primary/20 bg-secondary p-8 md:p-10"
      >
        <span className="flex h-14 w-14 items-center justify-center rounded-[16px] bg-primary text-primary-foreground">
          <Tent className="h-7 w-7" aria-hidden />
        </span>
        <div>
          <h2 className="h2-display text-foreground">{t.notHostTitle}</h2>
          <p className="mt-2 max-w-xl text-[16px] text-muted-foreground">{t.notHostText}</p>
          {app?.status === "new" ? (
            <p className="mt-3 text-[15px] font-semibold text-foreground">{t.applicationPending}</p>
          ) : app?.status === "rejected" ? (
            <p className="mt-3 text-[15px] text-destructive">
              {t.applicationRejected.replace("{reason}", app.reject_reason ?? "—")}
            </p>
          ) : null}
        </div>
        <Link to="/organizer/homes/apply" className={primaryButtonClass}>
          {app?.status === "new" ? t.applicationOpen : t.apply}
        </Link>
      </div>
    </div>
  );
}

function Homes() {
  const homes = useHostHomes(true);
  const { submit, setActive, remove } = useHomeActions();
  const telegram = useMyTelegramStatus();
  const [telegramFor, setTelegramFor] = useState<HostHomeCard | null>(null);
  const [toDelete, setToDelete] = useState<HostHomeCard | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const sendToReview = (home: HostHomeCard) => {
    setActionError(null);
    submit.mutate(home.id, {
      onSuccess: () => toast.success(t.submitted),
      onError: (e) => setActionError(homeErrorMessage(e)),
    });
  };
  const onSubmit = (home: HostHomeCard) => {
    // Requests come to Telegram: without it the window asks first, then sends.
    if (telegram.data && !telegramConnected(telegram.data)) setTelegramFor(home);
    else sendToReview(home);
  };
  const onToggle = (home: HostHomeCard) => {
    setActionError(null);
    setActive.mutate(
      { id: home.id, active: !home.is_active },
      {
        onSuccess: () => toast.success(home.is_active ? t.hidden : t.shown),
        onError: (e) => setActionError(homeErrorMessage(e)),
      },
    );
  };
  const confirmDelete = () => {
    if (!toDelete) return;
    setActionError(null);
    remove.mutate(toDelete.id, {
      onSuccess: () => {
        setToDelete(null);
        toast.success(t.deleted);
      },
      onError: (e) => {
        setToDelete(null);
        setActionError(homeErrorMessage(e));
      },
    });
  };
  const busyId =
    (submit.isPending && submit.variables) ||
    (setActive.isPending && setActive.variables?.id) ||
    (remove.isPending && remove.variables) ||
    null;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="h2-display text-foreground">{t.title}</h1>
        {homes.data && homes.data.length > 0 ? (
          <Link to="/organizer/homes/new" className={primaryButtonClass}>
            <Plus className="h-5 w-5" aria-hidden />
            {t.add}
          </Link>
        ) : null}
      </div>
      <TelegramNudge returnTo="/organizer/homes" />
      <TelegramConnectDialog
        open={!!telegramFor}
        onOpenChange={(open) => {
          if (!open) setTelegramFor(null);
        }}
        reason={t.telegramReason}
        returnTo="/organizer/homes"
        onReady={() => {
          if (telegramFor) sendToReview(telegramFor);
        }}
      />

      {actionError ? (
        <p role="alert" className="text-[15px] text-destructive">
          {actionError}
        </p>
      ) : null}

      {homes.isPending ? (
        <CardGridSkeleton count={2} className="lg:grid-cols-2" />
      ) : homes.isError ? (
        <ErrorBlock onRetry={() => void homes.refetch()} />
      ) : homes.data.length === 0 ? (
        <div className={cn(panelClass, "flex flex-col items-start gap-5")}>
          <span className="flex h-12 w-12 items-center justify-center rounded-[12px] bg-secondary text-primary">
            <Tent className="h-6 w-6" aria-hidden />
          </span>
          <div>
            <h2 className="h2-display text-foreground">{t.emptyTitle}</h2>
            <p className="mt-2 max-w-md text-[15px] text-muted-foreground">{t.emptyText}</p>
          </div>
          <Link to="/organizer/homes/new" className={primaryButtonClass}>
            <Plus className="h-5 w-5" aria-hidden />
            {t.add}
          </Link>
        </div>
      ) : (
        <ul className="grid gap-5 lg:grid-cols-2" data-testid="host-homes">
          {homes.data.map((home) => (
            <li key={home.id}>
              <HomeCard
                home={home}
                busy={busyId === home.id}
                onSubmit={() => onSubmit(home)}
                onToggle={() => onToggle(home)}
                onDelete={() => setToDelete(home)}
              />
            </li>
          ))}
        </ul>
      )}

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

const statusTone: Record<HomeShownStatus, string> = {
  published: "bg-success/15 text-success",
  hidden: "bg-muted text-muted-foreground",
  pending: "bg-warning/15 text-foreground",
  draft: "bg-secondary text-primary",
  rejected: "bg-destructive/10 text-destructive",
};

const actionClass =
  "inline-flex h-10 items-center gap-1.5 rounded-[10px] px-3 text-[14px] font-semibold transition-colors duration-150 disabled:opacity-50";

function HomeCard({
  home,
  busy,
  onSubmit,
  onToggle,
  onDelete,
}: {
  home: HostHomeCard;
  busy: boolean;
  onSubmit: () => void;
  onToggle: () => void;
  onDelete: () => void;
}) {
  const status = homeShownStatus(home);
  return (
    <article
      data-testid="host-home"
      className="flex h-full flex-col overflow-hidden rounded-[16px] border border-border bg-card shadow-[var(--shadow-card)]"
    >
      <div className="relative aspect-[16/10] bg-muted">
        {home.photo ? (
          <img src={home.photo} alt="" loading="lazy" className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-muted-foreground">
            <ImageOff className="h-6 w-6" aria-hidden />
            <span className="text-[13px]">{t.noPhoto}</span>
          </div>
        )}
        <div className="absolute left-3 top-3 flex flex-wrap gap-1.5">
          <span className="inline-flex rounded-full bg-card shadow-sm">
            <span
              data-testid="host-home-status"
              className={cn("rounded-full px-2.5 py-1 text-[12px] font-bold", statusTone[status])}
            >
              {t.status[status]}
            </span>
          </span>
          {home.edited_after_review && home.status === "published" ? (
            <span className="rounded-full bg-card px-2.5 py-1 text-[12px] font-bold text-foreground shadow-sm">
              {t.editedPending}
            </span>
          ) : null}
        </div>
      </div>

      <div className="flex flex-1 flex-col gap-2 p-5">
        <p className="text-[13px] font-semibold uppercase tracking-wide text-muted-foreground">
          {ru.homes.kinds[home.kind]}
          {home.region ? ` · ${home.region}` : ""}
        </p>
        <h2 className="line-clamp-2 text-[17px] font-bold leading-snug text-foreground">
          {home.title}
        </h2>
        <p className="text-[16px] font-semibold text-foreground">
          {t.perNight.replace("{price}", formatPrice(home.price_night))}
          <span className="font-normal text-muted-foreground">
            {" "}
            · {upToGuestsRu(home.max_guests)}
          </span>
        </p>
        {home.requests_new > 0 ? (
          <Link
            to="/organizer/bookings"
            search={{ tab: "homes" }}
            className="inline-flex items-center gap-1.5 self-start rounded-full bg-destructive px-3 py-1 text-[13px] font-bold text-destructive-foreground"
          >
            <Inbox className="h-3.5 w-3.5" aria-hidden />
            {t.newRequests.replace("{count}", String(home.requests_new))}
          </Link>
        ) : null}
        {home.reject_reason && (home.status === "rejected" || home.status === "draft") ? (
          <p className="rounded-[10px] bg-destructive/5 px-3 py-2 text-[14px] text-destructive">
            {t.rejectReason.replace("{reason}", home.reject_reason)}
          </p>
        ) : null}

        <div className="mt-auto flex flex-wrap gap-1 border-t border-border pt-3">
          <Link
            to="/organizer/homes/$homeId/edit"
            params={{ homeId: home.id }}
            className={`${actionClass} text-primary hover:bg-secondary`}
          >
            <Pencil className="h-4 w-4" aria-hidden />
            {t.edit}
          </Link>
          <Link
            to="/organizer/homes/$homeId/calendar"
            params={{ homeId: home.id }}
            className={`${actionClass} text-foreground hover:bg-secondary`}
          >
            <CalendarDays className="h-4 w-4" aria-hidden />
            {t.calendar}
          </Link>
          {home.status === "draft" || home.status === "rejected" ? (
            <button
              type="button"
              onClick={onSubmit}
              disabled={busy}
              className={`${actionClass} text-foreground hover:bg-secondary`}
            >
              <Send className="h-4 w-4" aria-hidden />
              {t.submit}
            </button>
          ) : null}
          {home.status === "published" ? (
            <button
              type="button"
              onClick={onToggle}
              disabled={busy}
              className={`${actionClass} text-foreground hover:bg-secondary`}
            >
              {home.is_active ? (
                <EyeOff className="h-4 w-4" aria-hidden />
              ) : (
                <Eye className="h-4 w-4" aria-hidden />
              )}
              {home.is_active ? t.hide : t.show}
            </button>
          ) : null}
          <button
            type="button"
            onClick={onDelete}
            disabled={busy || home.has_requests}
            aria-label={t.delete}
            title={home.has_requests ? t.hasRequests : t.delete}
            className="ml-auto inline-flex h-10 w-10 items-center justify-center rounded-[10px] text-destructive transition-colors duration-150 hover:bg-destructive/5 disabled:opacity-40"
          >
            <Trash2 className="h-4 w-4" aria-hidden />
          </button>
        </div>
      </div>
    </article>
  );
}

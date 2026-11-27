import { Link, useRouterState } from "@tanstack/react-router";
import {
  Check,
  Flag,
  MessageCircle,
  MoreHorizontal,
  ShieldBan,
  UserMinus,
  UserPlus,
  X,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { accountPath } from "@/components/account/paths";
import { FormAlert } from "@/components/auth/AuthForm";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { routeTo, useLang, useT } from "@/i18n";
import { useAuth } from "@/lib/auth";
import {
  socialErrorMessage,
  useFriendAction,
  useReportProfile,
  type FriendAction,
  type TravellerProfile,
} from "@/lib/social";
import { cn } from "@/lib/utils";

export const primaryBtn =
  "inline-flex h-11 items-center justify-center gap-2 rounded-[12px] bg-primary px-4 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90 disabled:opacity-60";
export const secondaryBtn =
  "inline-flex h-11 items-center justify-center gap-2 rounded-[12px] border border-border bg-card px-4 text-[15px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary disabled:opacity-60";
export const smallBtn =
  "inline-flex h-9 items-center justify-center gap-1.5 rounded-[10px] px-3 text-[14px] font-semibold transition-colors duration-150 disabled:opacity-60";

/**
 * What a visitor can do with a person (docs/social.md): «Добавить в друзья»,
 * «Заявка отправлена», «Принять заявку», «В друзьях» (remove, block), and
 * «Пожаловаться». The invite link (?add=1) asks first, never sends by itself.
 */
export function ProfileActions({
  profile: p,
  askAdd,
}: {
  profile: TravellerProfile;
  askAdd: boolean;
}) {
  const lang = useLang();
  const dict = useT();
  const t = dict.social.profile;
  const { user, profile: me } = useAuth();
  const href = useRouterState({ select: (s) => s.location.href });
  const action = useFriendAction();
  const [confirm, setConfirm] = useState<"add" | "remove" | "block" | null>(() =>
    askAdd &&
    ((p.relation === "none" && p.can_add) ||
      p.relation === "request_received" ||
      p.relation === "anon")
      ? "add"
      : null,
  );
  const [reportOpen, setReportOpen] = useState(false);
  const name = p.user.first_name || p.user.name || `@${p.user.username}`;

  if (p.self) return null;

  const run = (a: FriendAction, done?: string) =>
    action.mutate(a, {
      onSuccess: (r) => {
        if (a.kind === "send" && r?.status === "accepted") {
          toast.success(t.acceptedToast.replace("{name}", name));
        } else if (done) toast.success(done);
      },
      onError: (e) => toast.error(socialErrorMessage(e, lang)),
    });

  let main: React.ReactNode = null;
  if (!user || p.relation === "anon") {
    main = (
      <button type="button" className={primaryBtn} onClick={() => setConfirm("add")}>
        <UserPlus className="h-4 w-4" />
        {t.addFriend}
      </button>
    );
  } else if (p.relation === "friend") {
    main = (
      <>
        {p.user.username ? (
          <Link
            to={accountPath(lang, "messages")}
            search={{ with: p.user.username }}
            className={primaryBtn}
            data-testid="profile-write"
          >
            <MessageCircle className="h-4 w-4" />
            {dict.social.messages.write}
          </Link>
        ) : null}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className={secondaryBtn} data-testid="profile-friend-menu">
              <Check className="h-4 w-4 text-success" />
              {t.inFriends}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="rounded-[12px]">
            <DropdownMenuItem onSelect={() => setConfirm("remove")}>
              <UserMinus className="h-4 w-4" />
              {t.removeFriend}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setConfirm("block")}>
              <ShieldBan className="h-4 w-4" />
              {t.block}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </>
    );
  } else if (p.relation === "request_sent") {
    main = (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" className={secondaryBtn}>
            {t.requestSent}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="rounded-[12px]">
          <DropdownMenuItem onSelect={() => run({ kind: "cancel", id: p.user.id })}>
            <X className="h-4 w-4" />
            {t.cancelRequest}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    );
  } else if (p.relation === "request_received") {
    main = (
      <button
        type="button"
        className={primaryBtn}
        disabled={action.isPending}
        onClick={() =>
          run({ kind: "accept", id: p.user.id }, t.acceptedToast.replace("{name}", name))
        }
      >
        <Check className="h-4 w-4" />
        {t.acceptRequest}
      </button>
    );
  } else if (p.can_add) {
    main = (
      <button
        type="button"
        className={primaryBtn}
        disabled={action.isPending}
        data-testid="profile-add-friend"
        onClick={() => run({ kind: "send", id: p.user.id }, t.requestSentToast)}
      >
        <UserPlus className="h-4 w-4" />
        {t.addFriend}
      </button>
    );
  }

  const confirmAdd = () => {
    setConfirm(null);
    if (p.relation === "request_received") {
      run({ kind: "accept", id: p.user.id }, t.acceptedToast.replace("{name}", name));
    } else {
      run({ kind: "send", id: p.user.id }, t.requestSentToast);
    }
  };

  return (
    <div className="flex items-center gap-2">
      {main}
      {user && p.relation !== "anon" ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" aria-label={t.more} className={cn(secondaryBtn, "w-11 px-0")}>
              <MoreHorizontal className="h-5 w-5" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="rounded-[12px]">
            <DropdownMenuItem onSelect={() => setReportOpen(true)}>
              <Flag className="h-4 w-4" />
              {t.report}
            </DropdownMenuItem>
            {p.relation !== "friend" ? (
              <DropdownMenuItem onSelect={() => setConfirm("block")}>
                <ShieldBan className="h-4 w-4" />
                {t.block}
              </DropdownMenuItem>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}

      {/* The invite link and the guest's «Добавить в друзья»: ask first. */}
      <Dialog open={confirm === "add"} onOpenChange={(o) => !o && setConfirm(null)}>
        <DialogContent className="max-w-[420px] rounded-[16px]">
          <DialogHeader>
            <DialogTitle className="text-[20px] leading-snug">
              {user ? t.addConfirm.title.replace("{name}", name) : t.signInToAdd}
            </DialogTitle>
            <DialogDescription className="text-[15px]">{t.addConfirm.text}</DialogDescription>
          </DialogHeader>
          {!user ? (
            <Link
              to={routeTo(lang, "/login")}
              search={{ redirect: href }}
              className={cn(primaryBtn, "mt-2 w-full")}
            >
              {t.signIn}
            </Link>
          ) : !me?.username ? (
            <div className="mt-2 flex flex-col gap-3">
              <FormAlert>{dict.social.friends.usernameNeeded}</FormAlert>
              <Link
                to={accountPath(lang, "complete")}
                search={{ next: href }}
                className={cn(primaryBtn, "w-full")}
              >
                {t.pickUsername.button}
              </Link>
            </div>
          ) : p.relation === "friend" || p.relation === "request_sent" ? (
            <button
              type="button"
              className={cn(secondaryBtn, "mt-2 w-full")}
              onClick={() => setConfirm(null)}
            >
              {p.relation === "friend" ? t.inFriends : t.requestSent}
            </button>
          ) : (
            <div className="mt-2 flex flex-col gap-3 sm:flex-row-reverse">
              <button
                type="button"
                className={cn(primaryBtn, "flex-1")}
                onClick={confirmAdd}
                data-testid="profile-add-confirm"
              >
                {p.relation === "request_received" ? t.acceptRequest : t.addConfirm.send}
              </button>
              <button
                type="button"
                className={cn(secondaryBtn, "flex-1")}
                onClick={() => setConfirm(null)}
              >
                {t.addConfirm.cancel}
              </button>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={confirm === "remove" || confirm === "block"}
        onOpenChange={(o) => !o && setConfirm(null)}
      >
        <AlertDialogContent className="max-w-[420px] rounded-[16px]">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {(confirm === "block" ? t.blockConfirm.title : t.removeConfirm.title).replace(
                "{name}",
                name,
              )}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirm === "block" ? t.blockConfirm.text : t.removeConfirm.text}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.cancel}</AlertDialogCancel>
            <AlertDialogAction
              data-testid="profile-confirm-action"
              onClick={() =>
                confirm === "block"
                  ? run({ kind: "block", id: p.user.id }, t.blockedToast)
                  : run({ kind: "remove", id: p.user.id }, t.removedToast)
              }
            >
              {confirm === "block" ? t.blockConfirm.confirm : t.removeConfirm.confirm}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {reportOpen && p.user.username ? (
        <ReportDialog username={p.user.username} onClose={() => setReportOpen(false)} />
      ) : null}
    </div>
  );
}

// The gravest first (docs/chat-safety.md); nothing is chosen until the person picks.
const REASONS = ["fraud", "drugs", "harassment", "spam", "fake", "offensive", "other"] as const;

function ReportDialog({ username, onClose }: { username: string; onClose: () => void }) {
  const lang = useLang();
  const t = useT().social.profile;
  const report = useReportProfile();
  const [reason, setReason] = useState<(typeof REASONS)[number] | null>(null);
  const [comment, setComment] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-[440px] rounded-[16px]">
        <DialogHeader>
          <DialogTitle className="text-[20px]">{t.reportTitle}</DialogTitle>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!reason) return;
            setError(null);
            report.mutate(
              { username, reason, comment: comment.trim() || null },
              {
                onSuccess: () => {
                  toast.success(t.reportSent);
                  onClose();
                },
                onError: (err) => setError(socialErrorMessage(err, lang)),
              },
            );
          }}
        >
          {error ? <FormAlert>{error}</FormAlert> : null}
          <div role="radiogroup" className="flex flex-col gap-2">
            {REASONS.map((r) => (
              <label
                key={r}
                className="flex min-h-10 items-center gap-3 text-[15px] text-foreground"
              >
                <input
                  type="radio"
                  name="reason"
                  value={r}
                  checked={reason === r}
                  onChange={() => setReason(r)}
                  className="h-4 w-4 accent-[var(--primary)]"
                />
                {t.reportReasons[r]}
              </label>
            ))}
          </div>
          <label className="flex flex-col gap-1.5 text-[15px] font-semibold text-foreground">
            {t.reportComment}
            <textarea
              rows={3}
              maxLength={1000}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              className="w-full resize-y rounded-[12px] border border-input bg-card px-4 py-3 text-[16px] font-normal text-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20"
            />
          </label>
          <button type="submit" className={primaryBtn} disabled={!reason || report.isPending}>
            {t.reportSend}
          </button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

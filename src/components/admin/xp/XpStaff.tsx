import { Link } from "@tanstack/react-router";
import { Ban, Loader2, Minus, Plus, Undo2 } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { dialogButton, dialogField, Tag } from "@/components/admin/AdminUi";
import { FormAlert } from "@/components/auth/AuthForm";
import { ErrorBlock } from "@/components/LoadingBlock";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { LeagueBadge } from "@/components/xp/LeagueBadge";
import ru from "@/i18n/ru";
import { formatDate, formatDateTime } from "@/lib/admin";
import { cn } from "@/lib/utils";
import {
  bannedNow,
  canReverse,
  personLabel,
  signed,
  whoLabel,
  sourceLabel,
  useStaffXpUser,
  useXpAdjust,
  useXpRestrict,
  useXpReverse,
  XP_REASONS,
  xpErrorMessage,
  type StaffXpUser,
  type XpLedgerRow,
  type XpReason,
} from "@/lib/xpAdmin";

/*
 * Experience for the staff (docs/xp.md, «Персонал»): the «Опыт» block of the
 * user card and of the ledger filtered by a person, the ledger's rows, and the
 * dialogs «Начислить», «Снять», «Отменить», «Закрыть доступ». Russian only,
 * as the rest of the admin. The database checks every right and limit; the
 * buttons only hide what it would refuse.
 */

const t = ru.admin.xp;
const reasonLabels: Record<string, string> = t.reasons;

const fill = (s: string, vars: Record<string, string | number>) =>
  s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));

export function Amount({ value }: { value: number }) {
  return (
    <span
      className={cn(
        "font-semibold tabular-nums",
        value > 0 ? "text-success" : value < 0 ? "text-destructive" : "text-muted-foreground",
      )}
    >
      {signed(value)}
    </span>
  );
}

/** The state of a row: reversed (by which row) or itself a reversal. */
export function RowState({ row }: { row: XpLedgerRow }) {
  if (row.reversed_by !== null) return <Tag tone="warning">{t.reversed}</Tag>;
  if (row.reverses_id !== null) return <Tag>{fill(t.reversal, { id: row.reverses_id })}</Tag>;
  return null;
}

/** The reason and comment of a row (manual actions and reversals). */
export function RowReason({ row }: { row: XpLedgerRow }) {
  if (!row.reason_code && !row.comment) return <span className="text-muted-foreground">—</span>;
  return (
    <span className="block min-w-[160px] max-w-[320px]">
      {row.reason_code ? (
        <span className="block font-semibold text-foreground">
          {reasonLabels[row.reason_code] ?? row.reason_code}
        </span>
      ) : null}
      {row.comment ? (
        <span className="block whitespace-pre-line break-words text-muted-foreground">
          {row.comment}
        </span>
      ) : null}
    </span>
  );
}

/* ---------------- The «Опыт» block ---------------- */

/**
 * Total, league, closed access and the buttons; with `withLedger` — the last
 * rows of the ledger and a link to the whole of it (the user card).
 */
export function XpUserBlock({
  userId,
  withLedger = false,
}: {
  userId: string;
  withLedger?: boolean;
}) {
  const q = useStaffXpUser(userId);
  if (q.isPending)
    return (
      <div className="flex justify-center py-6">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    );
  if (q.isError) return <ErrorBlock onRetry={() => void q.refetch()} />;
  return <XpUserBody data={q.data} withLedger={withLedger} />;
}

function XpUserBody({ data, withLedger }: { data: StaffXpUser; withLedger: boolean }) {
  const admin = data.limits.unlimited;
  const self = data.user_id === data.viewer_id;
  // A moderator does not change his own experience or a colleague's.
  const mayAct = admin || (!data.is_staff && !self);
  const [adjust, setAdjust] = useState<"add" | "take" | null>(null);
  const [restrict, setRestrict] = useState<"battle" | "claims" | null>(null);
  const [reverse, setReverse] = useState<XpLedgerRow | null>(null);
  const viewer = { id: data.viewer_id, admin };
  const name = data.name || personLabel(data.nick);
  const left = Math.max(0, data.limits.daily_max - data.limits.daily_used);

  return (
    <div className="flex flex-col gap-3" data-testid="xp-user-block">
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-[28px] font-bold tabular-nums leading-none text-foreground">
          <span data-testid="xp-total">{data.total}</span>
          <span className="ml-1.5 text-[14px] font-semibold text-muted-foreground">XP</span>
        </p>
        <LeagueBadge league={data.league} />
        {mayAct ? (
          <div className="ml-auto flex gap-2">
            <button
              type="button"
              onClick={() => setAdjust("add")}
              className={cn(dialogButton, "bg-primary text-primary-foreground hover:bg-primary/90")}
            >
              <Plus className="h-4 w-4" />
              {t.block.add}
            </button>
            <button
              type="button"
              onClick={() => setAdjust("take")}
              disabled={data.total === 0}
              className={cn(dialogButton, "border border-border bg-card hover:bg-secondary")}
            >
              <Minus className="h-4 w-4" />
              {t.block.take}
            </button>
          </div>
        ) : null}
      </div>

      {data.is_staff && !admin ? (
        <p className="text-[13px] text-muted-foreground">{t.block.staffTarget}</p>
      ) : mayAct ? (
        <p className="text-[13px] text-muted-foreground" data-testid="xp-limits">
          {admin
            ? t.block.unlimited
            : fill(t.block.limits, {
                action: data.limits.action_max,
                left,
                daily: data.limits.daily_max,
              })}
        </p>
      ) : null}

      <dl className="divide-y divide-border rounded-[12px] border border-border">
        <AccessRow
          label={t.block.restrictBattle}
          until={data.restrictions.battle_banned_until}
          reason={data.restrictions.battle_reason}
          by={data.restrictions.battle_set_by_nick}
          onEdit={mayAct ? () => setRestrict("battle") : undefined}
        />
        <AccessRow
          label={t.block.restrictClaims}
          until={data.restrictions.claims_banned_until}
          reason={data.restrictions.claims_reason}
          by={data.restrictions.claims_set_by_nick}
          onEdit={mayAct ? () => setRestrict("claims") : undefined}
        />
      </dl>

      {withLedger ? (
        <div className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between gap-2">
            <h4 className="text-[13px] font-semibold uppercase tracking-wide text-muted-foreground">
              {t.block.lastRows}
            </h4>
            <Link
              to="/admin/xp/ledger"
              search={{ user: data.user_id }}
              className="text-[13px] font-semibold text-primary hover:underline"
            >
              {t.block.allRows} · {data.ledger_total}
            </Link>
          </div>
          {data.ledger.length === 0 ? (
            <p className="text-[14px] text-muted-foreground">{t.empty}</p>
          ) : (
            <ul className="flex flex-col divide-y divide-border rounded-[12px] border border-border">
              {data.ledger.map((row) => (
                <li
                  key={row.id}
                  data-testid="xp-card-row"
                  className="flex flex-col gap-1 px-3 py-2 text-[14px]"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <Amount value={row.amount} />
                    <span className="text-foreground">{sourceLabel(row)}</span>
                    <RowState row={row} />
                    <span className="ml-auto whitespace-nowrap text-[13px] text-muted-foreground">
                      {formatDateTime(row.created_at)}
                    </span>
                  </div>
                  {row.reason_code || row.comment || row.actor_id ? (
                    <div className="flex flex-wrap items-end gap-2 text-[13px]">
                      <div className="min-w-0 flex-1">
                        {row.actor_id ? (
                          <span className="block text-muted-foreground">
                            {whoLabel(row.actor_nick, row.actor_name)}
                          </span>
                        ) : null}
                        {row.reason_code || row.comment ? <RowReason row={row} /> : null}
                      </div>
                      {canReverse(row, viewer) ? (
                        <ReverseButton onClick={() => setReverse(row)} />
                      ) : null}
                    </div>
                  ) : canReverse(row, viewer) ? (
                    <div className="flex justify-end">
                      <ReverseButton onClick={() => setReverse(row)} />
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}

      <XpAdjustDialog mode={adjust} user={data} onClose={() => setAdjust(null)} />
      <XpRestrictDialog kind={restrict} user={data} onClose={() => setRestrict(null)} />
      <XpReverseDialog row={reverse} name={name} onClose={() => setReverse(null)} />
    </div>
  );
}

function AccessRow({
  label,
  until,
  reason,
  by,
  onEdit,
}: {
  label: string;
  until: string | null;
  reason: string | null;
  by: string | null;
  onEdit: (() => void) | undefined;
}) {
  const closed = bannedNow(until);
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-[14px]">
      <dt className="w-[140px] shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 flex-1">
        {closed && until ? (
          <>
            <span className="font-semibold text-destructive">
              {fill(t.block.closedUntil, { date: formatDate(until) })}
            </span>
            {reason ? (
              <span className="block text-[13px] text-muted-foreground">{reason}</span>
            ) : null}
            {by ? (
              <span className="block text-[13px] text-muted-foreground">
                {fill(t.block.by, { nick: by })}
              </span>
            ) : null}
          </>
        ) : (
          <span className="text-foreground">{t.block.open}</span>
        )}
      </dd>
      {onEdit ? (
        <button
          type="button"
          onClick={onEdit}
          className="inline-flex h-8 items-center gap-1.5 rounded-[8px] px-2 text-[13px] font-semibold text-primary hover:bg-secondary"
        >
          <Ban className="h-3.5 w-3.5" />
          {closed ? t.block.restrictLift : t.block.restrictAction}
        </button>
      ) : null}
    </div>
  );
}

export function ReverseButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-[8px] px-2 text-[13px] font-semibold text-destructive hover:bg-destructive/10"
    >
      <Undo2 className="h-3.5 w-3.5" />
      {t.reverse}
    </button>
  );
}

/* ---------------- Dialogs ---------------- */

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-[14px] font-semibold text-foreground">{label}</span>
      {children}
      {hint ? <span className="text-[13px] text-muted-foreground">{hint}</span> : null}
    </label>
  );
}

function ReasonFields({
  reason,
  setReason,
  comment,
  setComment,
}: {
  reason: XpReason | "";
  setReason: (v: XpReason | "") => void;
  comment: string;
  setComment: (v: string) => void;
}) {
  return (
    <>
      <Field label={t.adjust.reason}>
        <select
          value={reason}
          onChange={(e) => setReason(e.target.value as XpReason | "")}
          className={cn(dialogField, "h-10 py-0")}
        >
          <option value="">{t.adjust.reasonPick}</option>
          {XP_REASONS.map((r) => (
            <option key={r} value={r}>
              {reasonLabels[r]}
            </option>
          ))}
        </select>
      </Field>
      <Field label={t.adjust.comment} hint={t.adjust.commentHint}>
        <textarea
          rows={3}
          maxLength={1000}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          className={cn(dialogField, "resize-y")}
        />
      </Field>
    </>
  );
}

function DialogButtons({
  pending,
  onCancel,
  onConfirm,
  label,
  danger,
}: {
  pending: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  label: string;
  danger?: boolean;
}) {
  return (
    <DialogFooter className="gap-2 sm:gap-2">
      <button
        type="button"
        onClick={onCancel}
        disabled={pending}
        className={cn(dialogButton, "border border-border bg-card hover:bg-secondary")}
      >
        {t.adjust.cancel}
      </button>
      <button
        type="button"
        onClick={onConfirm}
        disabled={pending}
        className={cn(
          dialogButton,
          danger
            ? "bg-destructive text-destructive-foreground hover:bg-destructive/90"
            : "bg-primary text-primary-foreground hover:bg-primary/90",
        )}
      >
        {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
        {label}
      </button>
    </DialogFooter>
  );
}

export function XpAdjustDialog({
  mode,
  user,
  onClose,
}: {
  mode: "add" | "take" | null;
  user: StaffXpUser;
  onClose: () => void;
}) {
  const adjust = useXpAdjust();
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState<XpReason | "">("");
  const [comment, setComment] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useState<"add" | "take">("add");

  useEffect(() => {
    if (mode) {
      setShown(mode);
      setAmount("");
      setReason("");
      setComment("");
      setError(null);
    }
  }, [mode]);

  const confirm = () => {
    const n = Math.floor(Number(amount));
    if (!Number.isFinite(n) || n <= 0) return setError(t.adjust.amountRequired);
    if (!reason) return setError(t.adjust.reasonRequired);
    if (!comment.trim()) return setError(t.adjust.commentRequired);
    setError(null);
    adjust.mutate(
      { user: user.user_id, amount: shown === "add" ? n : -n, reason, comment: comment.trim() },
      { onSuccess: onClose, onError: (e) => setError(xpErrorMessage(e, user.limits)) },
    );
  };

  const name = user.name || personLabel(user.nick);
  return (
    <Dialog open={!!mode} onOpenChange={(o) => !o && !adjust.isPending && onClose()}>
      <DialogContent className="max-w-[460px] rounded-[16px]" data-testid="xp-adjust-dialog">
        <DialogHeader>
          <DialogTitle className="text-[20px]">
            {shown === "add" ? t.adjust.addTitle : t.adjust.takeTitle}
          </DialogTitle>
          <DialogDescription className="text-[15px]">
            {fill(t.adjust.text, { name, total: user.total })}
          </DialogDescription>
        </DialogHeader>
        {error ? <FormAlert>{error}</FormAlert> : null}
        <Field label={t.adjust.amount} {...(shown === "take" ? { hint: t.adjust.takeHint } : {})}>
          <input
            type="number"
            inputMode="numeric"
            min={1}
            step={1}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className={cn(dialogField, "h-10 py-0 tabular-nums")}
          />
        </Field>
        <ReasonFields
          reason={reason}
          setReason={setReason}
          comment={comment}
          setComment={setComment}
        />
        <DialogButtons
          pending={adjust.isPending}
          onCancel={onClose}
          onConfirm={confirm}
          label={shown === "add" ? t.adjust.confirmAdd : t.adjust.confirmTake}
          danger={shown === "take"}
        />
      </DialogContent>
    </Dialog>
  );
}

export function XpReverseDialog({
  row,
  name,
  onClose,
}: {
  row: XpLedgerRow | null;
  name: string;
  onClose: () => void;
}) {
  const reverse = useXpReverse();
  const [reason, setReason] = useState<XpReason | "">("");
  const [comment, setComment] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useState<XpLedgerRow | null>(null);

  useEffect(() => {
    if (row) {
      setShown(row);
      setReason("");
      setComment("");
      setError(null);
    }
  }, [row]);

  const confirm = () => {
    if (!shown) return;
    if (!reason) return setError(t.adjust.reasonRequired);
    if (!comment.trim()) return setError(t.adjust.commentRequired);
    setError(null);
    reverse.mutate(
      { ledgerId: shown.id, reason, comment: comment.trim() },
      { onSuccess: onClose, onError: (e) => setError(xpErrorMessage(e)) },
    );
  };

  return (
    <Dialog open={!!row} onOpenChange={(o) => !o && !reverse.isPending && onClose()}>
      <DialogContent className="max-w-[460px] rounded-[16px]" data-testid="xp-reverse-dialog">
        <DialogHeader>
          <DialogTitle className="text-[20px]">{t.reverseDialog.title}</DialogTitle>
          <DialogDescription className="text-[15px]">
            {shown
              ? fill(t.reverseDialog.text, {
                  amount: signed(shown.amount),
                  name: shown.name || personLabel(shown.nick, name || null),
                  source: sourceLabel(shown),
                })
              : null}
          </DialogDescription>
        </DialogHeader>
        {error ? <FormAlert>{error}</FormAlert> : null}
        <ReasonFields
          reason={reason}
          setReason={setReason}
          comment={comment}
          setComment={setComment}
        />
        <DialogButtons
          pending={reverse.isPending}
          onCancel={onClose}
          onConfirm={confirm}
          label={t.reverseDialog.confirm}
          danger
        />
      </DialogContent>
    </Dialog>
  );
}

function XpRestrictDialog({
  kind,
  user,
  onClose,
}: {
  kind: "battle" | "claims" | null;
  user: StaffXpUser;
  onClose: () => void;
}) {
  const restrict = useXpRestrict();
  const [days, setDays] = useState("7");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useState<"battle" | "claims">("battle");
  const until =
    shown === "battle"
      ? user.restrictions.battle_banned_until
      : user.restrictions.claims_banned_until;
  const closed = bannedNow(until);

  useEffect(() => {
    if (kind) {
      setShown(kind);
      setDays("7");
      setReason("");
      setError(null);
    }
  }, [kind]);

  const run = (d: number) => {
    if (d > 0 && !reason.trim()) return setError(t.restrict.reasonRequired);
    setError(null);
    restrict.mutate(
      { user: user.user_id, kind: shown, days: d, reason: reason.trim() },
      { onSuccess: onClose, onError: (e) => setError(xpErrorMessage(e)) },
    );
  };
  const close = () => {
    const d = Math.floor(Number(days));
    if (!Number.isFinite(d) || d < 1) return setError(t.restrict.daysRequired);
    run(d);
  };

  return (
    <Dialog open={!!kind} onOpenChange={(o) => !o && !restrict.isPending && onClose()}>
      <DialogContent className="max-w-[460px] rounded-[16px]" data-testid="xp-restrict-dialog">
        <DialogHeader>
          <DialogTitle className="text-[20px]">
            {shown === "battle" ? t.restrict.battleTitle : t.restrict.claimsTitle}
          </DialogTitle>
          <DialogDescription className="text-[15px]">
            {fill(t.restrict.text, { name: user.name || personLabel(user.nick) })}
            {closed && until ? ` ${fill(t.block.closedUntil, { date: formatDate(until) })}.` : ""}
          </DialogDescription>
        </DialogHeader>
        {error ? <FormAlert>{error}</FormAlert> : null}
        <Field label={t.restrict.days}>
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={user.limits.unlimited ? undefined : 30}
            step={1}
            value={days}
            onChange={(e) => setDays(e.target.value)}
            className={cn(dialogField, "h-10 py-0 tabular-nums")}
          />
        </Field>
        <Field label={t.restrict.reason} hint={t.restrict.reasonHint}>
          <textarea
            rows={2}
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className={cn(dialogField, "resize-y")}
          />
        </Field>
        <DialogFooter className="gap-2 sm:gap-2">
          {closed ? (
            <button
              type="button"
              onClick={() => run(0)}
              disabled={restrict.isPending}
              className={cn(dialogButton, "border border-border bg-card hover:bg-secondary")}
            >
              {t.restrict.lift}
            </button>
          ) : null}
          <button
            type="button"
            onClick={close}
            disabled={restrict.isPending}
            className={cn(
              dialogButton,
              "bg-destructive text-destructive-foreground hover:bg-destructive/90",
            )}
          >
            {restrict.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {t.restrict.close}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ---------------- Tabs of /admin/xp (the admin) ---------------- */

export function XpTabs({ active }: { active: "summary" | "ledger" | "settings" | "seasons" }) {
  const items = [
    { key: "summary", to: "/admin/xp" },
    { key: "ledger", to: "/admin/xp/ledger" },
    { key: "settings", to: "/admin/xp/settings" },
    // «Батл областей» (docs/battle.md): seasons and their results.
    { key: "seasons", to: "/admin/xp/seasons" },
  ] as const;
  return (
    <nav
      aria-label={t.title}
      className="mb-5 inline-flex max-w-full overflow-x-auto rounded-[12px] border border-border bg-card p-1"
    >
      {items.map((i) => (
        <Link
          key={i.key}
          to={i.to}
          aria-current={active === i.key ? "page" : undefined}
          className={cn(
            "inline-flex h-10 shrink-0 items-center rounded-[8px] px-3 text-[14px] font-medium transition-colors duration-150 lg:h-8",
            active === i.key
              ? "bg-secondary font-semibold text-primary"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {t.tabs[i.key]}
        </Link>
      ))}
    </nav>
  );
}

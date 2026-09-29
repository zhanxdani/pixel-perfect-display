import { createFileRoute } from "@tanstack/react-router";
import { Ban, Loader2, MoreHorizontal, ShieldCheck, UserCog } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import {
  AdminPageHeader,
  FilterBar,
  Pager,
  RoleBadge,
  SearchField,
  SelectField,
  TableMessage,
  UserStatusBadge,
  table,
} from "@/components/admin/AdminUi";
import { FormAlert } from "@/components/auth/AuthForm";
import { ErrorBlock } from "@/components/LoadingBlock";
import {
  AlertDialog,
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
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import ru from "@/i18n/ru";
import {
  adminErrorMessage,
  formatDate,
  formatDateTime,
  PAGE_SIZE,
  USER_ROLES,
  USER_STATUSES,
  useAdminUsers,
  useSetUserRole,
  useSetUserStatus,
  type AdminUser,
  type UserStatus,
} from "@/lib/admin";
import { useAuth, type UserRole } from "@/lib/auth";
import { cn } from "@/lib/utils";
import { TableSkeleton } from "@/components/Skeletons";

type Search = { q?: string; role?: UserRole; status?: UserStatus; page?: number };

export const Route = createFileRoute("/admin/users")({
  validateSearch: (s: Record<string, unknown>): Search => ({
    ...(typeof s["q"] === "string" && s["q"] ? { q: s["q"] } : {}),
    ...(USER_ROLES.includes(s["role"] as UserRole) ? { role: s["role"] as UserRole } : {}),
    ...(USER_STATUSES.includes(s["status"] as UserStatus)
      ? { status: s["status"] as UserStatus }
      : {}),
    ...(typeof s["page"] === "number" && s["page"] > 1 ? { page: Math.floor(s["page"]) } : {}),
  }),
  component: UsersPage,
});

const t = ru.admin.users;
const cols = t.columns;

function UsersPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { user: me } = useAuth();
  const page = search.page ?? 1;
  const users = useAdminUsers(search);
  const [statusFor, setStatusFor] = useState<AdminUser | null>(null);
  const [roleFor, setRoleFor] = useState<AdminUser | null>(null);

  /** Change filters (back to the first page) or the page. */
  const set = (patch: Partial<Record<keyof Search, string | number | undefined>>) =>
    void navigate({
      search: (prev) => {
        const merged = { ...prev, page: undefined, ...patch };
        const next: Search = {};
        if (merged.q) next.q = String(merged.q);
        if (merged.role) next.role = merged.role as UserRole;
        if (merged.status) next.status = merged.status as UserStatus;
        if (typeof merged.page === "number" && merged.page > 1) next.page = merged.page;
        return next;
      },
      replace: true,
    });

  const filtered = !!(search.q || search.role || search.status);

  return (
    <div>
      <AdminPageHeader title={t.title} count={users.data?.total} />

      <FilterBar>
        <SearchField
          value={search.q ?? ""}
          onChange={(q) => set({ q })}
          placeholder={t.search}
          className="w-full sm:w-72"
        />
        <SelectField
          label={cols.role}
          value={search.role}
          onChange={(role) => set({ role })}
          allLabel={t.allRoles}
          options={USER_ROLES.map((r) => ({ value: r, label: t.rolesPlural[r] }))}
          className="w-[calc(50%-4px)] sm:w-48"
        />
        <SelectField
          label={cols.status}
          value={search.status}
          onChange={(status) => set({ status })}
          allLabel={t.allStatuses}
          options={USER_STATUSES.map((s) => ({ value: s, label: t.statusesPlural[s] }))}
          className="w-[calc(50%-4px)] sm:w-48"
        />
        {filtered ? (
          <button
            type="button"
            onClick={() => void navigate({ search: {}, replace: true })}
            className="h-10 px-2 text-[14px] font-semibold text-primary hover:underline"
          >
            {ru.admin.table.reset}
          </button>
        ) : null}
      </FilterBar>

      {users.isPending ? (
        <TableSkeleton />
      ) : users.isError ? (
        <ErrorBlock onRetry={() => void users.refetch()} />
      ) : (
        <>
          <div className={cn(table.wrap, users.isPlaceholderData && "opacity-60")}>
            <table className={table.table}>
              <thead>
                <tr>
                  <th className={table.th}>{cols.user}</th>
                  <th className={table.th}>{cols.role}</th>
                  <th className={table.th}>{cols.status}</th>
                  <th className={cn(table.th, "hidden md:table-cell")}>{cols.registered}</th>
                  <th className={cn(table.th, "hidden lg:table-cell")}>{cols.lastSignIn}</th>
                  <th className={cn(table.th, "w-12")}>
                    <span className="sr-only">{cols.actions}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {users.data.rows.length === 0 ? (
                  <TableMessage colSpan={6}>
                    {ru.admin.table.empty}
                    {page > 1 ? (
                      <button
                        type="button"
                        onClick={() => set({})}
                        className="ml-2 font-semibold text-primary hover:underline"
                      >
                        {ru.admin.table.firstPage}
                      </button>
                    ) : null}
                  </TableMessage>
                ) : (
                  users.data.rows.map((u) => (
                    <UserRow
                      key={u.id}
                      user={u}
                      isMe={u.id === me?.id}
                      onStatus={() => setStatusFor(u)}
                      onRole={() => setRoleFor(u)}
                    />
                  ))
                )}
              </tbody>
            </table>
          </div>
          <Pager
            page={page}
            total={users.data.total}
            pageSize={PAGE_SIZE}
            rows={users.data.rows.length}
            onPage={(page) => set({ page })}
          />
        </>
      )}

      <StatusDialog user={statusFor} onClose={() => setStatusFor(null)} />
      <RoleDialog user={roleFor} onClose={() => setRoleFor(null)} />
    </div>
  );
}

const displayName = (u: AdminUser) => u.name?.trim() || u.email || t.noName;

function UserRow({
  user: u,
  isMe,
  onStatus,
  onRole,
}: {
  user: AdminUser;
  isMe: boolean;
  onStatus: () => void;
  onRole: () => void;
}) {
  const blocked = u.status === "blocked";
  return (
    <tr className={table.row}>
      <td className={table.td}>
        <div className="min-w-[220px]">
          <p className="font-semibold text-foreground">
            {u.name?.trim() || <span className="text-muted-foreground">{t.noName}</span>}
            {isMe ? (
              <span className="ml-2 text-[12px] font-semibold text-primary">{t.you}</span>
            ) : null}
          </p>
          <p className="text-[13px] text-muted-foreground">
            {u.email}
            {!u.email_confirmed ? <span className="text-warning"> · {t.unconfirmed}</span> : null}
          </p>
          {u.organizer_name ? (
            <p className="text-[13px] text-muted-foreground">{u.organizer_name}</p>
          ) : null}
        </div>
      </td>
      <td className={table.td}>
        <RoleBadge role={u.role as UserRole} />
      </td>
      <td className={table.td}>
        <UserStatusBadge status={u.status as UserStatus} />
      </td>
      <td className={cn(table.td, "hidden whitespace-nowrap text-muted-foreground md:table-cell")}>
        {formatDate(u.created_at)}
      </td>
      <td className={cn(table.td, "hidden whitespace-nowrap text-muted-foreground lg:table-cell")}>
        {u.last_sign_in_at ? formatDateTime(u.last_sign_in_at) : t.never}
      </td>
      <td className={cn(table.td, "text-right")}>
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger
            disabled={isMe}
            aria-label={t.actions}
            title={isMe ? t.you : t.actions}
            className="inline-flex h-10 w-10 items-center lg:h-8 lg:w-8 justify-center rounded-[8px] text-muted-foreground transition-colors duration-150 hover:bg-secondary hover:text-foreground disabled:opacity-40"
          >
            <MoreHorizontal className="h-4 w-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-[200px]">
            <DropdownMenuItem onSelect={onRole} className="gap-2 text-[14px]">
              <UserCog className="h-4 w-4" />
              {t.changeRole}
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={onStatus}
              className={cn(
                "gap-2 text-[14px]",
                !blocked && "text-destructive focus:text-destructive",
              )}
            >
              {blocked ? <ShieldCheck className="h-4 w-4" /> : <Ban className="h-4 w-4" />}
              {blocked ? t.unblock : t.block}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </td>
    </tr>
  );
}

const buttonBase =
  "inline-flex h-10 items-center justify-center gap-2 rounded-[10px] px-4 text-[14px] font-semibold transition-colors duration-150 disabled:opacity-60";

/** The last non-null value, so a closing dialog keeps its text during the animation. */
function useLastUser(user: AdminUser | null) {
  const [last, setLast] = useState(user);
  useEffect(() => {
    if (user) setLast(user);
  }, [user]);
  return user ?? last;
}

function StatusDialog({ user: open, onClose }: { user: AdminUser | null; onClose: () => void }) {
  const user = useLastUser(open);
  const setStatus = useSetUserStatus();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const blocking = user?.status !== "blocked";

  useEffect(() => {
    if (open) {
      setReason("");
      setError(null);
    }
  }, [open]);

  const confirm = () => {
    if (!user) return;
    setError(null);
    setStatus.mutate(
      {
        id: user.id,
        status: blocking ? "blocked" : "active",
        ...(blocking && reason.trim() ? { reason: reason.trim() } : {}),
      },
      { onSuccess: onClose, onError: (e) => setError(adminErrorMessage(e)) },
    );
  };

  const name = user ? displayName(user) : "";
  return (
    <AlertDialog open={!!open} onOpenChange={(v) => !v && !setStatus.isPending && onClose()}>
      <AlertDialogContent className="max-w-[460px] rounded-[16px]">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-[20px]">
            {blocking ? t.blockTitle : t.unblockTitle}
          </AlertDialogTitle>
          <AlertDialogDescription className="text-[15px]">
            {(blocking ? t.blockText : t.unblockText).replace("{name}", name)}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error ? <FormAlert>{error}</FormAlert> : null}
        {blocking ? (
          <label className="flex flex-col gap-1.5">
            <span className="text-[14px] font-semibold text-foreground">{t.blockReason}</span>
            <textarea
              rows={2}
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="w-full resize-y rounded-[10px] border border-input bg-card px-3 py-2 text-[15px] text-foreground transition-colors duration-150 focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20"
            />
            <span className="text-[13px] text-muted-foreground">{t.blockReasonHint}</span>
          </label>
        ) : null}
        <AlertDialogFooter className="gap-2 sm:gap-2">
          <AlertDialogCancel
            disabled={setStatus.isPending}
            className="h-10 rounded-[10px] px-4 text-[14px] font-semibold"
          >
            {t.cancel}
          </AlertDialogCancel>
          <button
            type="button"
            onClick={confirm}
            disabled={setStatus.isPending}
            className={cn(
              buttonBase,
              blocking
                ? "bg-destructive text-destructive-foreground hover:bg-destructive/90"
                : "bg-primary text-primary-foreground hover:bg-primary/90",
            )}
          >
            {setStatus.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {blocking ? t.block : t.unblock}
          </button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function RoleDialog({ user: open, onClose }: { user: AdminUser | null; onClose: () => void }) {
  const user = useLastUser(open);
  const setRole = useSetUserRole();
  const current = (user?.role ?? "tourist") as UserRole;
  const [role, setRoleValue] = useState<UserRole>(current);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setRoleValue(open.role as UserRole);
      setError(null);
    }
  }, [open]);

  const warnings: string[] = [];
  if (role !== current) {
    if (role === "admin") warnings.push(t.roleWarnings.admin);
    if (current === "organizer") warnings.push(t.roleWarnings.fromOrganizer);
    if (role === "organizer" && !user?.organizer_id) warnings.push(t.roleWarnings.toOrganizer);
  }

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!user || role === current) return;
    setError(null);
    setRole.mutate(
      { id: user.id, role },
      { onSuccess: onClose, onError: (err) => setError(adminErrorMessage(err)) },
    );
  };

  return (
    <Dialog open={!!open} onOpenChange={(v) => !v && !setRole.isPending && onClose()}>
      <DialogContent className="max-w-[460px] rounded-[16px]">
        <DialogHeader>
          <DialogTitle className="text-[20px]">{t.roleTitle}</DialogTitle>
          <DialogDescription className="text-[15px]">
            {t.roleText
              .replace("{name}", user ? displayName(user) : "")
              .replace("{role}", ru.admin.roles[current])}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="flex flex-col gap-4">
          {error ? <FormAlert>{error}</FormAlert> : null}
          <div role="radiogroup" aria-label={t.roleTitle} className="flex flex-col gap-2">
            {USER_ROLES.map((r) => (
              <button
                key={r}
                type="button"
                role="radio"
                aria-checked={role === r}
                onClick={() => setRoleValue(r)}
                className={cn(
                  "flex h-11 items-center gap-3 rounded-[10px] border px-3 text-left text-[15px] transition-colors duration-150",
                  role === r
                    ? "border-primary bg-secondary font-semibold text-foreground"
                    : "border-border bg-card text-foreground hover:bg-secondary/50",
                )}
              >
                <span
                  className={cn(
                    "flex h-4 w-4 shrink-0 items-center justify-center rounded-full border",
                    role === r ? "border-primary" : "border-input",
                  )}
                >
                  {role === r ? <span className="h-2 w-2 rounded-full bg-primary" /> : null}
                </span>
                {ru.admin.roles[r]}
              </button>
            ))}
          </div>
          {warnings.length > 0 ? (
            <ul className="flex flex-col gap-1 rounded-[10px] border border-warning/30 bg-warning/10 px-3 py-2 text-[14px] text-foreground">
              {warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          ) : null}
          <DialogFooter className="gap-2 sm:gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={setRole.isPending}
              className={cn(
                buttonBase,
                "border border-border bg-card text-foreground hover:bg-secondary",
              )}
            >
              {t.cancel}
            </button>
            <button
              type="submit"
              disabled={setRole.isPending || role === current}
              className={cn(buttonBase, "bg-primary text-primary-foreground hover:bg-primary/90")}
            >
              {setRole.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {t.confirmRole}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

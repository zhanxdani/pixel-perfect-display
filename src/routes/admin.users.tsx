import { createFileRoute } from "@tanstack/react-router";
import { Ban, Loader2, MoreHorizontal, ShieldCheck, ShieldOff, UserCog } from "lucide-react";
import { useEffect, useState } from "react";
import {
  AdminPageHeader,
  FilterBar,
  Pager,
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
  useSetAdmin,
  useSetUserStatus,
  type AdminUser,
  type UserStatus,
} from "@/lib/admin";
import { useAuth, type UserRole } from "@/lib/auth";
import { cn } from "@/lib/utils";
import { TableSkeleton } from "@/components/Skeletons";
import { noindex } from "@/lib/seo";

type Search = { q?: string; role?: UserRole; status?: UserStatus; page?: number };

export const Route = createFileRoute("/admin/users")({
  head: () => ({ meta: [noindex()] }),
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
          label={cols.type}
          value={search.role}
          onChange={(role) => set({ role })}
          allLabel={t.allTypes}
          options={USER_ROLES.map((r) => ({ value: r, label: t.typesPlural[r] }))}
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
                  <th className={table.th}>{cols.type}</th>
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
      <AdminDialog user={roleFor} onClose={() => setRoleFor(null)} />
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
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="whitespace-nowrap text-[14px] text-foreground">
            {u.organizer_id ? t.types.both : t.types.tourist}
          </span>
          {u.role === "admin" ? (
            <span className="inline-flex items-center rounded-full bg-secondary px-2 py-0.5 text-[12px] font-semibold text-primary">
              {t.adminBadge}
            </span>
          ) : null}
        </div>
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
              {u.role === "admin" ? (
                <ShieldOff className="h-4 w-4" />
              ) : (
                <UserCog className="h-4 w-4" />
              )}
              {u.role === "admin" ? t.revokeAdmin : t.makeAdmin}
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

function AdminDialog({ user: open, onClose }: { user: AdminUser | null; onClose: () => void }) {
  const user = useLastUser(open);
  const setAdmin = useSetAdmin();
  const [error, setError] = useState<string | null>(null);
  const granting = user?.role !== "admin";

  useEffect(() => {
    if (open) setError(null);
  }, [open]);

  const confirm = () => {
    if (!user) return;
    setError(null);
    setAdmin.mutate(
      { id: user.id, value: granting },
      { onSuccess: onClose, onError: (e) => setError(adminErrorMessage(e)) },
    );
  };

  const name = user ? displayName(user) : "";
  return (
    <AlertDialog open={!!open} onOpenChange={(v) => !v && !setAdmin.isPending && onClose()}>
      <AlertDialogContent className="max-w-[460px] rounded-[16px]">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-[20px]">
            {granting ? t.makeAdminTitle : t.revokeAdminTitle}
          </AlertDialogTitle>
          <AlertDialogDescription className="text-[15px]">
            {(granting ? t.makeAdminText : t.revokeAdminText).replace("{name}", name)}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error ? <FormAlert>{error}</FormAlert> : null}
        <AlertDialogFooter className="gap-2 sm:gap-2">
          <AlertDialogCancel
            disabled={setAdmin.isPending}
            className="h-10 rounded-[10px] px-4 text-[14px] font-semibold"
          >
            {t.cancel}
          </AlertDialogCancel>
          <button
            type="button"
            onClick={confirm}
            disabled={setAdmin.isPending}
            className={cn(
              buttonBase,
              granting
                ? "bg-primary text-primary-foreground hover:bg-primary/90"
                : "bg-destructive text-destructive-foreground hover:bg-destructive/90",
            )}
          >
            {setAdmin.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {granting ? t.makeAdmin : t.revokeAdmin}
          </button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

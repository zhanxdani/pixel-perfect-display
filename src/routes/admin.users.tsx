import { createFileRoute } from "@tanstack/react-router";
import {
  Ban,
  Loader2,
  MoreHorizontal,
  Pencil,
  PencilOff,
  ShieldCheck,
  ShieldOff,
  UserCheck,
  UserCog,
  UserMinus,
} from "lucide-react";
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
import { ProfileReports } from "@/components/admin/ProfileReports";
import { UserCardSheet } from "@/components/admin/UserCardSheet";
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
import staffTexts from "@/i18n/staffTexts";
import {
  adminErrorMessage,
  formatDate,
  formatDateTime,
  PAGE_SIZE,
  useAdminUsers,
  useSetAdmin,
  useSetModerator,
  useSetTourEditor,
  useSetUserStatus,
  useTourEditors,
  type AdminUser,
} from "@/lib/admin";
import { useAuth } from "@/lib/auth";
import { isAdminProfile } from "@/lib/staff";
import { cn } from "@/lib/utils";
import { TableSkeleton } from "@/components/Skeletons";
import { noindex } from "@/lib/seo";
import {
  USER_FILTER_ROLES,
  USER_STATUSES,
  type UserFilterRole,
  type UserStatus,
} from "@/lib/adminLists";

/** card: the person whose card is open (docs/moderators.md, «Карточка пользователя»). */
type Search = {
  q?: string;
  role?: UserFilterRole;
  status?: UserStatus;
  page?: number;
  card?: string;
};

export const Route = createFileRoute("/admin/users")({
  head: () => ({ meta: [noindex()] }),
  validateSearch: (s: Record<string, unknown>): Search => ({
    ...(typeof s["q"] === "string" && s["q"] ? { q: s["q"] } : {}),
    ...(USER_FILTER_ROLES.includes(s["role"] as UserFilterRole)
      ? { role: s["role"] as UserFilterRole }
      : {}),
    ...(USER_STATUSES.includes(s["status"] as UserStatus)
      ? { status: s["status"] as UserStatus }
      : {}),
    ...(typeof s["page"] === "number" && s["page"] > 1 ? { page: Math.floor(s["page"]) } : {}),
    ...(typeof s["card"] === "string" && /^[0-9a-f-]{36}$/i.test(s["card"])
      ? { card: s["card"] }
      : {}),
  }),
  component: UsersPage,
});

const t = staffTexts.admin.users;
const cols = t.columns;

function UsersPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { user: me, profile } = useAuth();
  // Admins manage roles and anyone's status; moderators only block ordinary
  // users, with a reason (docs/moderators.md).
  const viewerAdmin = isAdminProfile(profile);
  const page = search.page ?? 1;
  const users = useAdminUsers(search);
  const [statusFor, setStatusFor] = useState<AdminUser | null>(null);
  const [roleFor, setRoleFor] = useState<AdminUser | null>(null);
  const [moderatorFor, setModeratorFor] = useState<AdminUser | null>(null);
  const [tourEditFor, setTourEditFor] = useState<{ user: AdminUser; value: boolean } | null>(null);
  const editors = useTourEditors();

  /** Change filters (back to the first page) or the page. */
  const set = (patch: Partial<Record<keyof Search, string | number | undefined>>) =>
    void navigate({
      search: (prev) => {
        const merged = { ...prev, page: undefined, ...patch };
        const next: Search = {};
        if (merged.q) next.q = String(merged.q);
        if (merged.role) next.role = merged.role as UserFilterRole;
        if (merged.status) next.status = merged.status as UserStatus;
        if (typeof merged.page === "number" && merged.page > 1) next.page = merged.page;
        if (merged.card) next.card = String(merged.card);
        return next;
      },
      replace: true,
    });

  const filtered = !!(search.q || search.role || search.status);
  /** Open or close a card, keeping the filters and the page. */
  const setCard = (card: string | undefined) =>
    void navigate({
      search: ({ card: _open, ...prev }) => (card ? { ...prev, card } : prev),
      replace: true,
    });

  return (
    <div>
      <AdminPageHeader title={t.title} count={users.data?.total} />
      {/* Reports about traveller profiles (docs/social.md); about chats — /admin/chat. */}
      <ProfileReports onFind={(q) => set({ q })} onCard={setCard} />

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
          options={USER_FILTER_ROLES.map((r) => ({ value: r, label: t.typesPlural[r] }))}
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
            className="h-11 lg:h-10 px-2 text-[14px] font-semibold text-primary hover:underline"
          >
            {staffTexts.admin.table.reset}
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
                    {staffTexts.admin.table.empty}
                    {page > 1 ? (
                      <button
                        type="button"
                        onClick={() => set({})}
                        className="ml-2 font-semibold text-primary hover:underline"
                      >
                        {staffTexts.admin.table.firstPage}
                      </button>
                    ) : null}
                  </TableMessage>
                ) : (
                  users.data.rows.map((u) => (
                    <UserRow
                      key={u.id}
                      user={u}
                      isMe={u.id === me?.id}
                      viewerAdmin={viewerAdmin}
                      onStatus={() => setStatusFor(u)}
                      onRole={() => setRoleFor(u)}
                      onModerator={() => setModeratorFor(u)}
                      tourEditor={editors.data?.has(u.id) ?? false}
                      onTourEditor={(value) => setTourEditFor({ user: u, value })}
                      onCard={() => setCard(u.id)}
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

      <UserCardSheet userId={search.card ?? null} onClose={() => setCard(undefined)} />
      <StatusDialog
        user={statusFor}
        requireReason={!viewerAdmin}
        onClose={() => setStatusFor(null)}
      />
      <AdminDialog user={roleFor} onClose={() => setRoleFor(null)} />
      <ModeratorDialog user={moderatorFor} onClose={() => setModeratorFor(null)} />
      <TourEditorDialog target={tourEditFor} onClose={() => setTourEditFor(null)} />
    </div>
  );
}

const displayName = (u: AdminUser) => u.name?.trim() || u.email || t.noName;

function UserRow({
  user: u,
  isMe,
  viewerAdmin,
  onStatus,
  onRole,
  onModerator,
  tourEditor,
  onTourEditor,
  onCard,
}: {
  user: AdminUser;
  isMe: boolean;
  viewerAdmin: boolean;
  onStatus: () => void;
  onRole: () => void;
  onModerator: () => void;
  /** The moderator may edit tours (docs/moderators.md, «Право править туры»). */
  tourEditor: boolean;
  onTourEditor: (value: boolean) => void;
  /** Opens the person's card (the side panel). */
  onCard: () => void;
}) {
  const blocked = u.status === "blocked";
  const isAdmin = u.role === "admin";
  const isModerator = !!u.is_moderator;
  // What the viewer may do with this row: roles are the admin's; a moderator
  // blocks only people who are neither admins nor moderators.
  const canRoles = viewerAdmin;
  const canModeratorRole = viewerAdmin && !isAdmin;
  // An admin edits tours anyway; the right is a moderator's.
  const canTourEditor = viewerAdmin && isModerator && !isAdmin;
  const canStatus = viewerAdmin || (!isAdmin && !isModerator);
  const hasActions = !isMe && (canRoles || canModeratorRole || canStatus);
  return (
    // A click anywhere on the row opens the card; the name is its button for
    // the keyboard, the menu of actions keeps its own clicks.
    <tr
      className={cn(table.row, "cursor-pointer")}
      onClick={onCard}
      data-testid="user-row"
      data-user-id={u.id}
    >
      <td className={table.td}>
        <div className="min-w-[220px]">
          <p className="font-semibold text-foreground">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onCard();
              }}
              title="Карточка пользователя"
              className="text-left hover:underline focus-visible:underline focus-visible:outline-none"
            >
              {u.name?.trim() || <span className="text-muted-foreground">{t.noName}</span>}
            </button>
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
          {isAdmin ? (
            <span className="inline-flex items-center rounded-full bg-secondary px-2 py-0.5 text-[12px] font-semibold text-primary">
              {t.adminBadge}
            </span>
          ) : null}
          {isModerator ? (
            <span
              className="inline-flex items-center rounded-full bg-secondary px-2 py-0.5 text-[12px] font-semibold text-primary"
              data-testid="moderator-badge"
            >
              {t.moderatorBadge}
            </span>
          ) : null}
          {isModerator && !isAdmin && tourEditor ? (
            <span
              className="inline-flex items-center rounded-full border border-border px-2 py-0.5 text-[12px] font-semibold text-foreground"
              data-testid="tour-editor-badge"
            >
              {t.tourEditorBadge}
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
      <td className={cn(table.td, "text-right")} onClick={(e) => e.stopPropagation()}>
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger
            disabled={!hasActions}
            aria-label={t.actions}
            title={isMe ? t.you : hasActions ? t.actions : t.noActions}
            className="inline-flex h-11 w-11 items-center lg:h-8 lg:w-8 justify-center rounded-[8px] text-muted-foreground transition-colors duration-150 hover:bg-secondary hover:text-foreground disabled:opacity-40"
          >
            <MoreHorizontal className="h-4 w-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-[220px]">
            {canRoles ? (
              <DropdownMenuItem onSelect={onRole} className="gap-2 text-[14px]">
                {isAdmin ? <ShieldOff className="h-4 w-4" /> : <UserCog className="h-4 w-4" />}
                {isAdmin ? t.revokeAdmin : t.makeAdmin}
              </DropdownMenuItem>
            ) : null}
            {canModeratorRole ? (
              <DropdownMenuItem onSelect={onModerator} className="gap-2 text-[14px]">
                {isModerator ? (
                  <UserMinus className="h-4 w-4" />
                ) : (
                  <UserCheck className="h-4 w-4" />
                )}
                {isModerator ? t.revokeModerator : t.makeModerator}
              </DropdownMenuItem>
            ) : null}
            {canTourEditor ? (
              <DropdownMenuItem
                onSelect={() => onTourEditor(!tourEditor)}
                className="gap-2 text-[14px]"
              >
                {tourEditor ? <PencilOff className="h-4 w-4" /> : <Pencil className="h-4 w-4" />}
                {tourEditor ? t.denyTourEdit : t.allowTourEdit}
              </DropdownMenuItem>
            ) : null}
            {canStatus ? (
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
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      </td>
    </tr>
  );
}

const buttonBase =
  "inline-flex h-11 lg:h-10 items-center justify-center gap-2 rounded-[10px] px-4 text-[14px] font-semibold transition-colors duration-150 disabled:opacity-60";

/** The last non-null value, so a closing dialog keeps its text during the animation. */
function useLastUser(user: AdminUser | null) {
  const [last, setLast] = useState(user);
  useEffect(() => {
    if (user) setLast(user);
  }, [user]);
  return user ?? last;
}

function StatusDialog({
  user: open,
  requireReason,
  onClose,
}: {
  user: AdminUser | null;
  /** A moderator always gives a reason (the database insists too). */
  requireReason: boolean;
  onClose: () => void;
}) {
  const user = useLastUser(open);
  const setStatus = useSetUserStatus();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const blocking = user?.status !== "blocked";
  const askReason = blocking || requireReason;

  useEffect(() => {
    if (open) {
      setReason("");
      setError(null);
    }
  }, [open]);

  const confirm = () => {
    if (!user) return;
    setError(null);
    if (requireReason && !reason.trim()) {
      setError(t.blockReasonRequired);
      return;
    }
    setStatus.mutate(
      {
        id: user.id,
        status: blocking ? "blocked" : "active",
        ...(askReason && reason.trim() ? { reason: reason.trim() } : {}),
      },
      { onSuccess: onClose, onError: (e) => setError(adminErrorMessage(e)) },
    );
  };

  const name = user ? displayName(user) : "";
  const blockText = user?.organizer_id ? t.blockTextOrganizer : t.blockText;
  return (
    <AlertDialog open={!!open} onOpenChange={(v) => !v && !setStatus.isPending && onClose()}>
      <AlertDialogContent className="max-w-[460px] rounded-[16px]">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-[20px]">
            {blocking ? t.blockTitle : t.unblockTitle}
          </AlertDialogTitle>
          <AlertDialogDescription className="text-[15px]">
            {(blocking ? blockText : t.unblockText).replace("{name}", name)}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error ? <FormAlert>{error}</FormAlert> : null}
        {askReason ? (
          <label className="flex flex-col gap-1.5">
            <span className="text-[14px] font-semibold text-foreground">
              {t.blockReason}
              {requireReason ? " *" : ""}
            </span>
            <textarea
              rows={2}
              maxLength={500}
              required={requireReason}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="w-full resize-y rounded-[10px] border border-input bg-card px-3 py-2 text-[15px] text-foreground transition-colors duration-150 focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20"
            />
            <span className="text-[13px] text-muted-foreground">
              {requireReason ? t.blockReasonRequiredHint : t.blockReasonHint}
            </span>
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

/** «Разрешить править туры» / «Запретить править туры» (docs/moderators.md), built like ModeratorDialog. */
function TourEditorDialog({
  target: open,
  onClose,
}: {
  target: { user: AdminUser; value: boolean } | null;
  onClose: () => void;
}) {
  // The last target, so a closing dialog keeps its text during the animation.
  const [target, setTarget] = useState(open);
  useEffect(() => {
    if (open) setTarget(open);
  }, [open]);
  const setTourEditor = useSetTourEditor();
  const [error, setError] = useState<string | null>(null);
  const granting = target?.value ?? true;

  useEffect(() => {
    if (open) setError(null);
  }, [open]);

  const confirm = () => {
    if (!target) return;
    setError(null);
    setTourEditor.mutate(
      { id: target.user.id, value: target.value },
      { onSuccess: onClose, onError: (e) => setError(adminErrorMessage(e)) },
    );
  };

  const name = target ? displayName(target.user) : "";
  return (
    <AlertDialog open={!!open} onOpenChange={(v) => !v && !setTourEditor.isPending && onClose()}>
      <AlertDialogContent className="max-w-[500px] rounded-[16px]">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-[20px]">
            {granting ? t.allowTourEditTitle : t.denyTourEditTitle}
          </AlertDialogTitle>
          <AlertDialogDescription className="text-[15px]">
            {(granting ? t.allowTourEditText : t.denyTourEditText).replace("{name}", name)}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error ? <FormAlert>{error}</FormAlert> : null}
        <AlertDialogFooter className="gap-2 sm:gap-2">
          <AlertDialogCancel
            disabled={setTourEditor.isPending}
            className="h-10 rounded-[10px] px-4 text-[14px] font-semibold"
          >
            {t.cancel}
          </AlertDialogCancel>
          <button
            type="button"
            onClick={confirm}
            disabled={setTourEditor.isPending}
            className={cn(
              buttonBase,
              granting
                ? "bg-primary text-primary-foreground hover:bg-primary/90"
                : "bg-destructive text-destructive-foreground hover:bg-destructive/90",
            )}
          >
            {setTourEditor.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {granting ? t.allowTourEdit : t.denyTourEdit}
          </button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** «Сделать модератором» / «Снять модератора» (docs/moderators.md), built like AdminDialog. */
function ModeratorDialog({ user: open, onClose }: { user: AdminUser | null; onClose: () => void }) {
  const user = useLastUser(open);
  const setModerator = useSetModerator();
  const [error, setError] = useState<string | null>(null);
  const granting = !user?.is_moderator;

  useEffect(() => {
    if (open) setError(null);
  }, [open]);

  const confirm = () => {
    if (!user) return;
    setError(null);
    setModerator.mutate(
      { id: user.id, value: granting },
      { onSuccess: onClose, onError: (e) => setError(adminErrorMessage(e)) },
    );
  };

  const name = user ? displayName(user) : "";
  return (
    <AlertDialog open={!!open} onOpenChange={(v) => !v && !setModerator.isPending && onClose()}>
      <AlertDialogContent className="max-w-[500px] rounded-[16px]">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-[20px]">
            {granting ? t.makeModeratorTitle : t.revokeModeratorTitle}
          </AlertDialogTitle>
          <AlertDialogDescription className="text-[15px]">
            {(granting ? t.makeModeratorText : t.revokeModeratorText).replace("{name}", name)}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error ? <FormAlert>{error}</FormAlert> : null}
        <AlertDialogFooter className="gap-2 sm:gap-2">
          <AlertDialogCancel
            disabled={setModerator.isPending}
            className="h-10 rounded-[10px] px-4 text-[14px] font-semibold"
          >
            {t.cancel}
          </AlertDialogCancel>
          <button
            type="button"
            onClick={confirm}
            disabled={setModerator.isPending}
            className={cn(
              buttonBase,
              granting
                ? "bg-primary text-primary-foreground hover:bg-primary/90"
                : "bg-destructive text-destructive-foreground hover:bg-destructive/90",
            )}
          >
            {setModerator.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {granting ? t.makeModerator : t.revokeModerator}
          </button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

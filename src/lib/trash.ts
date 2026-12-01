import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/lib/auth";
import { errorCode, errorText } from "@/lib/errors";
import { rpc } from "@/lib/rpc";

/*
 * The trash (docs/trash.md): a deleted tour or shop item waits 14 days, may be
 * restored, and is then wiped out with its photos by the database's daily run
 * (supabase/migrations/20261127160000_cc_trash.sql). A tour travellers sent
 * requests for is never wiped out: their history and reviews stay.
 */

export const TRASH_DAYS = 14;

/** A whole shop is deleted by the staff only (docs/shop.md, «Удалить магазин»). */
export type TrashKind = "tour" | "shop_item" | "shop";

export type TrashEntry = {
  id: string;
  kind: TrashKind;
  /** The tour's or the item's id. */
  entity_id: string;
  title: string;
  photo: string | null;
  deleted_at: string;
  /** When the daily run wipes it out. */
  purge_after: string;
  /** Deleted by the organizer or the shop themselves: they may restore it. */
  by_owner: boolean;
  /**
   * Who deleted it: the author, the team, or nobody known (a tour deleted
   * before the trash). A database before that field: absent.
   */
  by?: "owner" | "staff" | "unknown";
  /** A tour deleted while it had open requests (before that was refused): how many. */
  open_bookings?: number;
  /** A tour with travellers' requests: never wiped out. */
  kept: boolean;
  /** A deleted shop: why, and how many things it has. */
  reason?: string | null;
  items?: number | null;
  /** For the staff: the owner's @nickname, who deleted it, the organizer or the shop. */
  owner?: string | null;
  deleted_by?: string | null;
  place?: string | null;
};

const keys = {
  staff: ["trash", "staff"] as const,
  mine: (uid: string | null) => ["trash", "mine", uid] as const,
};

/** The whole trash, for the staff. */
export function useStaffTrash() {
  return useQuery({
    queryKey: keys.staff,
    queryFn: () => rpc<TrashEntry[]>("staff_trash").then((x) => x ?? []),
  });
}

/**
 * What this account deleted: its organizer's tours and its shop's items. A
 * database without the trash yet: nothing.
 */
export function useMyTrash(enabled = true) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: keys.mine(uid),
    enabled: enabled && !!uid,
    queryFn: () =>
      rpc<TrashEntry[]>("my_trash").then(
        (x) => x ?? [],
        () => [] as TrashEntry[],
      ),
  });
}

/**
 * Back from the trash; everything that lists tours or items is read again —
 * not awaited: the last entry leaves its list, which must still say «Восстановлено».
 */
export function useRestoreTrash() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      rpc<{
        kind: TrashKind;
        entity_id: string;
        /** A shop that came back off the storefront: its account is blocked or deleted. */
        hidden?: "owner_blocked" | "owner_deleted";
      }>("trash_restore", { p_id: id }),
    onSettled: () => {
      void qc.invalidateQueries();
    },
  });
}

/** Wiped out at once (administrators). */
export function usePurgeTrashNow() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => rpc<null>("trash_purge_now", { p_id: id }),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["trash"] });
    },
  });
}

/** The database's own words for the trash's refusals (Russian pages). */
export function trashErrorMessage(error: unknown, fallback: string): string {
  return errorCode(error)?.startsWith("trash_") ? errorText(error) : fallback;
}

/** Wiped out within two days: said in red. */
export const purgeSoon = (e: TrashEntry, now = Date.now()) =>
  !e.kept && new Date(e.purge_after).getTime() - now <= 2 * 86_400_000;

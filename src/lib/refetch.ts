import type { QueryClient, QueryKey } from "@tanstack/react-query";

/**
 * Reads a query again after a write it must reflect. invalidateQueries alone
 * is not enough while the query's first answer is still on its way: React
 * Query then waits for that request, sent before the write, and keeps its
 * answer until the next poll (an unread count stayed at 2 for a minute after
 * the chat was read: e2e/friend-chat.spec.ts). Cancelling it first makes the
 * refetch a new request.
 */
export async function refetchFresh(qc: QueryClient, queryKey: QueryKey): Promise<void> {
  await qc.cancelQueries({ queryKey });
  await qc.invalidateQueries({ queryKey });
}

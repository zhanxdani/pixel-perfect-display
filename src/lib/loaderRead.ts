import type { QueryClient, QueryKey } from "@tanstack/react-query";

/**
 * A page loader's read that never holds the page up (docs/seo.md, «Ответ
 * сервера»): the value within `timeoutMs`, or null — the page then shows its
 * placeholder and reads it itself.
 *
 * With a query client: data already in it is used as is (coming back to the
 * page; the page's useQuery refetches it when stale), and a value read in
 * time is put into it. A value that comes later is dropped. On the server the
 * page is already being drawn from the loader's null by then, and a late value
 * landing in the server's query cache drew blocks into the server's HTML that
 * the browser's first render did not have (React error #418: the browser threw
 * the HTML away and drew the page again).
 */
export async function loaderRead<T>({
  queryClient,
  queryKey,
  read,
  timeoutMs,
  label,
}: {
  queryClient?: QueryClient | undefined;
  queryKey: QueryKey;
  read: () => Promise<T>;
  timeoutMs: number;
  /** For the timeout's error, e.g. "home feed". */
  label: string;
}): Promise<T | null> {
  const cached = queryClient?.getQueryData<T>(queryKey);
  if (cached !== undefined) return cached;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${label}: timeout`)), timeoutMs);
    });
    const value = await Promise.race([read(), timeout]);
    queryClient?.setQueryData(queryKey, value);
    return value;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// The files of what the trash wiped out (docs/trash.md). The database's daily
// run (trash_daily) deletes a tour or a shop item for good and queues its
// photos in storage_purge; here they are removed through the Storage API with
// the service key, and the database is told which are gone. A file that does
// not exist any more counts as removed. One that fails stays in the queue:
// trash_files_claim gives it again 5 minutes later, then 10, 15, … up to an
// hour apart, until it is removed.

type Rpc = <T = unknown>(fn: string, args?: Record<string, unknown>) => Promise<T>;
type TrashFile = { id: number; bucket: string; path: string };

export async function removeTrashFiles(
  rpc: Rpc,
  supabaseUrl: string,
  serviceKey: string,
): Promise<number> {
  let files: TrashFile[];
  try {
    files = await rpc<TrashFile[]>("trash_files_claim", { p_limit: 100 });
  } catch (e) {
    // A database without the trash yet answers 404: nothing to do.
    const message = String((e as Error).message);
    if (!/: 404 /.test(message)) {
      console.error(`[telegram-notify] trash files: ${message.slice(0, 300)}`);
    }
    return 0;
  }
  if (!files?.length) return 0;
  const byBucket = new Map<string, TrashFile[]>();
  for (const f of files) byBucket.set(f.bucket, [...(byBucket.get(f.bucket) ?? []), f]);
  const done: number[] = [];
  for (const [bucket, list] of byBucket) {
    try {
      const res = await fetch(`${supabaseUrl}/storage/v1/object/${encodeURIComponent(bucket)}`, {
        method: "DELETE",
        headers: {
          authorization: `Bearer ${serviceKey}`,
          apikey: serviceKey,
          "content-type": "application/json",
        },
        body: JSON.stringify({ prefixes: list.map((f) => f.path) }),
      });
      if (res.ok) done.push(...list.map((f) => f.id));
      else
        console.error(`[telegram-notify] trash files ${bucket}: ${res.status} ${await res.text()}`);
    } catch (e) {
      console.error(`[telegram-notify] trash files ${bucket}: ${String(e).slice(0, 300)}`);
    }
  }
  if (done.length) await rpc("trash_files_done", { p_ids: done }).catch(() => null);
  return done.length;
}

import { untypedSupabase } from "@/lib/tours";

/**
 * Calls a function of the database and returns its answer, or throws its
 * error as it came (code, message, hint: src/i18n/errors.ts reads them).
 * The one wrapper for every module of src/lib (health audit HA-0024: eleven
 * copies had grown, one per feature). Untyped until
 * src/integrations/supabase/types.ts is generated again with the shop and the
 * departures (HA-0009); then it takes the function's name and arguments from there.
 */
export async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await untypedSupabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
}

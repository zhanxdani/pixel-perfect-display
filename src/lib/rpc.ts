import type { Database } from "@/integrations/supabase/types";
import { untypedSupabase } from "@/lib/tours";

type Functions = Database["public"]["Functions"];
/** The name of a function of the database (src/integrations/supabase/types.ts). */
export type RpcName = keyof Functions & string;
/** A value or null: the database's functions take null for «not given». */
type Nullable<A> = { [K in keyof A]: A[K] | null };
/**
 * A call: the function's name and its arguments as the database declares
 * them. A function without arguments is called with the name alone.
 */
export type RpcCall = {
  [F in RpcName]: [keyof Functions[F]["Args"]] extends [never]
    ? [fn: F, args?: Record<string, never>]
    : // Every argument has a default: the arguments may be left out.
      Record<string, never> extends Functions[F]["Args"]
      ? [fn: F, args?: Nullable<Functions[F]["Args"]>]
      : [fn: F, args: Nullable<Functions[F]["Args"]>];
}[RpcName];

/**
 * The function is missing: its migration is not applied yet (PostgREST
 * PGRST202, Postgres 42883). A page that needs a new function keeps working
 * the old way until the owner applies it.
 */
export function isMissingFunction(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return code === "PGRST202" || code === "42883";
}

/**
 * Calls a function of the database and returns its answer, or throws its
 * error as it came (code, message, hint: src/i18n/errors.ts reads them).
 * The one wrapper for every module of src/lib (health audit HA-0024: eleven
 * copies had grown, one per feature).
 *
 * The name and the arguments are checked against the generated types (health
 * audit HA-0009): a function that is gone or an argument that was renamed
 * fails the build, not the page. The answer of most functions is jsonb, so
 * its shape `T` is still written by the caller.
 */
export async function rpc<T>(...[fn, args]: RpcCall): Promise<T> {
  const { data, error } = await untypedSupabase.rpc(fn, args ?? {});
  if (error) throw error;
  return data as T;
}

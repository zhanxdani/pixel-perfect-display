// Edge Function esim-installation: the installation data of the caller's own
// issued eSIM, for «Мои eSIM» (docs/extra.md, «eSIM Travel»).
//
//   POST { orderId }  with the customer's session (Authorization: Bearer …)
//     → my_esim_installation() as that customer (only their issued order),
//       decrypted with ESIM_DATA_KEY → { activationCode, smdpAddress,
//       matchingId, apn }, not cached.
//
// The data is a secret (rule 11 of TransitPay's guide): nothing of it is
// logged, and an error never says more than «not found» or «unavailable».
// verify_jwt is off (supabase/config.toml): the database checks the session.

import { openInstallation, type SealedInstallation } from "../_shared/esim-crypto.ts";

const deno = (
  globalThis as unknown as {
    Deno: {
      env: { get(name: string): string | undefined };
      serve(handler: (req: Request) => Response | Promise<Response>): void;
    };
  }
).Deno;

const SUPABASE_URL = deno.env.get("SUPABASE_URL") ?? "";
const ANON_KEY = deno.env.get("SUPABASE_ANON_KEY") ?? "";
const DATA_KEY = deno.env.get("ESIM_DATA_KEY") ?? "";

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, x-client-info, apikey, content-type",
  "access-control-allow-methods": "POST, OPTIONS",
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS,
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });

  const authorization = req.headers.get("authorization") ?? "";
  if (!/^Bearer\s+\S+/i.test(authorization)) return json(401, { error: "auth_required" });
  const body = (await req.json().catch(() => null)) as { orderId?: unknown } | null;
  const orderId = typeof body?.orderId === "string" ? body.orderId : "";
  if (!UUID.test(orderId)) return json(400, { error: "bad_request" });

  // As the customer: the database returns only their own issued order.
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/my_esim_installation`, {
    method: "POST",
    headers: {
      apikey: req.headers.get("apikey") || ANON_KEY,
      authorization,
      "content-type": "application/json",
    },
    body: JSON.stringify({ p_order_id: orderId }),
  });
  if (res.status === 401 || res.status === 403) return json(401, { error: "auth_required" });
  if (!res.ok) return json(404, { error: "not_found" });
  const sealed = (await res.json()) as SealedInstallation;

  try {
    const data = await openInstallation<{
      activationCode: string;
      smdpAddress: string;
      matchingId: string;
      apn: string | null;
    }>(DATA_KEY, orderId, sealed);
    return json(200, {
      activationCode: data.activationCode,
      smdpAddress: data.smdpAddress,
      matchingId: data.matchingId,
      apn: data.apn ?? null,
    });
  } catch {
    console.error(`[esim-installation] order ${orderId}: cannot decrypt`);
    return json(503, { error: "unavailable" });
  }
});

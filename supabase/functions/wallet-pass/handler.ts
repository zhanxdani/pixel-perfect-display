// The requests of the Edge Function wallet-pass, apart from Deno: index.ts
// gives it the environment and `fetch`, the tests give it their own
// (e2e/support/wallet-pass.test.mjs).

import {
  buildPkpass,
  PASS_LANGUAGES,
  passSigner,
  type PassLanguage,
  type PassSigner,
  type SignerProblem,
  type Ticket,
} from "../_shared/pkpass.ts";

export type WalletPassDeps = {
  env: (name: string) => string;
  fetch: typeof fetch;
  now?: () => Date;
};

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, x-client-info, apikey, content-type",
  "access-control-allow-methods": "GET, POST, OPTIONS",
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

export function walletPassHandler(deps: WalletPassDeps): (req: Request) => Promise<Response> {
  const now = deps.now ?? (() => new Date());
  // The secrets do not change while the function runs: the key is read once.
  let loaded: Promise<{ signer: PassSigner } | { problem: SignerProblem }> | null = null;
  const signerOrProblem = async () => {
    const result = await (loaded ??= passSigner(deps.env, now()));
    // A certificate that ran out while the function was warm.
    if ("signer" in result && result.signer.certificate.notAfter.getTime() <= now().getTime()) {
      return { problem: "expired" as const };
    }
    return result;
  };

  return async (req) => {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    const path = new URL(req.url).pathname.replace(/\/+$/, "");
    const result = await signerOrProblem();

    // Is there a ticket to offer at all? The app hides the button when not.
    if (path.endsWith("/status")) {
      if ("problem" in result) {
        if (result.problem !== "not_configured") console.error(`wallet-pass: ${result.problem}`);
        return json(200, { configured: false, reason: result.problem });
      }
      return json(200, {
        configured: true,
        expires_at: result.signer.certificate.notAfter.toISOString(),
      });
    }

    if (req.method !== "POST") return json(405, { error: "method_not_allowed" });
    const authorization = req.headers.get("authorization") ?? "";
    if (!/^Bearer\s+\S+/i.test(authorization)) return json(401, { error: "unauthorized" });
    if ("problem" in result) {
      if (result.problem !== "not_configured") console.error(`wallet-pass: ${result.problem}`);
      return json(503, { error: "not_configured", reason: result.problem });
    }

    let body: { booking_id?: unknown; lang?: unknown };
    try {
      body = await req.json();
    } catch {
      return json(400, { error: "bad_request" });
    }
    const bookingId = typeof body.booking_id === "string" ? body.booking_id.trim() : "";
    if (!UUID.test(bookingId)) return json(400, { error: "bad_request" });
    const lang: PassLanguage = PASS_LANGUAGES.includes(body.lang as PassLanguage)
      ? (body.lang as PassLanguage)
      : "ru";

    // The database decides whose booking it is: the function asks with the
    // caller's own session, never with the service role key.
    const res = await deps.fetch(`${deps.env("SUPABASE_URL")}/rest/v1/rpc/my_tour_tickets`, {
      method: "POST",
      headers: {
        apikey: deps.env("SUPABASE_ANON_KEY"),
        authorization,
        "content-type": "application/json",
      },
      body: JSON.stringify({ p_lang: lang, p_booking_id: bookingId }),
    });
    if (res.status === 401 || res.status === 403) return json(401, { error: "unauthorized" });
    if (!res.ok) {
      console.error(`wallet-pass: my_tour_tickets ${res.status} ${await res.text()}`);
      return json(502, { error: "unavailable" });
    }
    const tickets = (await res.json()) as Ticket[];
    const ticket = Array.isArray(tickets)
      ? tickets.find((t) => t.booking_id?.toLowerCase() === bookingId.toLowerCase())
      : undefined;
    // Not the caller's booking, not accepted, or no such booking: one answer.
    if (!ticket) return json(404, { error: "not_found" });

    const origin = deps.env("SITE_URL").replace(/\/+$/, "") || undefined;
    const pkpass = await buildPkpass(ticket, result.signer, now(), origin);
    return new Response(pkpass, {
      status: 200,
      headers: {
        ...CORS,
        "content-type": "application/vnd.apple.pkpass",
        "content-disposition": `attachment; filename="tourricon-${ticket.reference}.pkpass"`,
        "cache-control": "no-store",
      },
    });
  };
}

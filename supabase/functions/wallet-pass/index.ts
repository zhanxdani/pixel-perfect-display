// Edge Function wallet-pass: the Apple Wallet ticket of a confirmed booking
// (docs/ios-wallet.md; docs/ios-native-plan.md, step 6). A pass must be signed
// with the Pass Type ID certificate, and the certificate's key cannot live in
// an app: it lives here, as a secret.
//
//   GET  /wallet-pass/status   anyone: {configured: true, expires_at} or
//                              {configured: false, reason}. The app hides
//                              «Билет в Wallet» while it is not configured.
//   POST /wallet-pass          the app, with the traveller's session:
//                              {booking_id, lang?} → the .pkpass
//                              (application/vnd.apple.pkpass).
//                              401 without a session, 404 when the booking is
//                              not the caller's or not accepted (the database
//                              decides: my_tour_tickets), 503 «not_configured»
//                              without the secrets.
//
// Secrets: WALLET_PASS_CERT (the Pass Type ID certificate, PEM) and
// WALLET_PASS_KEY (its private key, PEM, not encrypted). The pass type and the
// team are read from the certificate. Optional: WALLET_WWDR_CERT (Apple's
// intermediate when it is not G4), WALLET_PASS_TYPE_ID, WALLET_TEAM_ID, SITE_URL.
// SUPABASE_URL and SUPABASE_ANON_KEY are provided by Supabase. Nothing is sent
// to Apple: Wallet checks the signature on the phone.

import { walletPassHandler } from "./handler.ts";

// The Deno global, typed here so the file needs no Deno type definitions.
const deno = (
  globalThis as unknown as {
    Deno: {
      env: { get(name: string): string | undefined };
      serve(handler: (req: Request) => Response | Promise<Response>): void;
    };
  }
).Deno;

deno.serve(walletPassHandler({ env: (name) => deno.env.get(name) ?? "", fetch }));

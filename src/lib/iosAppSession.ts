/*
 * One account in the iOS app and in the site's pages inside it
 * (docs/ios-app.md, «Одна сессия»; ios/Tourricon/Core/Web/WebSessionBridge.swift).
 *
 * The app keeps the session and is the only one that renews it. Two clients
 * renewing one session would sooner or later send a refresh token the other
 * has already spent, and Supabase Auth would end the session for both. So in
 * the app:
 *
 * - the request that renews the session never leaves the page: the app is
 *   asked for a fresh access token instead («sessionRefresh»). The refresh
 *   token stays in the app; the page holds a placeholder in its place;
 * - the page tells the app which session it holds when it loads and when
 *   that changes («sessionSync»). The app answers: keep it, take mine, or
 *   drop it. A sign-in made on the page (Telegram, WhatsApp, the form) is how
 *   the app gets its session;
 * - «Выйти» on the page tells the app («signedOut»); the app's own sign-in
 *   and sign-out reach the page as the event «tourricon:session».
 */
import type { Session, SupabaseClient } from "@supabase/supabase-js";
import { askApp } from "@/lib/iosApp";

/** What the app gives a page: Supabase Auth's token answer without the user. */
type AppSession = {
  access_token: string;
  refresh_token: string;
  token_type: string;
  expires_at: number;
  expires_in: number;
};

type SyncAnswer =
  { status: "same" | "adopted" | "signedOut" | "later" } | { status: "use"; session: AppSession };

/** The app signed in or out: the page asks again who is signed in. */
const SESSION_EVENT = "tourricon:session";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

/** The id of the session an access token belongs to (its session_id claim). */
function sessionId(session: Pick<Session, "access_token"> | null): string | null {
  try {
    const payload = session?.access_token.split(".")[1];
    if (!payload) return null;
    const text = atob(payload.replace(/-/g, "+").replace(/_/g, "/"));
    const id = (JSON.parse(text) as { session_id?: unknown }).session_id;
    return typeof id === "string" ? id : null;
  } catch {
    return null;
  }
}

/**
 * The Supabase client's fetch inside the app: everything goes to the server
 * as usual, except the renewal of the session, which the app answers.
 */
export function appSessionFetch(inner: typeof fetch): typeof fetch {
  return async (input, init) => {
    const address =
      typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(address);
    const renewal =
      url.pathname.endsWith("/auth/v1/token") &&
      url.searchParams.get("grant_type") === "refresh_token";
    if (!renewal) return inner(input, init);

    let session: AppSession | null;
    try {
      session = await askApp<AppSession | null>({ type: "sessionRefresh" });
    } catch {
      // The app has no network to renew it: the client tries again later.
      throw new TypeError("Failed to fetch");
    }
    // Nobody is signed in in the app: the page's session is over.
    if (!session) {
      return json(400, {
        code: 400,
        error_code: "refresh_token_not_found",
        msg: "Invalid Refresh Token: Refresh Token Not Found",
      });
    }
    const user = await inner(`${url.origin}/auth/v1/user`, {
      headers: { Authorization: `Bearer ${session.access_token}` },
    });
    if (!user.ok) return user;
    return json(200, { ...session, user: (await user.json()) as unknown });
  };
}

/** Keeps the page's session the same as the app's. Called once, with the client. */
export function startAppSession(client: SupabaseClient) {
  /** The session the page and the app last agreed on. */
  let agreed: string | null = null;
  /** A change the app asked for is not reported back to it. */
  let fromApp = false;
  let running = false;
  let again = false;

  const sync = async () => {
    if (running) {
      again = true;
      return;
    }
    running = true;
    try {
      do {
        again = false;
        const mine = (await client.auth.getSession()).data.session;
        let answer: SyncAnswer;
        try {
          answer = await askApp<SyncAnswer>({
            type: "sessionSync",
            ...(mine ? { access_token: mine.access_token, refresh_token: mine.refresh_token } : {}),
          });
        } catch {
          return;
        }
        if (answer.status === "later") return;
        fromApp = true;
        try {
          if (answer.status === "use") {
            await client.auth.setSession({
              access_token: answer.session.access_token,
              refresh_token: answer.session.refresh_token,
            });
          } else if (answer.status === "signedOut") {
            await client.auth.signOut({ scope: "local" });
          }
        } finally {
          fromApp = false;
        }
        agreed = sessionId((await client.auth.getSession()).data.session);
      } while (again);
    } finally {
      running = false;
    }
  };

  // Supabase calls this while it holds its lock: nothing of the client is
  // awaited here, the work starts after it.
  client.auth.onAuthStateChange((event, session) => {
    if (fromApp) return;
    if (event === "SIGNED_OUT") {
      // «Выйти» on the page: the app signs out of the same session.
      const was = agreed;
      agreed = null;
      if (was) void askApp({ type: "signedOut", session_id: was }).catch(() => {});
      return;
    }
    // A sign-in on the page (the event also comes for a session read from
    // storage: then the app already knows it and answers «same»).
    if (event === "SIGNED_IN" && sessionId(session) !== agreed) setTimeout(() => void sync(), 0);
  });
  window.addEventListener(SESSION_EVENT, () => void sync());
  void sync();
}

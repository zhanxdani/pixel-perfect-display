import type { Session } from "@supabase/supabase-js";
import { useSyncExternalStore } from "react";
import { supabase } from "@/integrations/supabase/client";

/*
 * The site inside Telegram as a Mini App (docs/telegram-mini-app.md).
 *
 * Telegram opens the page with its launch data in the URL fragment
 * (#tgWebAppData=…&tgWebAppVersion=…). This module, as soon as the app code
 * runs:
 *   - keeps the launch data for the session and takes it out of the address
 *     (it signs the person in for a day, so it must not reach analytics);
 *   - loads Telegram's own script — only here, never for the ordinary site —
 *     and sets the app up: ready, full height, the site's colours, no
 *     swipe-down-to-close while a page scrolls;
 *   - signs the person in with the launch data (telegram-auth/miniapp):
 *     AuthProvider waits for it, so a page that needs an account does not
 *     send its owner to the login page first.
 * Everything else here is a small wrapper the interface calls: the back
 * button, haptics, links, «let the bot write».
 */

/* ---------------- Telegram's script, the part the site uses ---------------- */

type Haptics = {
  impactOccurred: (style: "light" | "medium" | "heavy" | "rigid" | "soft") => void;
  notificationOccurred: (type: "error" | "success" | "warning") => void;
  selectionChanged: () => void;
};

type WebApp = {
  initData: string;
  version: string;
  platform: string;
  isVersionAtLeast: (version: string) => boolean;
  ready: () => void;
  expand: () => void;
  setHeaderColor?: (color: string) => void;
  setBackgroundColor?: (color: string) => void;
  setBottomBarColor?: (color: string) => void;
  disableVerticalSwipes?: () => void;
  openLink?: (url: string) => void;
  openTelegramLink?: (url: string) => void;
  requestWriteAccess?: (callback?: (allowed: boolean) => void) => void;
  BackButton?: {
    show: () => void;
    hide: () => void;
    onClick: (handler: () => void) => void;
    offClick: (handler: () => void) => void;
  };
  HapticFeedback?: Haptics;
};

const SDK_URL = "https://telegram.org/js/telegram-web-app.js?65";
/** The page's one light look (docs/app-shell.md): Telegram's own bars match it. */
const APP_COLOR = "#FAFAF7";

const isBrowser = typeof window !== "undefined";
const webApp = (): WebApp | null =>
  (isBrowser && (window as unknown as { Telegram?: { WebApp?: WebApp } }).Telegram?.WebApp) || null;

/* ---------------- the launch ---------------- */

export type TelegramPerson = {
  id: number;
  firstName: string;
  username: string | null;
  /** «en», «ru», «ky»…: the language of the person's Telegram. */
  languageCode: string | null;
  /** The bot may write to the person (so it is connected without a step in the chat). */
  allowsWrite: boolean;
};

type Launch = {
  /** Telegram has just opened the app (not a reload or a later page of the same launch). */
  fresh: boolean;
  /** The signed launch data: what telegram-auth/miniapp checks. */
  initData: string;
  person: TelegramPerson | null;
  /** t.me/<bot>?startapp=<this>: a page to open (startParamPath). */
  startParam: string | null;
  platform: string | null;
  version: string | null;
};

const LAUNCH_KEY = "tourricon:tma-launch";
/** Telegram's script keeps the launch here itself; it is filled before the fragment goes. */
const SDK_PARAMS_KEY = "__telegram__initParams";

function storage(kind: "local" | "session"): Storage | null {
  try {
    return kind === "local" ? window.localStorage : window.sessionStorage;
  } catch {
    return null;
  }
}

function parseLaunch(fragment: string): Launch | null {
  const params = new URLSearchParams(fragment.replace(/^[^?]*\?/, ""));
  if (!params.has("tgWebAppVersion") && !params.has("tgWebAppData")) return null;
  const initData = params.get("tgWebAppData") ?? "";
  const data = new URLSearchParams(initData);
  let person: TelegramPerson | null = null;
  try {
    const u = JSON.parse(data.get("user") ?? "null") as {
      id?: unknown;
      first_name?: unknown;
      username?: unknown;
      language_code?: unknown;
      allows_write_to_pm?: unknown;
    } | null;
    if (u && typeof u.id === "number" && Number.isSafeInteger(u.id)) {
      person = {
        id: u.id,
        firstName: typeof u.first_name === "string" ? u.first_name : "",
        username: typeof u.username === "string" && u.username ? u.username : null,
        languageCode: typeof u.language_code === "string" ? u.language_code : null,
        allowsWrite: u.allows_write_to_pm === true,
      };
    }
  } catch {
    // Not JSON: no person, the app still opens.
  }
  return {
    fresh: false,
    initData,
    person,
    startParam: params.get("tgWebAppStartParam") || data.get("start_param") || null,
    platform: params.get("tgWebAppPlatform"),
    version: params.get("tgWebAppVersion"),
  };
}

/**
 * The launch of this tab: from the fragment the first time (then kept for the
 * session, so a reload or a full-page navigation stays in the app), from the
 * session afterwards.
 */
function readLaunch(): Launch | null {
  if (!isBrowser) return null;
  const session = storage("session");
  const fragment = window.location.hash.replace(/^#/, "");
  const fresh = fragment ? parseLaunch(fragment) : null;
  if (fresh) {
    session?.setItem(LAUNCH_KEY, fragment);
    // Telegram's script reads the fragment when it arrives, later than this:
    // what it would have read goes where it looks next.
    try {
      const stored = JSON.parse(session?.getItem(SDK_PARAMS_KEY) ?? "null") as Record<
        string,
        string
      > | null;
      const now = Object.fromEntries(new URLSearchParams(fragment.replace(/^[^?]*\?/, "")));
      session?.setItem(SDK_PARAMS_KEY, JSON.stringify({ ...(stored ?? {}), ...now }));
    } catch {
      // The script then knows less (an old version's features only); the app works.
    }
    try {
      window.history.replaceState(
        window.history.state,
        "",
        window.location.pathname + window.location.search,
      );
    } catch {
      // The address keeps the fragment.
    }
    return { ...fresh, fresh: true };
  }
  const kept = session?.getItem(LAUNCH_KEY);
  return kept ? parseLaunch(kept) : null;
}

const launch = readLaunch();

/** The page is open inside Telegram as its Mini App. False on the server and in a browser. */
export const isMiniApp = () => launch !== null;
export const miniAppPerson = () => launch?.person ?? null;
export const miniAppInitData = () => launch?.initData || null;

/* ---------------- the state the interface reads ---------------- */

export type MiniAppState = {
  /** Inside Telegram. */
  active: boolean;
  /** Telegram's script is there: the back button and the rest answer. */
  ready: boolean;
  person: TelegramPerson | null;
  /** This Telegram has no account yet: the welcome sheet offers one tap. */
  isNew: boolean;
};

const SERVER_STATE: MiniAppState = { active: false, ready: false, person: null, isNew: false };
let state: MiniAppState = launch
  ? { active: true, ready: false, person: launch.person, isNew: false }
  : SERVER_STATE;
const listeners = new Set<() => void>();

function setState(patch: Partial<MiniAppState>) {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}

/** Inactive on the server and while hydrating, so the first render matches the server's. */
export function useMiniApp(): MiniAppState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
    () => SERVER_STATE,
  );
}

/* ---------------- Telegram's script ---------------- */

/** A call into Telegram's script that an older Telegram may not have: never throws. */
function attempt(run: (app: WebApp) => void): boolean {
  const app = webApp();
  if (!app) return false;
  try {
    run(app);
    return true;
  } catch {
    return false;
  }
}

function setUp() {
  attempt((app) => app.ready());
  attempt((app) => app.expand());
  attempt((app) => app.setHeaderColor?.(APP_COLOR));
  attempt((app) => app.setBackgroundColor?.(APP_COLOR));
  attempt((app) => app.setBottomBarColor?.(APP_COLOR));
  // A page scrolled to its top and pulled down must not close the app.
  attempt((app) => app.disableVerticalSwipes?.());
  setState({ ready: true });
}

let sdk: Promise<boolean> | null = null;
function loadSdk(): Promise<boolean> {
  sdk ??= new Promise<boolean>((resolve) => {
    if (webApp()) return resolve(true);
    const script = document.createElement("script");
    script.src = SDK_URL;
    script.async = true;
    script.onload = () => resolve(!!webApp());
    script.onerror = () => resolve(false);
    document.head.appendChild(script);
    // telegram.org out of reach: the site still works, as a plain page in Telegram's window.
    window.setTimeout(() => resolve(!!webApp()), 8000);
  });
  return sdk;
}

if (launch) {
  document.documentElement.classList.add("is-telegram");
  void loadSdk().then((ok) => {
    if (ok) setUp();
  });
}

/* ---------------- what the interface calls ---------------- */

/** A tick under the finger. False where Telegram cannot do it (the caller may vibrate itself). */
export function miniAppHaptic(kind: "selection" | "light" | "success" | "error"): boolean {
  if (!launch) return false;
  return attempt((app) => {
    const h = app.HapticFeedback;
    if (!h) throw new Error("no haptics");
    if (kind === "selection") h.selectionChanged();
    else if (kind === "light") h.impactOccurred("light");
    else h.notificationOccurred(kind);
  });
}

/**
 * Opens an address outside the app: a t.me link in Telegram itself, anything
 * else in the phone's browser. False when not in Telegram or Telegram cannot:
 * the caller opens it the ordinary way.
 */
export function miniAppOpenLink(url: string): boolean {
  if (!launch) return false;
  let target: URL;
  try {
    target = new URL(url, window.location.href);
  } catch {
    return false;
  }
  if (target.protocol !== "https:" && target.protocol !== "http:") return false;
  if (/^(t|telegram)\.me$/i.test(target.hostname)) {
    return attempt((app) => {
      if (!app.openTelegramLink) throw new Error("unsupported");
      app.openTelegramLink(target.href);
    });
  }
  return attempt((app) => {
    if (!app.openLink) throw new Error("unsupported");
    app.openLink(target.href);
  });
}

/** Telegram's own «Назад» in the app's top bar. Returns the way to take it away. */
export function miniAppBackButton(onBack: () => void): () => void {
  const shown = attempt((app) => {
    if (!app.BackButton) throw new Error("unsupported");
    app.BackButton.onClick(onBack);
    app.BackButton.show();
  });
  return () => {
    if (!shown) return;
    attempt((app) => {
      app.BackButton?.offClick(onBack);
      app.BackButton?.hide();
    });
  };
}

/**
 * «Разрешить боту писать вам?» — Telegram's own question. True when the
 * person agreed (the bot then gets write_access_allowed and connects the
 * chat, telegram-webhook); false when they did not or Telegram is too old.
 */
export function miniAppRequestWriteAccess(): Promise<boolean> {
  return new Promise((resolve) => {
    const asked = attempt((app) => {
      if (!app.requestWriteAccess) throw new Error("unsupported");
      app.requestWriteAccess((allowed) => resolve(allowed === true));
    });
    if (!asked) resolve(false);
  });
}

/* ---------------- where the launch leads ---------------- */

/**
 * The page a start parameter names (letters, digits, «_» and «-» only, so a
 * path is spelled with a prefix): tour_<slug>, contest_<slug>, org_<slug>,
 * partner_<slug>; «en_» or «ky_» in front for that language's page.
 */
export function startParamPath(param: string | null | undefined): string | null {
  if (!param) return null;
  const m = /^(?:(en|ky)_)?(tour|contest|org|partner)_([a-z0-9][a-z0-9-]{0,99})$/.exec(param);
  if (!m) return null;
  const sections = { tour: "tours", contest: "contests", org: "organizers", partner: "partners" };
  const section = sections[m[2] as keyof typeof sections];
  return `${m[1] ? `/${m[1]}` : ""}/${section}/${m[3]}`;
}

/** The language the person read the app in last (TelegramMiniApp keeps it). */
export const MINI_APP_LANG_KEY = "tourricon:tma-lang";

/**
 * Telegram opens one address for everybody — the Russian home page (the
 * menu button, t.me/<bot>?startapp=…). Where this launch should be instead:
 * the page of its start parameter, or the home page in the person's language
 * (the one they used here last; the first time, their Telegram's).
 */
function entryPath(): string | null {
  if (!launch?.fresh || window.location.pathname !== "/") return null;
  const start = startParamPath(launch.startParam);
  if (start) return start;
  const stored = storage("local")?.getItem(MINI_APP_LANG_KEY);
  const telegram = launch.person?.languageCode?.slice(0, 2).toLowerCase();
  const lang = stored === "ru" || stored === "en" || stored === "ky" ? stored : telegram;
  return lang === "en" || lang === "ky" ? `/${lang}` : null;
}

let entry = isBrowser ? entryPath() : null;

/**
 * The page this launch goes to from the one Telegram opened, or null. The
 * home page takes the app there once it is alive (useMiniAppEntry). Not a new
 * page load: WebKit — every iPhone — drops a load that is under way while the
 * app starts on the page being left, and the launch stayed in Russian.
 */
export const miniAppEntry = () => entry;

/** The same, once: coming back to the home page later goes nowhere. */
export function miniAppTakeEntry(): string | null {
  const to = entry;
  entry = null;
  return to;
}

/** This page is the one Telegram opened the app on: its language is Telegram's choice, not the person's. */
export const miniAppFreshLaunch = () => launch?.fresh === true;

/* ---------------- signing in ---------------- */

export type MiniAppAuth =
  | { status: "token"; tokenHash: string; role: "tourist" | "organizer"; first: boolean }
  | { status: "linked" }
  /** touch: nothing was changed (another pair exists). */
  | { status: "skipped" }
  | { status: "new" }
  | { status: "error"; code: string };

/**
 * telegram-auth/miniapp with this launch's data.
 *   login   the account of this Telegram; `create` makes one when there is none
 *           (without it the answer is «new»);
 *   link    this Telegram joins the signed-in account;
 *   touch   the same, quietly: only when nothing has to be replaced.
 */
export async function miniAppAuth({
  mode = "login",
  create = false,
  role = "tourist",
  lang = "ru",
}: {
  mode?: "login" | "link" | "touch";
  create?: boolean;
  role?: "tourist" | "organizer";
  lang?: string;
} = {}): Promise<MiniAppAuth> {
  const initData = miniAppInitData();
  if (!initData) return { status: "error", code: "init_data" };
  const { data, error } = await supabase.functions.invoke<{
    token_hash?: string;
    role?: string;
    first?: boolean;
    linked?: boolean;
    status?: string;
  }>("telegram-auth/miniapp", {
    body: { init_data: initData, mode, create, intent: { mode: role, lang } },
  });
  if (error || !data) {
    let code = "failed";
    const ctx = (error as { context?: Response } | null)?.context;
    try {
      const body = (await ctx?.clone().json()) as { error?: unknown } | undefined;
      if (typeof body?.error === "string") code = body.error;
    } catch {
      // No body: «failed».
    }
    return { status: "error", code };
  }
  if (data.status === "new") return { status: "new" };
  if (data.linked !== undefined) return { status: data.linked ? "linked" : "skipped" };
  if (!data.token_hash) return { status: "error", code: "failed" };
  return {
    status: "token",
    tokenHash: data.token_hash,
    role: data.role === "organizer" ? "organizer" : "tourist",
    first: data.first === true,
  };
}

/** Whose session this browser keeps: one phone may hold several Telegram accounts. */
const OWNER_KEY = "tourricon:tma-user";
/** The person pressed «Выйти» in the app: no signing back in by itself. */
const SIGNED_OUT_KEY = "tourricon:tma-signed-out";

/** A session appeared in the app (any way in): it is this Telegram's from now on. */
export function miniAppRememberOwner() {
  const id = launch?.person?.id;
  if (!id) return;
  const local = storage("local");
  local?.setItem(OWNER_KEY, String(id));
  local?.removeItem(SIGNED_OUT_KEY);
}

/** «Выйти» inside the app. */
export function miniAppMarkSignedOut() {
  const id = launch?.person?.id;
  if (!id) return;
  const local = storage("local");
  local?.setItem(SIGNED_OUT_KEY, String(id));
  local?.removeItem(OWNER_KEY);
}

/**
 * The session the app starts with (AuthProvider waits for it, a few seconds
 * at most):
 *   - a kept session of another Telegram account on this phone is dropped;
 *   - with no session, this Telegram's account signs in by itself — unless
 *     the person signed out here, or has no account yet (then `isNew`).
 * Outside Telegram it returns what it was given.
 */
export async function miniAppSession(current: Session | null): Promise<Session | null> {
  const person = launch?.person;
  if (!launch || !person || !launch.initData) return current;
  const local = storage("local");
  const id = String(person.id);
  let session = current;
  const owner = local?.getItem(OWNER_KEY);
  if (session && owner && owner !== id) {
    await supabase.auth.signOut({ scope: "local" }).catch(() => null);
    session = null;
  }
  if (session) {
    miniAppRememberOwner();
    return session;
  }
  if (local?.getItem(SIGNED_OUT_KEY) === id) return null;

  const signIn = async (): Promise<Session | null> => {
    const r = await miniAppAuth();
    if (r.status === "new") setState({ isNew: true });
    if (r.status !== "token") return null;
    const { data, error } = await supabase.auth.verifyOtp({
      type: "magiclink",
      token_hash: r.tokenHash,
    });
    if (error || !data.session) return null;
    miniAppRememberOwner();
    return data.session;
  };
  const timeout = new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 7000));
  return Promise.race([signIn().catch(() => null), timeout]);
}

/** The welcome sheet's «Продолжить»: an account for this Telegram, signed in on the spot. */
export async function miniAppContinue(lang: string): Promise<"ok" | "failed"> {
  const r = await miniAppAuth({ create: true, lang });
  if (r.status !== "token") return "failed";
  const { error } = await supabase.auth.verifyOtp({ type: "magiclink", token_hash: r.tokenHash });
  if (error) return "failed";
  miniAppRememberOwner();
  setState({ isNew: false });
  return "ok";
}

/** The launch for analytics: where Telegram runs, never who. */
export const miniAppInfo = () =>
  launch
    ? { platform: launch.platform, version: launch.version, start_param: launch.startParam }
    : null;

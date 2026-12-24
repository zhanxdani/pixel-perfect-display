import { readFileSync } from "node:fs";
import { devices, expect, test, type Page } from "@playwright/test";
import {
  APP_URL,
  GOOGLE_DIRECT,
  IPHONE_APP,
  IPHONE_WEB_VIEW,
  PASSWORD,
  SUPABASE_URL,
  goodsLinks,
  newTraveller,
  open,
  setGoogleAccount,
  signIn,
  sql,
  uniqueEmail,
  watchGoogleSignIn,
} from "./support/helpers";

// The iOS app (docs/ios-app.md): the site's side of it. The app shows the
// site's pages in web views that name the app in the user agent; here a phone
// browser with that user agent stands in for it, and a stand-in for the app's
// message handler answers what the app would. The app itself (ios/) is built
// and run in Xcode: nothing here checks its Swift code.

const { defaultBrowserType: _browser, ...iphone } = devices["iPhone 15"];
// The app with its own tabs.
const APP_USER_AGENT = IPHONE_APP.userAgent;
// The first shell: the site alone, with the site's own tab bar.
const SHELL_USER_AGENT = `${IPHONE_WEB_VIEW} TourriconApp/1.0.0`;
// What a page holds in place of the app's refresh token (WebSessionBridge.swift).
const REFRESH_PLACEHOLDER = "tourricon-ios-app";

type Captured = [event: string, props: Record<string, unknown> | undefined][];

/** Analytics events with their properties, kept across the pages of the tab. */
async function captureAnalytics(page: Page) {
  await page.addInitScript(() => {
    (window as unknown as { posthog: unknown }).posthog = {
      capture: (event: string, props: unknown) => {
        const list = JSON.parse(sessionStorage.getItem("__events") ?? "[]") as unknown[];
        sessionStorage.setItem("__events", JSON.stringify([...list, [event, props]]));
      },
    };
  });
}
const events = (page: Page) =>
  page.evaluate(() => JSON.parse(sessionStorage.getItem("__events") ?? "[]") as Captured);

type Tokens = { access_token: string; refresh_token: string };
type AppState = { session: Tokens | null; back: boolean; offline: boolean };
type Message = { type: string; url: string; session_id?: string };

/**
 * The app's side of the bridge (ios/Tourricon/Core/Web/WebModel.swift,
 * SessionStore.sync): keeps what the pages ask, and answers as the app does
 * with the session it holds. Its state lives through the pages of the tab.
 */
async function standInForApp(page: Page, start: Partial<AppState> = {}) {
  await page.addInitScript(
    ({ start, placeholder }) => {
      const read = <T>(key: string, empty: T) =>
        JSON.parse(sessionStorage.getItem(key) ?? JSON.stringify(empty)) as T;
      const write = (key: string, value: unknown) =>
        sessionStorage.setItem(key, JSON.stringify(value));
      if (!sessionStorage.getItem("__appState")) {
        write("__appState", { session: null, back: false, offline: false, ...start });
      }
      const claims = (token: string) =>
        JSON.parse(atob(token.split(".")[1]!.replace(/-/g, "+").replace(/_/g, "/"))) as {
          session_id: string;
          exp: number;
        };
      const forPage = (s: { access_token: string }) => {
        const { exp } = claims(s.access_token);
        return {
          access_token: s.access_token,
          refresh_token: placeholder,
          token_type: "bearer",
          expires_at: exp,
          expires_in: exp - Math.floor(Date.now() / 1000),
        };
      };
      type State = {
        session: { access_token: string; refresh_token: string } | null;
        back: boolean;
        offline: boolean;
      };
      const answer = (m: Record<string, string | undefined>) => {
        const app = read<State>("__appState", { session: null, back: false, offline: false });
        const mine = app.session ? claims(app.session.access_token).session_id : null;
        switch (m["type"]) {
          case "sessionSync": {
            const theirs = m["access_token"] ? claims(m["access_token"]).session_id : null;
            if (app.session) {
              return theirs === mine
                ? { status: "same" }
                : { status: "use", session: forPage(app.session) };
            }
            if (!m["access_token"]) return { status: "same" };
            if (m["refresh_token"] === placeholder) return { status: "signedOut" };
            write("__appState", {
              ...app,
              session: { access_token: m["access_token"], refresh_token: m["refresh_token"] },
            });
            return { status: "adopted" };
          }
          case "sessionRefresh":
            if (app.offline) throw new Error("offline");
            return app.session ? forPage(app.session) : null;
          case "signedOut":
            if (mine && mine === m["session_id"]) write("__appState", { ...app, session: null });
            return null;
          case "back":
            return app.back;
          default:
            return null;
        }
      };
      (window as unknown as { webkit: unknown }).webkit = {
        messageHandlers: {
          tourricon: {
            // Like WKScriptMessageHandlerWithReply: the answer comes as a promise.
            postMessage: async (message: Record<string, string | undefined>) => {
              write("__app", [...read<unknown[]>("__app", []), message]);
              return answer(message);
            },
          },
        },
      };
    },
    { start, placeholder: REFRESH_PLACEHOLDER },
  );
}
/** What the pages asked the app, of one kind or all. */
const asked = (page: Page, type?: string) =>
  page.evaluate(
    (type) =>
      (JSON.parse(sessionStorage.getItem("__app") ?? "[]") as Message[]).filter(
        (m) => !type || m.type === type,
      ),
    type,
  );
const appState = (page: Page) =>
  page.evaluate(() => JSON.parse(sessionStorage.getItem("__appState") ?? "null") as AppState);
/** The app's own doing (a sign-in, a sign-out in «Профиль»): the pages are told. */
async function appChanges(page: Page, change: Partial<AppState>) {
  await page.evaluate((change) => {
    const app = JSON.parse(sessionStorage.getItem("__appState")!) as AppState;
    sessionStorage.setItem("__appState", JSON.stringify({ ...app, ...change }));
    if ("session" in change) window.dispatchEvent(new Event("tourricon:session"));
  }, change);
}
/** The session the page keeps (supabase-js, in localStorage). */
const pageSession = (page: Page) =>
  page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => /^sb-.*-auth-token$/.test(k));
    return key ? (JSON.parse(localStorage.getItem(key)!) as Tokens & { expires_at: number }) : null;
  });
const sessionIdOf = (token: string) =>
  (JSON.parse(Buffer.from(token.split(".")[1]!, "base64url").toString()) as { session_id: string })
    .session_id;

/** A sign-in made by the app itself: email and password, straight to Supabase Auth. */
async function appSignIn(email: string): Promise<Tokens> {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  expect(res.status).toBe(200);
  return (await res.json()) as Tokens;
}
/** The app renews its session: the same session, a new pair of tokens. */
async function appRenews(session: Tokens): Promise<Tokens> {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ refresh_token: session.refresh_token }),
  });
  expect(res.status).toBe(200);
  return (await res.json()) as Tokens;
}
/** Renewals the page sent to Supabase Auth itself: inside the app there are none. */
function watchRenewals(page: Page) {
  const seen: string[] = [];
  page.on("request", (request) => {
    if (/\/auth\/v1\/token\?grant_type=refresh_token/.test(request.url())) seen.push(request.url());
  });
  return seen;
}

test("/.well-known/apple-app-site-association: the app's id for links and saved passwords", async ({
  request,
}) => {
  const res = await request.get(`${APP_URL}/.well-known/apple-app-site-association`, {
    maxRedirects: 0,
  });
  expect(res.status()).toBe(200);
  const file = JSON.parse(await res.text()) as {
    applinks: { details: { appIDs: string[]; components: Record<string, unknown>[] }[] };
    webcredentials: { apps: string[] };
  };
  // <Team ID>.<bundle id>. Until the owner writes the Team ID in, the file
  // carries the word TEAMID (docs/ios-app.md, «Ссылки»).
  const APP_ID = /^([A-Z0-9]{10}|TEAMID)\.com\.tourricon\.app$/;
  expect(file.applinks.details).toHaveLength(1);
  const [links] = file.applinks.details;
  expect(links!.appIDs).toHaveLength(1);
  expect(links!.appIDs[0]).toMatch(APP_ID);
  // Every page of the site opens in the app; the last rule is the one that says so.
  expect(links!.components.at(-1)).toEqual({ "/": "*" });
  expect(file.webcredentials.apps).toEqual(links!.appIDs);
  // The file has no extension: Cloudflare is told its type (public/_headers).
  const headers = readFileSync(new URL("../public/_headers", import.meta.url), "utf8");
  expect(headers).toMatch(
    /^\/\.well-known\/apple-app-site-association\n {2}Content-Type: application\/json$/m,
  );
});

test.describe("the site inside the iOS app", () => {
  test.use({ ...iphone, userAgent: APP_USER_AGENT });

  test("an installed app on every page: no install card, app_opened_standalone with source ios, nothing about the browser in «Настройки»", async ({
    page,
  }) => {
    const email = newTraveller(uniqueEmail("ios-app"), `ios_app_${Date.now() % 1e8}`, "Айгуль");
    // The install card is for an account of the first day or the third visit: both here.
    await page.addInitScript(() => localStorage.setItem("tourricon:visits", "5"));
    await captureAnalytics(page);
    await signIn(page, email);

    // A link opened in the app has no ?source=ios: the app is known by its user agent.
    await open(page, "/tours");
    await expect(page.locator("html")).toHaveClass(/is-standalone/);
    // The tabs are the app's own: the site draws none. Its header stays.
    await expect(page.getByRole("banner")).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Основная навигация" })).toHaveCount(0);
    await expect(page.getByRole("region", { name: /Установите Tourricon/ })).toHaveCount(0);
    const opened = (await events(page)).filter(([event]) => event === "app_opened_standalone");
    expect(opened).toHaveLength(1);
    expect(opened[0]![1]).toMatchObject({ source: "ios" });

    // The start address.
    await open(page, "/?source=ios");
    await expect(page.locator("html")).toHaveClass(/is-standalone/);
    await expect(page.getByRole("region", { name: /Установите Tourricon/ })).toHaveCount(0);
    // Once per session.
    expect((await events(page)).filter(([e]) => e === "app_opened_standalone")).toHaveLength(1);

    // «Настройки»: no «Установить на телефон», no browser notifications (the web
    // view has no Push API; the app's own are a later stage).
    sql(`update public.site_flags set audience = 'all' where key = 'web_push'`);
    try {
      await open(page, "/account/settings");
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(page.getByText("Язык")).toBeVisible();
      await expect(page.getByText("Установить на телефон")).toHaveCount(0);
      await expect(page.getByText("Уведомления на этом устройстве")).toHaveCount(0);
    } finally {
      sql(`update public.site_flags set audience = 'off', percent = null where key = 'web_push'`);
    }
  });

  test("nothing is sold in the iPhone app: no links to eSIM and the shop in the menu and the footer", async ({
    page,
    browser,
  }) => {
    const openMenu = async (on: Page) => {
      await open(on, "/about");
      await on.getByRole("button", { name: "Открыть меню" }).click();
      await expect(on.getByRole("banner").getByRole("link", { name: "О нас" })).toBeVisible();
    };
    // The same page in the phone's browser has them: the check is not of an empty menu.
    const context = await browser.newContext({ ...iphone });
    const site = await context.newPage();
    await openMenu(site);
    await expect(goodsLinks(site).filter({ visible: true })).not.toHaveCount(0);
    await context.close();

    await openMenu(page);
    await expect(page.locator("html")).toHaveClass(/is-iphone-app/);
    await expect(goodsLinks(page).filter({ visible: true })).toHaveCount(0);

    // Whatever stands around the address; a person or a tour with such a name is not the shop.
    const sells = ["/esim?to=TR", "/en/esim", "/shop#rent", "/ky/shop/sell", "/account/esim"];
    const others = ["/u/shopaholic", "/tours/shopping-in-osh", "/u/esim_kg", "/shop-cabinet"];
    await page.evaluate(
      (links) => {
        const list = document.createElement("p");
        for (const href of links)
          list.append(Object.assign(document.createElement("a"), { href, innerText: href }), " ");
        document.body.prepend(list);
      },
      [...sells, ...others],
    );
    const shown = page.locator("body > p:first-child > a").filter({ visible: true });
    await expect(shown).toHaveText(others);
  });

  test("«Войти через Google» asks the app for the system sign-in window; closing it says so; Google's answer signs in", async ({
    page,
  }) => {
    test.skip(!GOOGLE_DIRECT, "the app signs in only on the site's own /auth/google");
    const email = uniqueEmail("ios-google");
    await setGoogleAccount({ email, name: "Бакыт Гугл" });
    const google = watchGoogleSignIn(page);
    await standInForApp(page);

    await open(page, "/login?redirect=/tours");
    const button = page.getByRole("button", { name: "Войти через Google" });
    await button.click();

    // The page stays where it is: Google's address goes to the app, not to the web view.
    await expect.poll(() => asked(page, "googleSignIn")).toHaveLength(1);
    const [message] = await asked(page, "googleSignIn");
    expect(message!.type).toBe("googleSignIn");
    const address = new URL(message!.url);
    expect(address.pathname).toBe("/e2e/google/auth");
    expect(address.searchParams.get("response_type")).toBe("id_token");
    expect(address.searchParams.get("redirect_uri")).toBe(`${new URL(APP_URL).origin}/auth/google`);
    expect(address.searchParams.get("nonce")).toMatch(/^[0-9a-f]{64}$/);
    expect(google).toHaveLength(0);
    await expect(page).toHaveURL(/\/login\?redirect=/);
    await expect(button).toBeDisabled();

    // The person closed the window: the app says «cancelled».
    await page.evaluate(() =>
      window.dispatchEvent(new CustomEvent("tourricon:google-sign-in", { detail: "cancelled" })),
    );
    await expect(page.getByRole("alert")).toHaveText("Вход через Google отменён.");
    await expect(button).toBeEnabled();

    // Again, and this time Google answers: the app loads the address Google sent
    // the window to — the site's /auth/google with the ID token — in the web view.
    await button.click();
    await expect.poll(() => asked(page, "googleSignIn")).toHaveLength(2);
    const second = (await asked(page, "googleSignIn"))[1]!;
    const answer = await page.request.get(second.url, { maxRedirects: 0 });
    expect(answer.status()).toBe(302);
    const back = answer.headers()["location"]!;
    expect(new URL(back).pathname).toBe("/auth/google");
    await page.goto(back);

    await expect(page).toHaveURL(/\/tours$/);
    expect(sql(`select count(*) from auth.users where email = '${email}'`)).toBe("1");
    // The sign-in was made on a page: the app takes the session, refresh token and all.
    await expect.poll(async () => (await appState(page)).session?.refresh_token).toMatch(/^rt-/);
  });

  test("an app that cannot open the window: «Не удалось войти через Google», the page does not leave for the browser", async ({
    page,
  }) => {
    const google = watchGoogleSignIn(page);
    await open(page, "/login");
    await page.getByRole("button", { name: "Войти через Google" }).click();
    await expect(page.getByRole("alert")).toContainText("Не удалось войти через Google");
    await expect(page).toHaveURL(/\/login$/);
    expect(google).toHaveLength(0);
  });

  test("one account: a sign-in on a page becomes the app's session, and «Выйти» on a page signs the app out", async ({
    page,
  }) => {
    const email = newTraveller(uniqueEmail("ios-one"), `ios_one_${Date.now() % 1e8}`, "Нурлан");
    await standInForApp(page);
    await signIn(page, email);

    // The page told the app which session it has, and the app took it.
    await expect.poll(async () => (await appState(page)).session?.refresh_token).toMatch(/^rt-/);
    const taken = (await appState(page)).session!;
    const mine = (await pageSession(page))!;
    expect(sessionIdOf(taken.access_token)).toBe(sessionIdOf(mine.access_token));

    // The next page has the same session: the app answers «same», nothing changes.
    await open(page, "/account/settings");
    expect((await pageSession(page))!.access_token).toBe(mine.access_token);
    expect((await appState(page)).session).toEqual(taken);

    await page.getByRole("button", { name: "Выйти" }).click();
    await expect.poll(() => pageSession(page)).toBeNull();
    await expect.poll(async () => (await appState(page)).session).toBeNull();
    expect(await asked(page, "signedOut")).toEqual([
      { type: "signedOut", session_id: sessionIdOf(mine.access_token) },
    ]);
  });

  test("one account: the app's session signs the pages in, the app alone renews it, its sign-out signs the pages out", async ({
    page,
  }) => {
    const email = newTraveller(uniqueEmail("ios-app-own"), `ios_own_${Date.now() % 1e8}`, "Асель");
    const session = await appSignIn(email);
    const renewals = watchRenewals(page);
    await standInForApp(page, { session });

    // A page that asks for an account: the app's is there, no /login.
    await open(page, "/account/settings");
    await expect(page).toHaveURL(/\/account\/settings$/);
    await expect(page.getByRole("button", { name: "Выйти" })).toBeVisible();
    const given = (await pageSession(page))!;
    expect(given.access_token).toBe(session.access_token);
    // The refresh token stays in the app.
    expect(given.refresh_token).toBe(REFRESH_PLACEHOLDER);
    expect(JSON.stringify(await page.evaluate(() => ({ ...localStorage })))).not.toContain(
      session.refresh_token,
    );

    // The page's access token ran out. The app has renewed the session
    // meanwhile; the page asks the app, not Supabase Auth.
    const renewed = await appRenews(session);
    await page.evaluate(() => {
      const key = Object.keys(localStorage).find((k) => /^sb-.*-auth-token$/.test(k))!;
      const stored = JSON.parse(localStorage.getItem(key)!) as { expires_at: number };
      stored.expires_at = Math.floor(Date.now() / 1000) - 60;
      localStorage.setItem(key, JSON.stringify(stored));
      const app = JSON.parse(sessionStorage.getItem("__appState")!) as { offline: boolean };
      sessionStorage.setItem("__appState", JSON.stringify({ ...app, offline: true }));
    });
    // Without a network the app cannot answer: the page keeps its session and waits.
    await open(page, "/account/settings");
    await expect.poll(async () => (await asked(page, "sessionRefresh")).length).toBeGreaterThan(0);
    expect((await pageSession(page))!.refresh_token).toBe(REFRESH_PLACEHOLDER);

    await appChanges(page, { offline: false, session: renewed });
    await open(page, "/account/settings");
    await expect(page).toHaveURL(/\/account\/settings$/);
    await expect(page.getByRole("button", { name: "Выйти" })).toBeVisible();
    await expect
      .poll(async () => (await pageSession(page))?.expires_at ?? 0)
      .toBeGreaterThan(Date.now() / 1000);
    expect((await pageSession(page))!.refresh_token).toBe(REFRESH_PLACEHOLDER);
    expect(renewals).toEqual([]);

    // «Выйти» in the app's own «Профиль»: the open pages follow, and say
    // nothing back to the app.
    await appChanges(page, { session: null });
    await expect.poll(() => pageSession(page)).toBeNull();
    expect(await asked(page, "signedOut")).toEqual([]);

    // Another account signs in in the app: the pages are that account's.
    const other = newTraveller(uniqueEmail("ios-other"), `ios_oth_${Date.now() % 1e8}`, "Данияр");
    const second = await appSignIn(other);
    await appChanges(page, { session: second });
    await expect
      .poll(async () => (await pageSession(page))?.access_token)
      .toBe(second.access_token);
  });

  test("one account: a page left with a session the app no longer has is signed out", async ({
    page,
  }) => {
    const email = newTraveller(uniqueEmail("ios-left"), `ios_left_${Date.now() % 1e8}`, "Жибек");
    const session = await appSignIn(email);
    await standInForApp(page, { session });
    await open(page, "/account/settings");
    await expect(page.getByRole("button", { name: "Выйти" })).toBeVisible();

    // The app signed out while no page was listening (the web view was gone).
    await page.evaluate(() => {
      const app = JSON.parse(sessionStorage.getItem("__appState")!) as object;
      sessionStorage.setItem("__appState", JSON.stringify({ ...app, session: null }));
    });
    await open(page, "/tours");
    await expect.poll(() => pageSession(page)).toBeNull();
    // The app did not take the page's leftover as a sign-in.
    expect((await appState(page)).session).toBeNull();
  });

  test("«Назад» on a page opened as a screen of the app closes the screen; on a tab's own page it goes the site's way", async ({
    page,
  }) => {
    const email = newTraveller(uniqueEmail("ios-back"), `ios_back_${Date.now() % 1e8}`, "Эрмек");
    await standInForApp(page, { session: await appSignIn(email), back: true });

    // Opened by the app on top of a tab: no page of the site to go back to.
    await open(page, "/account/reviews");
    await page.getByRole("button", { name: "Назад" }).click();
    await expect.poll(() => asked(page, "back")).toHaveLength(1);
    // The app closes the screen; the page itself goes nowhere.
    await expect(page).toHaveURL(/\/account\/reviews$/);

    // The same page as a tab's own (the app closed nothing): to the page's tab.
    await appChanges(page, { back: false });
    await page.getByRole("button", { name: "Назад" }).click();
    await expect(page).toHaveURL(/\/account$/);

    // With a page of the site behind, «Назад» is the site's own: the app is not asked.
    await page.getByTestId("profile-hub").getByRole("link", { name: "Мои отзывы" }).click();
    await expect(page).toHaveURL(/\/account\/reviews$/);
    await page.getByRole("button", { name: "Назад" }).click();
    await expect(page).toHaveURL(/\/account$/);
    expect(await asked(page, "back")).toHaveLength(2);
  });
});

test.describe("the site inside the first shell of the iOS app (no tabs of its own)", () => {
  test.use({ ...iphone, userAgent: SHELL_USER_AGENT });

  test("the site's own tab bar stays, and the session is the page's own", async ({ page }) => {
    const email = newTraveller(uniqueEmail("ios-shell"), `ios_sh_${Date.now() % 1e8}`, "Айбек");
    await standInForApp(page);
    await signIn(page, email);
    await open(page, "/tours");
    await expect(page.locator("html")).toHaveClass(/is-standalone/);
    await expect(page.getByRole("navigation", { name: "Основная навигация" })).toBeVisible();
    expect((await pageSession(page))!.refresh_token).toMatch(/^rt-/);
    expect(await asked(page)).toEqual([]);
  });
});

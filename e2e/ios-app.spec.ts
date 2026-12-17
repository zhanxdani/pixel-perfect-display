import { readFileSync } from "node:fs";
import { devices, expect, test, type Page } from "@playwright/test";
import {
  APP_URL,
  GOOGLE_DIRECT,
  newTraveller,
  open,
  setGoogleAccount,
  signIn,
  sql,
  uniqueEmail,
  watchGoogleSignIn,
} from "./support/helpers";

// The iOS app (docs/ios-app.md): the site's side of it. The app is the site in
// a web view that names itself in the user agent; here a phone browser with
// that user agent stands in for it, and a stand-in for the app's message
// handler answers what the app would. The app itself (ios/) is built and run
// in Xcode: nothing here checks its Swift code.

const { defaultBrowserType: _browser, ...iphone } = devices["iPhone 15"];
// What WKWebView sends with the app's name added (ios/Tourricon/AppConfig.swift).
const APP_USER_AGENT =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 " +
  "(KHTML, like Gecko) Mobile/15E148 TourriconApp/1.0.0";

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

/** The app's message handler: keeps what the site asks the app for. */
async function standInForApp(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __app: unknown[]; webkit: unknown };
    w.__app = [];
    w.webkit = {
      messageHandlers: { tourricon: { postMessage: (message: unknown) => w.__app.push(message) } },
    };
  });
}
const asked = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { __app: { type: string; url: string }[] }).__app ?? [],
  );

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
    await expect(page.getByRole("navigation", { name: "Основная навигация" })).toBeVisible();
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
    await expect.poll(() => asked(page)).toHaveLength(1);
    const [message] = await asked(page);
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
    await expect.poll(() => asked(page)).toHaveLength(2);
    const second = (await asked(page))[1]!;
    const answer = await page.request.get(second.url, { maxRedirects: 0 });
    expect(answer.status()).toBe(302);
    const back = answer.headers()["location"]!;
    expect(new URL(back).pathname).toBe("/auth/google");
    await page.goto(back);

    await expect(page).toHaveURL(/\/tours$/);
    await expect(page.getByRole("navigation", { name: "Основная навигация" })).toBeVisible();
    expect(sql(`select count(*) from auth.users where email = '${email}'`)).toBe("1");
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
});

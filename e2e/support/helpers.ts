import { execFileSync } from "node:child_process";
import { expect, type Page } from "@playwright/test";

export const APP_URL = process.env["E2E_APP_URL"] ?? "http://127.0.0.1:5188";
export const SUPABASE_URL = process.env["E2E_SUPABASE_URL"] ?? "http://127.0.0.1:54321";
export const PASSWORD = "password123";

/** Runs SQL on the e2e database as the owner (bypasses RLS) and returns the text output. */
export function sql(query: string): string {
  const url = process.env["E2E_DATABASE_URL"];
  if (!url) throw new Error("E2E_DATABASE_URL is not set (run the tests through e2e/run.sh)");
  return execFileSync("psql", [url, "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-c", query], {
    encoding: "utf8",
  }).trim();
}

export const uniqueEmail = (prefix: string) =>
  `${prefix}-${Date.now()}-${Math.floor(Math.random() * 1e4)}@e2e.kg`;

/** The page is loaded and hydrated (the dev server compiles routes on first visit). */
export async function open(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
}

export async function signIn(page: Page, email: string, password = PASSWORD) {
  await open(page, "/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Пароль", { exact: true }).fill(password);
  await page.locator("form button[type=submit]").click();
  await expect(page).not.toHaveURL(/\/login/);
  await page.waitForLoadState("networkidle");
}

export async function signOut(page: Page) {
  await page.evaluate(() => {
    for (const k of Object.keys(localStorage)) if (k.startsWith("sb-")) localStorage.removeItem(k);
  });
}

/** Opens the link from the confirmation email. */
export async function confirmEmail(page: Page, email: string, redirectPath = "/login") {
  const url = new URL("/e2e/confirm", SUPABASE_URL);
  url.searchParams.set("email", email);
  url.searchParams.set("redirect_to", `${APP_URL}${redirectPath}`);
  await page.goto(url.toString());
  await page.waitForLoadState("networkidle");
}

/** Calls a database function with the signed-in user's session from the browser. */
export async function rpcFromPage(page: Page, fn: string, args: Record<string, unknown>) {
  return page.evaluate(
    async ({ base, fn, args }) => {
      const key = Object.keys(localStorage).find(
        (k) => k.startsWith("sb-") && k.endsWith("-auth-token"),
      );
      const token = key
        ? (JSON.parse(localStorage.getItem(key)!) as { access_token: string }).access_token
        : "";
      const res = await fetch(`${base}/rest/v1/rpc/${fn}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          apikey: "e2e",
          authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(args),
      });
      return {
        status: res.status,
        body: (await res.json().catch(() => null)) as Record<string, unknown> | null,
      };
    },
    { base: SUPABASE_URL, fn, args },
  );
}

/** Calls a database function as another user, outside the browser. */
export async function rpcAs(email: string, fn: string, args: Record<string, unknown>) {
  const login = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  const { access_token } = (await login.json()) as { access_token: string };
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${access_token}` },
    body: JSON.stringify(args),
  });
  return { status: res.status, body: (await res.json().catch(() => null)) as unknown };
}

/** Fills and sends the booking form on a tour page. */
export async function sendBooking(page: Page, { name, phone }: { name: string; phone: string }) {
  await page.getByRole("button", { name: "Оставить заявку" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Имя").fill(name);
  await dialog.getByLabel("Телефон").fill(phone);
  await dialog.locator("#bk-date").click();
  // The first day that can be picked (tomorrow or later).
  await page
    .locator("[data-radix-popper-content-wrapper] button:not([disabled])")
    .filter({ hasText: /^\d{1,2}$/ })
    .first()
    .click();
  await dialog.getByRole("button", { name: "Отправить заявку" }).click();
  await expect(dialog.getByText("Заявка отправлена!")).toBeVisible();
}

/** Who «signs in with Google» next in the local stand-in (`cancel: true` — the user cancels). */
export async function setGoogleAccount(
  account: { email: string; name: string } | { cancel: true },
) {
  await fetch(`${SUPABASE_URL}/e2e/google`, { method: "POST", body: JSON.stringify(account) });
}

/**
 * Sends the site's /~oauth/initiate (Lovable Cloud's OAuth broker) to the local
 * stand-in. Returns the broker requests the page made, for checks.
 */
export async function useLocalOAuthBroker(page: Page) {
  const requests: URL[] = [];
  await page.route("**/~oauth/initiate**", async (route) => {
    const from = new URL(route.request().url());
    requests.push(from);
    await route.fulfill({
      status: 302,
      headers: { location: `${SUPABASE_URL}/e2e/oauth/initiate${from.search}` },
    });
  });
  return requests;
}

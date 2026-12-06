import { expect, test, type Page } from "@playwright/test";
import { APP_URL, open, rpcAs, signIn, signOut, sql } from "./support/helpers";

// Rolling a feature out in stages (docs/flags.md): a flag of site_flags is off,
// for the staff, for a share of visitors by their bucket (the cookie
// «tourricon_bucket», set by the server) or for everyone, optionally on some
// languages only. The page drawn on the server and the browser decide the
// same: the hidden mark [data-testid=flags-probe] never changes on the way.

test.describe.configure({ mode: "serial" });

const FLAG = "weather_widget";
const ROLLOUT_KEYS = [
  "weather_widget",
  "web_push",
  "organizer_analytics",
  "participants_list",
  "reply_templates",
  "review_diff",
  "battle",
  "xp_claims",
  "league_discounts",
];
const MOD = "aigul@e2e.kg";
const PAGE = "/about";

const allOff = () =>
  sql(`update public.site_flags set audience = 'off', percent = null, langs = null
    where key in (${ROLLOUT_KEYS.map((k) => `'${k}'`).join(", ")})`);
const rollout = (audience: string, percent: number | null = null, langs: string | null = null) =>
  sql(`update public.site_flags set audience = '${audience}', percent = ${percent ?? "null"},
    langs = ${langs ? `'${langs}'` : "null"} where key = '${FLAG}'`);
const setModerator = (on: boolean) =>
  sql(`update public.profiles set is_moderator = ${on}
    where id = (select id from auth.users where email = '${MOD}')`);

// The same shift as bucketSlot in src/lib/bucket.ts: a share of one flag and
// of another reaches different visitors.
const slot = (bucket: number, key: string) => {
  let shift = 0;
  for (let i = 0; i < key.length; i++) shift = (shift * 31 + key.charCodeAt(i)) % 100;
  return (bucket + shift) % 100;
};
// A bucket whose slot for FLAG is exactly n.
const bucketAt = (n: number) => [...Array(100).keys()].find((b) => slot(b, FLAG) === n)!;

/**
 * The page as the server draws it for a browser with this bucket (a plain
 * request: no cookie jar of the test's browser in the way).
 */
async function serverPage(path: string, cookie?: string) {
  const res = await fetch(`${APP_URL}${path}`, {
    headers: cookie === undefined ? {} : { cookie },
    redirect: "manual",
  });
  const html = await res.text();
  return {
    status: res.status,
    setCookie: res.headers.get("set-cookie"),
    bucket: /<html[^>]*\sdata-bucket="(\d+)"/.exec(html)?.[1] ?? null,
    flagsOn: /data-flags-on="([^"]*)"/.exec(html)?.[1] ?? null,
  };
}

/**
 * Every value the hidden mark had in the browser, from the first byte of the
 * page on: one value — the server's — means no flash.
 */
async function watchProbe(page: Page) {
  await page.addInitScript(() => {
    const seen: string[] = [];
    (window as unknown as { __probe: string[] }).__probe = seen;
    const look = () => {
      const el = document.querySelector('[data-testid="flags-probe"]');
      const v = el?.getAttribute("data-flags-on");
      if (v != null && seen[seen.length - 1] !== v) seen.push(v);
    };
    new MutationObserver(look).observe(document, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["data-flags-on"],
    });
  });
}
const probeHistory = (page: Page) =>
  page.evaluate(() => (window as unknown as { __probe: string[] }).__probe);

/** A guest with this bucket: the server's page and the browser agree, and the flag is as expected. */
async function expectGuest(page: Page, bucket: number, on: boolean, path = PAGE) {
  const drawn = await serverPage(path, `tourricon_bucket=${bucket}`);
  expect(drawn.status).toBe(200);
  expect(drawn.bucket).toBe(String(bucket));
  expect(drawn.flagsOn).toBe(on ? FLAG : "");
  await page.context().clearCookies({ name: "tourricon_bucket" });
  await page
    .context()
    .addCookies([{ name: "tourricon_bucket", value: String(bucket), url: APP_URL }]);
  await open(page, path);
  await expect(page.getByTestId("flags-probe")).toHaveAttribute("data-flags-on", on ? FLAG : "");
  expect(await probeHistory(page)).toEqual([on ? FLAG : ""]);
}

test.beforeAll(() => {
  allOff();
  setModerator(false);
});
test.afterAll(() => {
  allOff();
  setModerator(false);
});

test("the server gives a new visitor a bucket, draws the page with it, and keeps one it has", async ({
  page,
}) => {
  const first = await serverPage(PAGE);
  const set = /tourricon_bucket=(\d+)/.exec(first.setCookie ?? "");
  expect(set).not.toBeNull();
  for (const part of ["Path=/", "Max-Age=31536000", /SameSite=Lax/i])
    expect(first.setCookie).toMatch(part);
  expect(Number(set![1])).toBeGreaterThanOrEqual(0);
  expect(Number(set![1])).toBeLessThan(100);
  expect(first.bucket).toBe(set![1]);

  const again = await serverPage(PAGE, "tourricon_bucket=42");
  expect(again.setCookie ?? "").not.toContain("tourricon_bucket");
  expect(again.bucket).toBe("42");
  // A broken value is replaced.
  const broken = await serverPage(PAGE, "tourricon_lang=ru; tourricon_bucket=abc");
  expect(broken.setCookie ?? "").toMatch(/tourricon_bucket=\d{1,2};/);
  expect(broken.bucket).toMatch(/^\d{1,2}$/);

  // A browser keeps the cookie it got and carries it on <html>.
  await page.context().clearCookies();
  await open(page, PAGE);
  const cookie = (await page.context().cookies()).find((c) => c.name === "tourricon_bucket");
  expect(cookie?.value).toMatch(/^\d{1,2}$/);
  expect(cookie?.sameSite).toBe("Lax");
  await expect(page.locator("html")).toHaveAttribute("data-bucket", cookie!.value);
  // Every new flag is off by default.
  await expect(page.getByTestId("flags-probe")).toHaveAttribute("data-flags-on", "");
});

test("a share of visitors: 0 % — nobody, 100 % — everyone, 50 % — by the bucket, no flash", async ({
  page,
}) => {
  await watchProbe(page);
  const low = bucketAt(0);
  const mid = bucketAt(49);
  const high = bucketAt(99);

  rollout("percent", 0);
  for (const b of [low, mid, high]) await expectGuest(page, b, false);

  rollout("percent", 100);
  for (const b of [low, mid, high]) await expectGuest(page, b, true);

  rollout("percent", 50);
  await expectGuest(page, low, true);
  await expectGuest(page, mid, true);
  await expectGuest(page, bucketAt(50), false);
  await expectGuest(page, high, false);
});

test("the staff only: a guest and a traveller do not see it, a moderator does", async ({
  page,
}) => {
  rollout("staff");
  await watchProbe(page);
  await expectGuest(page, bucketAt(0), false);

  await signIn(page, "nurbek@e2e.kg");
  await open(page, PAGE);
  await expect(page.getByTestId("flags-probe")).toHaveAttribute("data-flags-on", "");

  await signOut(page);
  setModerator(true);
  await signIn(page, MOD);
  await open(page, PAGE);
  await expect(page.getByTestId("flags-probe")).toHaveAttribute("data-flags-on", FLAG);
  // The staff are in every share, even 0 %.
  rollout("percent", 0);
  await open(page, PAGE);
  await expect(page.getByTestId("flags-probe")).toHaveAttribute("data-flags-on", FLAG);
  setModerator(false);
  await signOut(page);
});

test("languages: a flag for English pages is on /en only, on the server and in the browser", async ({
  page,
}) => {
  rollout("all", null, "{en}");
  await watchProbe(page);
  await expectGuest(page, bucketAt(10), true, `/en${PAGE}`);
  await page.context().clearCookies({ name: "tourricon_lang" });
  await expectGuest(page, bucketAt(10), false, PAGE);
});

test("the panel: an administrator rolls a flag out, it is logged; others are refused", async ({
  page,
}) => {
  allOff();
  const logged = () =>
    Number(
      sql(`select count(*) from public.admin_audit_log
        where action = 'site.flag' and new_value ->> 'key' = 'reply_templates'`),
    );
  const before = logged();
  await signIn(page, "admin@e2e.kg");
  await open(page, "/admin/switches");
  const row = page.getByTestId("rollout-reply_templates");
  await expect(page.getByTestId("site-switches")).toContainText("выкатка по частям");
  await expect(row).toContainText("Шаблоны быстрых ответов");
  await expect(row.getByTestId("rollout-state")).toHaveText("Выключена");
  const save = row.getByRole("button", { name: "Сохранить" });
  await expect(save).toBeDisabled();

  await row.getByLabel("Кому: Шаблоны быстрых ответов").selectOption("percent");
  const percent = row.getByLabel("Процент посетителей: Шаблоны быстрых ответов");
  await percent.fill("101");
  await expect(save).toBeDisabled();
  await percent.fill("30");
  await row.getByLabel("Языки страницы: ru").check();
  await row.getByLabel("Языки страницы: ky").check();
  await save.click();
  await expect(page.getByText("Сохранено: Шаблоны быстрых ответов")).toBeVisible();
  await expect(row).toHaveAttribute("data-audience", "percent");
  await expect(row.getByTestId("rollout-state")).toHaveText(
    "30 % посетителей и сотрудники · языки: ky, ru",
  );
  expect(
    sql(`select audience || ' ' || percent || ' ' || array_to_string(langs, ',')
      from public.site_flags where key = 'reply_templates'`),
  ).toBe("percent 30 ky,ru");
  expect(logged()).toBe(before + 1);
  expect(
    sql(`select new_value::text from public.admin_audit_log
      where action = 'site.flag' and new_value ->> 'key' = 'reply_templates'
      order by created_at desc limit 1`),
  ).toBe('{"key": "reply_templates", "langs": ["ky", "ru"], "percent": 30, "audience": "percent"}');

  // The staff stage, every language: the percent is not kept.
  await row.getByLabel("Кому: Шаблоны быстрых ответов").selectOption("staff");
  await row.getByLabel("Языки страницы: ru").uncheck();
  await row.getByLabel("Языки страницы: ky").uncheck();
  await save.click();
  await expect(row.getByTestId("rollout-state")).toHaveText("Только сотрудники");
  expect(
    sql(`select audience || ' ' || coalesce(percent::text, '-') || ' ' || coalesce(langs::text, '-')
      from public.site_flags where key = 'reply_templates'`),
  ).toBe("staff - -");
  // The old switches are where they were.
  await expect(page.getByTestId("switch-shop")).toBeVisible();
  await expect(page.getByTestId("switch-agents_credit")).toBeVisible();

  setModerator(true);
  try {
    const refused = await rpcAs(MOD, "admin_set_site_flag_rollout", {
      p_key: "reply_templates",
      p_audience: "all",
      p_percent: null,
      p_langs: [],
    });
    expect(JSON.stringify(refused)).toContain("admin_only");
  } finally {
    setModerator(false);
  }
  const traveller = await rpcAs("nurbek@e2e.kg", "admin_set_site_flag_rollout", {
    p_key: "reply_templates",
    p_audience: "all",
    p_percent: null,
    p_langs: [],
  });
  expect(JSON.stringify(traveller)).toContain("admin_only");
  expect(sql(`select audience from public.site_flags where key = 'reply_templates'`)).toBe("staff");
});

import { expect, test } from "@playwright/test";
import {
  APP_URL,
  markXpSeen,
  newTraveller,
  open,
  signIn,
  signOut,
  sql,
  setFlag,
} from "./support/helpers";

// The achievement page /u/<ник>/a/<код> (docs/xp.md, «Страница достижения»):
// with «Достижения» open to everyone — the badge, «Выйти на батл» and the
// preview picture drawn in advance; «только я», an achievement not unlocked,
// an unknown nick — the same 404 with nothing of the person on it
// (Review Focus 3). Opened from Telegram and iPhones: in WebKit too.

test.describe.configure({ mode: "serial" });

const P = { email: "xp-page@e2e.kg", username: "xp_page", name: "Мирлан" };
let battleBefore = "off";
let uid = "";

const privacy = (achievements: string) =>
  sql(`insert into public.profile_privacy (user_id, achievements) values ('${uid}', '${achievements}')
       on conflict (user_id) do update set achievements = excluded.achievements`);

test.beforeAll(() => {
  // A retry runs beforeAll again: the traveller from the first try stays.
  if (!sql(`select 1 from auth.users where email = '${P.email}'`)) {
    newTraveller(P.email, P.username, P.name);
  }
  uid = sql(`select id from auth.users where email = '${P.email}'`);
  sql(`select public.xp_unlock_achievement('${uid}', 'first_tour')`);
  battleBefore = sql(`select audience from public.site_flags where key = 'battle'`);
  setFlag("battle", "all");
});

test.afterAll(() => {
  setFlag("battle", battleBefore);
});

test("open to everyone: the page, «Выйти на батл» and og:image", async ({ page }) => {
  privacy("everyone");
  await open(page, `/u/${P.username}/a/first_tour`);
  await expect(page.getByTestId("achievement-name")).toHaveText("Первый шаг");
  await expect(page.getByTestId("achievement-join")).toHaveText("Выйти на батл");
  await expect(page.getByTestId("achievement-join")).toHaveAttribute("href", "/battle");
  await expect(page.getByTestId("achievement-profile")).toHaveAttribute("href", `/u/${P.username}`);

  const og = page.locator('meta[property="og:image"]');
  await expect(og).toHaveAttribute("content", /\/og\/achievements\/ru\/first_tour\.jpg$/);
  await expect(page.locator('meta[property="og:image:width"]')).toHaveAttribute("content", "1200");
  await expect(page.locator('meta[property="og:image:height"]')).toHaveAttribute("content", "630");
  const picture = await page.request.get(`${APP_URL}/og/achievements/ru/first_tour.jpg`);
  expect(picture.status()).toBe(200);
  expect(picture.headers()["content-type"]).toContain("image/jpeg");

  // The English page: its own words and picture.
  await open(page, `/en/u/${P.username}/a/first_tour`);
  await expect(page.getByTestId("achievement-name")).toHaveText("First step");
  await expect(og).toHaveAttribute("content", /\/og\/achievements\/en\/first_tour\.jpg$/);
});

test("the owner: «Поделиться» with the picture; a visitor: none", async ({ page }) => {
  privacy("everyone");
  await open(page, `/u/${P.username}/a/first_tour`);
  await expect(page.getByTestId("achievement-name")).toBeVisible();
  await expect(page.getByTestId("achievement-share")).toHaveCount(0);

  // The congratulation for «Первый шаг» is not what this test is about.
  markXpSeen(P.email);
  await signIn(page, P.email);
  await open(page, `/u/${P.username}/a/first_tour`);
  await page.getByTestId("achievement-share").click();
  const sheet = page.getByRole("dialog", { name: "Поделиться достижением" });
  await expect(sheet.locator("input")).toHaveValue(
    new RegExp(`/u/${P.username}/a/first_tour\\?ref=1$`),
  );
  await expect(sheet.getByRole("img", { name: "Картинка для публикации" })).toBeVisible();
  await signOut(page);
});

test("a shared link (?ref=1) invites: the nick is remembered, the profile asks to add a friend", async ({
  page,
}) => {
  privacy("everyone");
  const remembered = () => page.evaluate(() => localStorage.getItem("tourricon:invite"));
  await open(page, `/u/${P.username}/a/first_tour`);
  await expect(page.getByTestId("achievement-name")).toBeVisible();
  expect(await remembered()).toBeNull();

  await open(page, `/u/${P.username}/a/first_tour?ref=1`);
  await expect(page.getByTestId("achievement-profile")).toHaveAttribute(
    "href",
    `/u/${P.username}?ref=1`,
  );
  await expect.poll(remembered).toContain(P.username);

  // One's own link is nobody's invitation.
  await page.evaluate(() => localStorage.clear());
  markXpSeen(P.email);
  await signIn(page, P.email);
  await open(page, `/u/${P.username}/a/first_tour?ref=1`);
  await expect(page.getByTestId("achievement-share")).toBeVisible();
  expect(await remembered()).toBeNull();
  await signOut(page);
});

test("a shared link opens in the reader's own language and does not change it", async ({
  page,
  context,
}) => {
  privacy("everyone");
  const link = `/ky/u/${P.username}/a/first_tour?ref=1`;
  const language = async () =>
    (await context.cookies()).find((c) => c.name === "tourricon_lang")?.value;

  await context.addCookies([{ name: "tourricon_lang", value: "ru", url: APP_URL }]);
  await open(page, link);
  await expect(page).toHaveURL(`${APP_URL}/u/${P.username}/a/first_tour?ref=1`);
  await expect(page.getByTestId("achievement-name")).toHaveText("Первый шаг");
  expect(await language()).toBe("ru");

  await context.addCookies([{ name: "tourricon_lang", value: "en", url: APP_URL }]);
  await open(page, link);
  await expect(page).toHaveURL(`${APP_URL}/en/u/${P.username}/a/first_tour?ref=1`);
  await expect(page.getByTestId("achievement-name")).toHaveText("First step");

  // Nothing remembered (a messenger drawing the preview, a first visit): the link's language.
  await context.clearCookies();
  await open(page, link);
  await expect(page).toHaveURL(`${APP_URL}${link}`);
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
    "content",
    /\/og\/achievements\/ky\/first_tour\.jpg$/,
  );
});

test("the server could not read the page: the browser asks again, for a guest too", async ({
  page,
}) => {
  privacy("everyone");
  // The server's read fails once: the function is away while the page is drawn.
  const signature = "public.get_achievement_page(text, text, text)";
  sql(`revoke execute on function ${signature} from anon`);
  try {
    let asked = 0;
    await page.route("**/rest/v1/rpc/get_achievement_page", async (route) => {
      if (!asked++) sql(`grant execute on function ${signature} to anon`);
      await route.continue();
    });
    await open(page, `/u/${P.username}/a/first_tour?ref=1`);
    await expect(page.getByTestId("achievement-name")).toHaveText("Первый шаг");
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem("tourricon:invite")))
      .toContain(P.username);
  } finally {
    sql(`grant execute on function ${signature} to anon`);
  }
});

test("hidden from the battle's ranking: its badge has no page and is not shared as one", async ({
  page,
}) => {
  privacy("everyone");
  sql(`insert into public.battle_participants (user_id, battle_region, show_in_ranking, join_no)
       values ('${uid}', 'naryn', true, 900001);
       select public.xp_unlock_achievement('${uid}', 'battle_join', true)`);
  const url = `${APP_URL}/u/${P.username}/a/battle_join`;
  expect((await fetch(url)).status).toBe(200);
  sql(`update public.battle_participants set show_in_ranking = false where user_id = '${uid}'`);
  expect((await fetch(url)).status).toBe(404);

  markXpSeen(P.email);
  await signIn(page, P.email);
  await open(page, "/account/xp");
  await page.getByRole("button", { name: /^Поделиться: На поле боя$/ }).click();
  await expect(page.getByRole("dialog").locator("input")).toHaveValue(
    new RegExp(`/u/${P.username}\\?ref=1$`),
  );
  await signOut(page);
});

test("«только я», not unlocked, unknown: 404 with nothing of the person", async ({ page }) => {
  privacy("only_me");
  for (const path of [
    `/u/${P.username}/a/first_tour`,
    `/u/${P.username}/a/tours_5`,
    `/u/nobody_here_xp/a/first_tour`,
  ]) {
    const res = await fetch(`${APP_URL}${path}`);
    expect(res.status, path).toBe(404);
    const html = await res.text();
    expect(html, path).not.toContain("Первый шаг");
    expect(html, path).not.toContain(P.name);
    expect(html, path).not.toContain("/og/achievements/");
  }
  await open(page, `/u/${P.username}/a/first_tour`);
  await expect(page.getByText("404")).toBeVisible();
  await expect(page.getByTestId("achievement-page")).toHaveCount(0);

  // «Друзья» is not «все»: still 404 — the page and its preview are for anyone with the link.
  privacy("friends");
  expect((await fetch(`${APP_URL}/u/${P.username}/a/first_tour`)).status).toBe(404);
});

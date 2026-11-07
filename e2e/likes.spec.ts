import { expect, test, type Page } from "@playwright/test";
import { PASSWORD, open, signIn, sql } from "./support/helpers";

// 👍 on tours and «Популярное» (docs/top-picks.md, «👍 и Популярное»): a guest
// is asked to sign in; a signed-in traveller marks a tour and takes it back;
// the organizer cannot mark their own tour; tours with 👍 and views make
// «Популярное» on the home page and the catalog's «Сначала популярные».

const id = (n: number) => `e9e00000-0000-0000-0000-00000000000${n}`;
const LIKER = { id: id(1), email: "liker@e2e.kg" };
/** Three more travellers whose 👍 make «Популярное». */
const FANS = [id(2), id(3), id(4)];
const ORGANIZER = "altyn@e2e.kg"; // owns «Поход в ущелье Ала-Арча» (seed)
const HIKE = {
  id: "e5000000-0000-0000-0000-000000000001",
  slug: "ala-archa-hike",
  title: "Поход в ущелье Ала-Арча",
};
/**
 * By the score (3 👍 today each: 15 + 3, plus views; the seed's one request
 * of the horse tour and of Burana adds 10): city walk 48, horse tour 33, Burana 31.
 */
const POPULAR = [
  { id: "e5000000-0000-0000-0000-000000000005", title: "Прогулка по Бишкеку", views: 30 },
  { id: "e5000000-0000-0000-0000-000000000003", title: "Конный тур в Чон-Кемин", views: 5 },
  { id: "e5000000-0000-0000-0000-000000000007", title: "Башня Бурана за один день", views: 3 },
];
const ALL = [LIKER.id, ...FANS];

const likeButton = (page: Page) => page.getByTestId("like-button");

test.describe.configure({ mode: "serial" });

test.beforeAll(() => {
  sql(`
    insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at, created_at)
    select u, 'liker-' || n || '@e2e.kg', '${PASSWORD}', '{"name": "Путешественник"}', now(), now() - interval '30 days'
    from unnest(array['${FANS.join("','")}']::uuid[]) with ordinality x(u, n);
    insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at, created_at)
    values ('${LIKER.id}', '${LIKER.email}', '${PASSWORD}', '{"name": "Айдана"}', now(), now() - interval '30 days');
    update public.profiles set first_name = 'Айдана', last_name = 'Токтогулова', username = 'aidana_likes',
      avatar_url = '/demo/kyrgyzstan.jpg' where id = '${LIKER.id}';
  `);
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem("tourricon:install-dismissed", new Date().toISOString()),
  );
});

test.afterAll(() => {
  sql(`
    delete from public.tour_likes where user_id in ('${ALL.join("','")}');
    delete from public.tour_daily_stats where tour_id in ('${POPULAR.map((p) => p.id).join("','")}')
      and day = (now() at time zone 'Asia/Bishkek')::date;
    delete from auth.users where id in ('${ALL.join("','")}');
  `);
});

test("a guest is asked to sign in; a traveller gives 👍 and takes it back", async ({ page }) => {
  await open(page, `/tours/${HIKE.slug}`);
  await likeButton(page).click();
  // A dialog by the button, like the one on contests: «Войти» and «Регистрация» with a way back.
  const prompt = page.getByRole("dialog").filter({ hasText: "Войдите, чтобы поставить 👍" });
  await expect(prompt).toBeVisible();
  await prompt.getByRole("link", { name: "Войти", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/login\\?redirect=.*${HIKE.slug}`));

  await signIn(page, LIKER.email);
  await open(page, `/tours/${HIKE.slug}`);
  await expect(likeButton(page)).toHaveAttribute("aria-pressed", "false");
  await likeButton(page).click();
  await expect(likeButton(page)).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("like-count")).toHaveText("1");
  await expect
    .poll(() => sql(`select count(*) from public.tour_likes where tour_id = '${HIKE.id}'`))
    .toBe("1");
  // Kept after a reload; a second tap takes it back.
  await page.reload();
  await expect(likeButton(page)).toHaveAttribute("aria-pressed", "true");
  await likeButton(page).click();
  await expect(likeButton(page)).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByTestId("like-count")).toHaveCount(0);
  await expect
    .poll(() => sql(`select count(*) from public.tour_likes where tour_id = '${HIKE.id}'`))
    .toBe("0");

  // Once more: the catalog's card shows the count.
  await likeButton(page).click();
  await expect(page.getByTestId("like-count")).toHaveText("1");
  await open(page, "/tours");
  const card = page.getByRole("link").filter({ hasText: HIKE.title }).first();
  await expect(card.getByTestId("card-likes")).toHaveText("1");
  await expect(card.getByTestId("card-likes")).toHaveAttribute("aria-label", "Нравится: 1");
});

test("the organizer cannot mark their own tour", async ({ page }) => {
  await signIn(page, ORGANIZER);
  await open(page, `/tours/${HIKE.slug}`);
  await expect(page.getByTestId("like-count")).toHaveText("1");
  await likeButton(page).click();
  await expect(page.getByText("Это ваш тур: свой тур отметить нельзя.")).toBeVisible();
  expect(sql(`select count(*) from public.tour_likes where tour_id = '${HIKE.id}'`)).toBe("1");
});

test("👍 and views make «Популярное»: the home tab and the catalog's order", async ({ page }) => {
  // Three 👍 each today (15 + 3) and some views: 48, 33, 31 (see POPULAR).
  sql(`
    insert into public.tour_likes (tour_id, user_id)
    select t, u from unnest(array['${POPULAR.map((p) => p.id).join("','")}']::uuid[]) t,
      unnest(array['${FANS.join("','")}']::uuid[]) u;
    insert into public.tour_daily_stats (tour_id, day, views, clicks)
    values ${POPULAR.map((p) => `('${p.id}', (now() at time zone 'Asia/Bishkek')::date, ${p.views}, 0)`).join(", ")}
    on conflict (tour_id, day) do update set views = excluded.views, clicks = 0;
  `);

  await open(page, "/");
  const block = page.getByRole("region", { name: "Туры на Tourricon", exact: true });
  await block.scrollIntoViewIfNeeded();
  // Right after «Рекомендуем».
  await expect(block.getByRole("tab").nth(1)).toHaveText("Популярное");
  await block.getByRole("tab", { name: "Популярное", exact: true }).click();
  const row = block.getByRole("region", { name: "Популярное", exact: true });
  await expect(row).toBeVisible();
  for (const [i, p] of POPULAR.entries()) {
    await expect(row.getByRole("heading", { level: 3 }).nth(i)).toHaveText(p.title);
  }
  // «Смотреть все» of the chosen tab, in the block's header.
  await block.getByRole("link", { name: "Смотреть все", exact: true }).click();
  await expect(page).toHaveURL(/\/tours\?sort=popular/);
  await expect(page.getByRole("combobox").filter({ hasText: "Сначала популярные" })).toHaveValue(
    "popular",
  );
  const titles = page.locator("main h3");
  for (const [i, p] of POPULAR.entries()) await expect(titles.nth(i)).toHaveText(p.title);
});

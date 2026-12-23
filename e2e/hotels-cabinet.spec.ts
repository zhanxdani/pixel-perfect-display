import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { PASSWORD, bishkekDay as day, open, rpcAs, signIn, sql } from "./support/helpers";

// «Отельный бизнес» (docs/hotels-plan.md, О3) when something goes wrong: a
// failed read keeps the form and what is typed in it, «Назад» after a new
// property is made does not make a second one, a form opens with what the
// database has now, a photo on its way is not lost silently and does not stay
// in the storage, a night that was not saved says so, an accepted request is
// confirmed whatever answer comes first. The whole path of an owner is in
// hotels-host.spec.ts. Every test starts from its own rows.

const HOST = { id: "e9d00000-0000-0000-0000-000000000021", email: "hotels-cabinet@e2e.kg" };
const GUEST = { id: "e9d00000-0000-0000-0000-000000000022", email: "hotels-cabinet-g@e2e.kg" };
const USERS = `'${HOST.id}', '${GUEST.id}'`;
const HOTEL = "e9d00000-0000-0000-0000-000000000031";
const UNIT = "e9d00000-0000-0000-0000-000000000032";
const CHUY = "e1000000-0000-0000-0000-000000000001";
const PHOTO = readFileSync(new URL("../public/demo/kyrgyzstan.jpg", import.meta.url));
const TITLE = "Лагерь на джайлоо";

const MINE = `select h.id from public.hotels h join public.hotel_hosts s on s.id = h.host_id
  where s.user_id in (${USERS})`;

function clean() {
  sql(`
    delete from public.hotel_requests where hotel_id in (${MINE});
    delete from public.hotels where id in (${MINE});
    delete from public.hotel_hosts where user_id in (${USERS});
    delete from storage.objects where bucket_id = 'hotels' and name like '${HOST.id}/%';
    delete from auth.users where id in (${USERS});
    update public.site_flags set audience = 'off', percent = null, langs = null where key = 'hotels';
  `);
}

test.beforeEach(async ({ page }) => {
  clean();
  sql(`
    update public.site_flags set audience = 'all' where key = 'hotels';
    insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at, created_at) values
      ('${HOST.id}', '${HOST.email}', '${PASSWORD}', '{"name": "Нурлан"}', now(), now() - interval '30 days'),
      ('${GUEST.id}', '${GUEST.email}', '${PASSWORD}', '{"name": "Айжан"}', now(), now() - interval '30 days');
    update public.profiles set first_name = 'Нурлан', username = 'hotels_cabinet',
      avatar_url = '/demo/kyrgyzstan.jpg' where id = '${HOST.id}';
    insert into public.hotel_hosts (user_id, name, whatsapp, region_id)
      values ('${HOST.id}', 'Лагерь Нурлана', '996555300403', '${CHUY}');
    insert into public.hotels (id, host_id, kind, title, slug, description, region_id, place, photos, status, is_active)
      select '${HOTEL}', id, 'yurts', '${TITLE}', 'e2e-lager', 'Пять юрт', '${CHUY}', 'Сон-Куль',
        array['/demo/kyrgyzstan.jpg', '/demo/kyrgyzstan.jpg?2', '/demo/kyrgyzstan.jpg?3'], 'published', true
      from public.hotel_hosts where user_id = '${HOST.id}';
    insert into public.hotel_units (id, hotel_id, kind, title, quantity, max_guests, price, price_basis, meals)
      values ('${UNIT}', '${HOTEL}', 'yurt', 'Юрта', 5, 4, 3000, 'unit', 'none');
  `);
  await page.addInitScript(() =>
    localStorage.setItem("tourricon:install-dismissed", new Date().toISOString()),
  );
  await signIn(page, HOST.email);
});

test.afterAll(clean);

const step = (page: Page, name: string) =>
  page.getByRole("navigation", { name: "Шаги" }).getByRole("button", { name, exact: true }).click();
const leaving = (page: Page) => page.getByRole("alertdialog");
const files = () =>
  sql(
    `select count(*) from storage.objects where bucket_id = 'hotels' and name like '${HOST.id}/%'`,
  );

test("a failed read of the account keeps the form and what is typed", async ({ page }) => {
  await open(page, `/hotel-cabinet?hotel=${HOTEL}`);
  await page.locator("#hotel-title").fill(`${TITLE} и озеро`);
  await step(page, "Места и цены");
  await page.getByTestId("hotel-unit").getByRole("button", { name: "Изменить" }).click();
  // A saved place reads the account again, and that read fails.
  let failed = 0;
  await page.route("**/rpc/my_hotel_state", (route) => {
    failed += 1;
    return route.fulfill({ status: 503, json: { message: "down" } });
  });
  await page.locator("#unit-title").fill("Большая юрта");
  await page.getByRole("button", { name: "Сохранить место" }).click();
  await expect.poll(() => failed).toBeGreaterThan(0);
  await expect(page.getByText("Место сохранено")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("hotels-closed")).toHaveCount(0);
  await page.unroute("**/rpc/my_hotel_state");
  await step(page, "Что это");
  await expect(page.locator("#hotel-title")).toHaveValue(`${TITLE} и озеро`);
});

test("«Назад» after a new property is made opens it, not a second new one", async ({ page }) => {
  await open(page, "/hotel-cabinet");
  await page.getByRole("button", { name: "Добавить объект" }).first().click();
  await page.locator("#hotel-title").fill("Гостевой дом у моста");
  await page.getByText("Гостевой дом", { exact: true }).click();
  await page.getByRole("button", { name: "Дальше", exact: true }).click();
  await page.locator("#hotel-place").fill("Кочкор");
  await page.getByRole("button", { name: "Сохранить и дальше" }).click();
  await expect(page.getByRole("button", { name: "Добавить место" })).toBeVisible();

  await page.goBack();
  await expect(page).toHaveURL(/hotel=[0-9a-f-]{36}/);
  await expect(page.locator("#hotel-title")).toHaveValue("Гостевой дом у моста");
  await page.locator("#hotel-title").fill("Гостевой дом у реки");
  await page.getByRole("button", { name: "Сохранить и дальше" }).click();
  await expect(page.locator("#hotel-place")).toBeVisible();
  expect(
    sql(`select string_agg(title, ', ' order by title) from public.hotels where id in (${MINE})`),
  ).toBe(`Гостевой дом у реки, ${TITLE}`);
});

test("a form opens with what the database has now", async ({ page }) => {
  await open(page, `/hotel-cabinet?hotel=${HOTEL}`);
  await expect(page.locator("#hotel-title")).toHaveValue(TITLE);
  await page.getByRole("button", { name: "К объектам" }).click();
  // Meanwhile the team, or the owner on another phone, renames it.
  sql(`update public.hotels set title = 'Лагерь у Сон-Куля' where id = '${HOTEL}'`);
  await page.getByTestId("hotel-card").getByRole("button", { name: "Изменить" }).click();
  await expect(page.locator("#hotel-title")).toHaveValue("Лагерь у Сон-Куля");
});

test("leaving while a photo uploads asks first; the photo does not stay in the storage", async ({
  page,
}) => {
  let release = () => {};
  const gate = new Promise<void>((done) => (release = done));
  await page.route("**/storage/v1/object/hotels/**", async (route) => {
    await gate;
    await route.continue();
  });
  await open(page, `/hotel-cabinet?hotel=${HOTEL}&step=photos`);
  await page
    .getByTestId("hotel-photos-input")
    .setInputFiles([{ name: "yurt.jpg", mimeType: "image/jpeg", buffer: PHOTO }]);
  await expect(page.getByText("Загружаем")).toBeVisible();
  await page.getByRole("button", { name: "К объектам" }).click();
  await expect(leaving(page)).toBeVisible();
  await leaving(page).getByRole("button", { name: "Выйти", exact: true }).click();
  await expect(page.getByTestId("hotel-card")).toBeVisible();
  const uploaded = page.waitForResponse((r) => r.url().includes("/storage/v1/object/hotels/"));
  release();
  await uploaded;
  await expect.poll(files).toBe("0");
});

test("a night that was not saved says so, though the next one was", async ({ page }) => {
  let calls = 0;
  await page.route("**/rpc/host_set_unit_blocks", async (route) => {
    calls += 1;
    if (calls > 1) return route.continue();
    await new Promise((done) => setTimeout(done, 500));
    return route.fulfill({ status: 400, json: { code: "P0001", message: "hotels_units_taken" } });
  });
  await open(page, "/hotel-cabinet?tab=calendar");
  const [first, second] = [day(1), day(2)].map((d) => page.locator(`[data-day="${d}"]`));
  await first!.click();
  await second!.click();
  await expect(second!).toHaveAttribute("data-free", "4");
  await expect(page.locator("[data-sonner-toast]")).toBeVisible();
  await expect(first!).toHaveAttribute("data-free", "5");
  await expect(second!).toHaveAttribute("data-free", "4");
});

test("an accepted request is confirmed whatever answer comes first; a local number is called as it is", async ({
  page,
}) => {
  const sent = await rpcAs(GUEST.email, "submit_hotel_request", {
    p_unit: UNIT,
    p_check_in: day(5),
    p_check_out: day(6),
    p_quantity: 1,
    p_guests: 2,
    p_total: 3000,
    p_name: "Айжан",
    p_phone: "0555 300 402",
    p_comment: null,
    p_lang: "ru",
  });
  expect(sent.status, JSON.stringify(sent.body)).toBeLessThan(300);
  await open(page, "/hotel-cabinet?tab=requests");
  const request = page.getByTestId("hotel-request");
  await expect(request.getByRole("link", { name: "Позвонить" })).toHaveAttribute(
    "href",
    "tel:0555300402",
  );
  // The list answers first and takes the card away; the account answers later.
  await page.route("**/rpc/my_hotel_state", async (route) => {
    await new Promise((done) => setTimeout(done, 1500));
    await route.continue();
  });
  await request.getByRole("button", { name: "Принять" }).click();
  await expect(request).toHaveCount(0);
  await expect(page.getByText("Заявка принята")).toBeVisible();
});

test("the flag's languages hold for a signed-in owner too", async ({ page }) => {
  sql(`update public.site_flags set langs = '{ru}' where key = 'hotels'`);
  await open(page, "/hotel-business");
  await expect(page.getByTestId("hotel-app-host")).toBeVisible();
  await open(page, "/en/hotel-business");
  await expect(page.getByTestId("hotels-closed")).toBeVisible();
});

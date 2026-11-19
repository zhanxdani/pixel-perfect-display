import { expect, test, type Page } from "@playwright/test";
import { PASSWORD, open, signIn, sql } from "./support/helpers";

// «Проверка перед модерацией» (docs/moderators.md, «Подсказки в редакторе»):
// hints in the organizer's tour form as it is filled in, and the same hints
// on the moderation screen. Never a block: a save still saves.

const HIKE = "e5000000-0000-0000-0000-000000000001";
/** An organizer with a complete profile: a new tour opens right away. */
const USER = { id: "e9f10000-0000-0000-0000-000000000001", email: "quality@e2e.kg" };
const ORG = "e9f10000-0000-0000-0000-0000000000c1";

test.beforeAll(() => {
  sql(`
    insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at, created_at)
    values ('${USER.id}', '${USER.email}', '${PASSWORD}', '{"name": "Нурбол", "initial_mode": "organizer"}',
      now(), now() - interval '30 days');
    update public.profiles set first_name = 'Нурбол', last_name = 'Осмонов', username = 'nurbol_quality',
      avatar_url = '/demo/kyrgyzstan.jpg', active_mode = 'organizer' where id = '${USER.id}';
    insert into public.organizer_profiles (id, user_id, display_name, type, region_id, city, phone)
    values ('${ORG}', '${USER.id}', 'Нурбол Тур', 'individual',
      'e1000000-0000-0000-0000-000000000001', 'Бишкек', '+996 555 900 200');
  `);
});

test.afterAll(() => {
  sql(`delete from auth.users where id = '${USER.id}'`);
});
const quality = (page: Page) => page.getByTestId("tour-quality");
const hint = (page: Page, id: string) => quality(page).locator(`[data-hint="${id}"]`);

test("the organizer's form: «Day 3: …» and a test title are flagged as they are typed", async ({
  page,
}) => {
  await signIn(page, USER.email);
  await open(page, "/organizer/tours/new");
  // The wizard (docs/tour-wizard.md): the check is on «Связь», the title on «Основное».
  await page.getByRole("button", { name: "Начать с нуля" }).click();
  const title = async (value: string) => {
    await page.getByTestId("step-main").click();
    await page.locator("#tr-title").fill(value);
    await page.getByTestId("step-contact").click();
  };
  await page.getByTestId("step-contact").click();
  await expect(quality(page)).toContainText("Проверка перед модерацией");
  // An empty form: no photos, no short description, no places.
  for (const id of ["fewPhotos", "noShort", "noPlaces"])
    await expect(hint(page, id)).toHaveAttribute("data-level", "warn");
  await expect(hint(page, "noBring")).toHaveAttribute("data-level", "tip");

  await title("Day 3: Sunrise over the lake, breakfast");
  await expect(hint(page, "dayTitle")).toContainText("похоже на день программы");
  await title("Бангкок тестовый вариант.");
  await expect(hint(page, "dayTitle")).toHaveCount(0);
  await expect(hint(page, "testTitle")).toContainText("похоже на тестовый тур");
  await title("КОННЫЙ ТУР НА СОН-КУЛЬ");
  await expect(hint(page, "titleCaps")).toBeVisible();
  await title("Конный тур на Сон-Куль");
  await expect(hint(page, "testTitle")).toHaveCount(0);
  await expect(hint(page, "titleCaps")).toHaveCount(0);

  // Warnings before tips.
  const levels = await quality(page)
    .locator("[data-hint]")
    .evaluateAll((els) => els.map((e) => e.getAttribute("data-level")));
  expect(levels.indexOf("tip")).toBeGreaterThan(levels.lastIndexOf("warn"));
});

test("the moderation screen shows the same hints, and «Всё хорошо» for a complete tour", async ({
  page,
}) => {
  await signIn(page, "admin@e2e.kg");
  await open(page, `/admin/tours/${HIKE}`);
  await expect(quality(page)).toContainText("Что проверить в туре");
  await expect(hint(page, "fewPhotos")).toBeVisible();

  sql(`
    insert into public.tour_media (tour_id, url, is_cover, sort_order)
    select '${HIKE}', '/demo/kyrgyzstan.jpg', false, n from generate_series(1, 4) n;
    update public.tours set
      short_description = 'Треккинг к водопаду Ак-Сай рядом с Бишкеком: сосновый лес, ледник и обед у реки.',
      description = repeat('Маршрут средней сложности через сосновый лес к водопаду. ', 4),
      included = array['Трансфер из Бишкека', 'Гид'], what_to_bring = array['Удобная обувь']
    where id = '${HIKE}';
  `);
  try {
    await page.reload();
    await expect(page.getByTestId("tour-quality-ok")).toContainText("Всё хорошо");
  } finally {
    sql(`
      delete from public.tour_media where tour_id = '${HIKE}' and sort_order between 1 and 4
        and not is_cover;
      update public.tours set short_description = 'Треккинг к водопаду Ак-Сай рядом с Бишкеком.',
        description = 'Маршрут средней сложности через сосновый лес к водопаду.',
        included = '{}', what_to_bring = '{}'
      where id = '${HIKE}';
    `);
  }
});

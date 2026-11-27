import { devices, expect, test } from "@playwright/test";
import { PASSWORD, open, signIn, sql } from "./support/helpers";

// The tour wizard (docs/tour-wizard.md): «Старт» with templates, a new tour
// kept in the browser until it has a price, then saved on «Далее»; the ram's
// tips fill fields; the live card; a published tour opens the steps as tabs
// and a failed check opens its tab; «Копия моего тура».

const id = (n: number) => `e9c20000-0000-0000-0000-00000000000${n}`;
const USER = { id: id(1), email: "tour-wizard@e2e.kg" };
const ORG = id(2);
const PUBLISHED = id(3);

test.describe.configure({ mode: "serial" });

test.beforeAll(() => {
  sql(`
    insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at, created_at)
    values ('${USER.id}', '${USER.email}', '${PASSWORD}', '{"name": "Нурбол", "initial_mode": "organizer"}',
      now(), now() - interval '30 days');
    update public.profiles set first_name = 'Нурбол', last_name = 'Асанов', username = 'nurbol_wizard',
      avatar_url = '/demo/kyrgyzstan.jpg', active_mode = 'organizer' where id = '${USER.id}';
    insert into public.organizer_profiles (id, user_id, display_name, type, region_id, city, phone)
    values ('${ORG}', '${USER.id}', 'Нурбол Тур', 'individual',
      'e1000000-0000-0000-0000-000000000001', 'Кочкор', '+996 555 900 200');
    insert into public.tours (id, organizer_id, slug, title, short_description, price_kgs,
      duration_hours, max_participants, format, status, published_at)
    values ('${PUBLISHED}', '${ORG}', 'tour-wizard-published', 'Джип-тур на Тосор', 'Коротко.',
      9000, 10, 6, 'group', 'published', now());
  `);
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem("tourricon:install-dismissed", new Date().toISOString()),
  );
});

test.afterAll(() => {
  sql(`
    delete from public.tours where organizer_id = '${ORG}';
    delete from auth.users where id = '${USER.id}';
  `);
});

const next = (page: import("@playwright/test").Page) => page.getByTestId("wizard-next");
const preview = (page: import("@playwright/test").Page) => page.getByTestId("tour-preview");

test("a template, the ram's answer, the browser keeps the draft, «Далее» saves it", async ({
  page,
}) => {
  await signIn(page, USER.email);
  await open(page, "/organizer/tours/new");
  await expect(page.getByRole("heading", { name: "Как начнём?" })).toBeVisible();
  await expect(page.getByTestId("step-start")).toHaveAttribute("aria-current", "step");
  // «Начать с нуля» comes first, above the templates.
  const empty = (await page.getByTestId("start-empty").boundingBox())!;
  const firstTemplate = (await page.locator('[data-testid^="template-"]').first().boundingBox())!;
  expect(empty.y).toBeLessThan(firstTemplate.y);

  // «Конный тур»: the kind, three days and the lists are filled.
  await page.getByTestId("template-horse").click();
  await expect(page.getByTestId("step-main")).toHaveAttribute("aria-current", "step");
  await expect(page.getByText("Шаг 2 из 6 · Основное")).toBeVisible();
  await expect(page.getByText("Шаблон «Конный тур»", { exact: false })).toBeVisible();
  await expect(
    page.getByRole("radiogroup", { name: "Вид тура" }).getByRole("radio", { name: "Конные туры" }),
  ).toHaveAttribute("aria-checked", "true");
  await expect(page.locator("#tr-duration-days")).toHaveValue("3");

  // The card follows the form.
  await expect(preview(page)).toContainText("Название тура");
  await page.locator("#tr-title").fill("Конный тур на Сон-Куль");
  await expect(preview(page)).toContainText("Конный тур на Сон-Куль");
  await expect(preview(page)).toContainText("Конные туры · 3 дня");
  await expect(preview(page)).toContainText("Цена — на шаге «Цена и группа»");

  // The ram's question: the answer goes to «Требования». (A copy for phones is hidden here.)
  const ram = page.locator('[data-testid="ram-tips"]:visible');
  await expect(ram).toContainText("Нужен ли туристам опыт верховой езды?");
  await ram.getByRole("button", { name: "Опыт не нужен" }).click();
  await expect(ram).not.toContainText("опыт верховой езды");

  // No price yet: «Далее» keeps the tour in this browser.
  await next(page).click();
  await expect(page.getByTestId("step-photos")).toHaveAttribute("aria-current", "step");
  await expect(page.getByTestId("wizard-saved")).toHaveText("Сохранено на этом устройстве");
  expect(sql(`select count(*) from public.tours where organizer_id = '${ORG}'`)).toBe("1");

  // A reload continues where it was.
  await page.waitForTimeout(600);
  await page.reload();
  await expect(page.getByText("Продолжаем с того места, где вы остановились.")).toBeVisible();
  await expect(page.getByTestId("step-photos")).toHaveAttribute("aria-current", "step");
  await page.getByTestId("step-main").click();
  await expect(page.locator("#tr-title")).toHaveValue("Конный тур на Сон-Куль");

  // «Цена и группа»: the price is checked on «Далее»; the requirement is under «Ещё».
  await page.getByTestId("step-price").click();
  await next(page).click();
  await expect(page.locator("#tr-price-error")).toBeVisible();
  await page.locator("#tr-price").fill("18000");
  await page.locator("#tr-max").fill("8");
  await expect(preview(page)).toContainText("18 000 сом / чел.");
  await expect(preview(page)).toContainText("Группа до 8");
  await page.getByText("Ещё: минимум группы", { exact: false }).click();
  await expect(page.locator("#tr-req")).toHaveValue("Опыт не нужен");

  // Now it has a price: «Далее» saves it and opens its page at «Программа».
  await next(page).click();
  await expect(page).toHaveURL(/\/organizer\/tours\/[0-9a-f-]{36}\/edit\?step=program$/);
  const tourId = page.url().match(/tours\/([0-9a-f-]{36})\/edit/)![1]!;
  await expect(page.getByTestId("step-program")).toHaveAttribute("aria-current", "step");
  await expect(page.getByTestId("wizard-saved")).toHaveText("Сохранено");
  expect(
    sql(`select concat_ws('|', t.title, t.price_kgs, t.duration_hours, t.max_participants, t.requirements,
           t.status, (select c.slug from public.tour_categories tc join public.categories c on c.id = tc.category_id
             where tc.tour_id = t.id), array_length(t.what_to_bring, 1) > 3,
           (select count(*) from public.tour_days d where d.tour_id = t.id))
         from public.tours t where t.id = '${tourId}'`),
  ).toBe("Конный тур на Сон-Куль|18000|72|8|Опыт не нужен|draft|horse-tours|t|3");
  // The template's program frame is there.
  await expect(page.getByRole("textbox", { name: "Название дня" }).first()).toHaveValue(
    "Дорога и знакомство с лошадьми",
  );
  // The browser's copy is gone: a new tour starts from «Старт».
  await open(page, "/organizer/tours/new");
  await expect(page.getByRole("heading", { name: "Как начнём?" })).toBeVisible();
  await expect(page.getByText("Продолжаем с того места, где вы остановились.")).toHaveCount(0);
});

test("«Копия моего тура» opens the copy at «Основное»", async ({ page }) => {
  await signIn(page, USER.email);
  await open(page, "/organizer/tours/new");
  const before = Number(sql(`select count(*) from public.tours where organizer_id = '${ORG}'`));
  await page.getByRole("button", { name: /Джип-тур на Тосор/ }).click();
  await expect(page).toHaveURL(/\/organizer\/tours\/[0-9a-f-]{36}\/edit\?step=main$/);
  expect(page.url()).not.toContain(PUBLISHED);
  expect(Number(sql(`select count(*) from public.tours where organizer_id = '${ORG}'`))).toBe(
    before + 1,
  );
  await expect(page.locator("#tr-title")).toHaveValue(/Джип-тур на Тосор/);
});

test("a published tour: tabs without «Старт»; a failed check opens its tab", async ({ page }) => {
  await signIn(page, USER.email);
  await open(page, `/organizer/tours/${PUBLISHED}/edit`);
  await expect(page.getByTestId("step-main")).toHaveText("Основное");
  await expect(page.getByTestId("step-start")).toHaveCount(0);
  await expect(page.getByTestId("wizard-next")).toHaveCount(0);

  await page.getByTestId("step-price").click();
  await page.getByText("Ещё: минимум группы", { exact: false }).click();
  await page.locator("#tr-min").fill("10");
  await page.getByTestId("step-main").click();
  await page.getByRole("button", { name: "Сохранить изменения" }).click();
  await expect(page.getByTestId("step-price")).toHaveAttribute("aria-current", "step");
  await expect(page.locator("#tr-max-error")).toBeVisible();
  expect(sql(`select status from public.tours where id = '${PUBLISHED}'`)).toBe("published");
});

test.describe("phone", () => {
  const { defaultBrowserType: _browser, ...PHONE } = devices["iPhone 15"];
  test.use(PHONE);

  test("the card in a line on top, «Превью» opens it; the ram above «Далее»", async ({ page }) => {
    await signIn(page, USER.email);
    await open(page, "/organizer/tours/new");
    await page.getByRole("button", { name: "Начать с нуля" }).click();
    await page.locator("#tr-title").fill("Треккинг к Ак-Саю");
    await expect(preview(page)).toBeHidden();
    await page.getByRole("button", { name: "Превью" }).click();
    const dialog = page.getByRole("dialog", { name: "Так тур увидят туристы" });
    await expect(dialog.getByTestId("tour-preview")).toContainText("Треккинг к Ак-Саю");
    await page.keyboard.press("Escape");
    const ram = page.locator('[data-testid="ram-tips"]:visible');
    const bar = await next(page).boundingBox();
    const tip = await ram.boundingBox();
    expect(tip!.y + tip!.height).toBeLessThanOrEqual(bar!.y);
  });
});

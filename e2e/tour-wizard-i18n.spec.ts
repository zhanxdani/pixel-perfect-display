import { expect, test, type Page } from "@playwright/test";
import { PASSWORD, open, reloadsOn, signIn, sql } from "./support/helpers";

// The tour editor and the profile in English and Kyrgyz (docs/i18n.md,
// «Кабинет организатора на трёх языках»): the remembered language picks the
// texts, the globe switches them in place, a template fills the tour in the
// editor's language and a new tour is saved with that original_language. The
// rest of the cabinet and a moderator's editing stay Russian.

const id = (n: number) => `e9c30000-0000-0000-0000-00000000000${n}`;
const USER = { id: id(1), email: "tour-wizard-i18n@e2e.kg" };
const ORG = id(2);

test.describe.configure({ mode: "serial" });

test.beforeAll(() => {
  sql(`
    insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at, created_at)
    values ('${USER.id}', '${USER.email}', '${PASSWORD}', '{"name": "Aibek", "initial_mode": "organizer"}',
      now(), now() - interval '30 days');
    update public.profiles set first_name = 'Aibek', last_name = 'Toktogulov', username = 'aibek_i18n',
      avatar_url = '/demo/kyrgyzstan.jpg', active_mode = 'organizer' where id = '${USER.id}';
    insert into public.organizer_profiles (id, user_id, display_name, type, region_id, city, phone)
    values ('${ORG}', '${USER.id}', 'Aibek Tours', 'individual',
      'e1000000-0000-0000-0000-000000000001', 'Karakol', '+996 555 900 300');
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

/** The remembered language, as after a click on the globe on a public page. */
async function remember(page: Page, lang: "en" | "ky") {
  await page.evaluate((l) => {
    document.cookie = `tourricon_lang=${l}; Path=/`;
  }, lang);
}

const preview = (page: Page) => page.getByTestId("tour-preview");

test("English: the wizard, a template in English, the ram, a new tour saved as English", async ({
  page,
}) => {
  await signIn(page, USER.email);
  await remember(page, "en");
  await open(page, "/organizer/tours/new");
  await expect(page.getByRole("heading", { name: "How shall we start?" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Start from scratch/ })).toBeVisible();
  await expect(page.getByText("Popular templates")).toBeVisible();

  await page.getByTestId("template-horse").click();
  await expect(page.getByText("Step 2 of 6 · Basics")).toBeVisible();
  await expect(page.getByText("Template «Horse riding tour»", { exact: false })).toBeVisible();
  await expect(preview(page)).toContainText("Tour title");
  await expect(preview(page)).toContainText("3 days");

  const ram = page.locator('[data-testid="ram-tips"]:visible');
  await expect(ram).toContainText("Do travellers need horse riding experience?");
  await ram.getByRole("button", { name: "No experience needed" }).click();

  await page.locator("#tr-title").fill("Horse riding to Song-Kul");
  await page.getByTestId("step-price").click();
  await page.locator("#tr-price").fill("18000");
  await page.locator("#tr-max").fill("8");
  await expect(preview(page)).toContainText("18,000 som / person");
  await expect(preview(page)).toContainText("Group up to 8");
  await page.getByText("More: minimum group size", { exact: false }).click();
  await expect(page.locator("#tr-req")).toHaveValue("No experience needed");

  await page.getByTestId("wizard-next").click();
  await expect(page).toHaveURL(/\/organizer\/tours\/[0-9a-f-]{36}\/edit\?step=program$/);
  await expect(page.getByTestId("wizard-saved")).toHaveText("Saved");
  const tourId = page.url().match(/tours\/([0-9a-f-]{36})\/edit/)![1]!;
  expect(
    sql(`select concat_ws('|', original_language, requirements, what_to_bring[1])
         from public.tours where id = '${tourId}'`),
  ).toBe("en|No experience needed|Comfortable riding trousers");
  await expect(page.getByRole("textbox", { name: "Day title" }).first()).toHaveValue(
    "Drive and meeting the horses",
  );
});

test("the globe switches the editor in place; the rest of the cabinet stays Russian", async ({
  page,
}) => {
  await signIn(page, USER.email);
  await remember(page, "en");
  await open(page, "/organizer/tours/new");
  await expect(page.getByRole("heading", { name: "How shall we start?" })).toBeVisible();

  await page.getByRole("button", { name: /^Language:/ }).click();
  await page.getByRole("menuitem", { name: "Кыргызча" }).click();
  await expect(page).toHaveURL(/\/organizer\/tours\/new$/);
  await expect(page.getByRole("heading", { name: "Эмнеден баштайбыз?" })).toBeVisible();
  await page.getByRole("button", { name: /Нөлдөн баштоо/ }).click();
  await expect(page.getByText("6 кадамдын 2-кадамы · Негизгиси")).toBeVisible();
  expect(await page.evaluate(() => document.cookie)).toContain("tourricon_lang=ky");

  // «Мои туры» has no Kyrgyz version: no globe there.
  await open(page, "/organizer/tours");
  await expect(page.getByRole("heading", { name: "Мои туры" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Тил|^Язык|^Language/ })).toHaveCount(0);
});

test("Kyrgyz: the profile form", async ({ page }) => {
  await signIn(page, USER.email);
  await remember(page, "ky");
  await open(page, "/organizer/profile");
  await expect(page.getByRole("heading", { name: "Уюштуруучунун профили" })).toBeVisible();
  await expect(page.getByLabel("Аталышы же аты-жөнү")).toHaveValue("Aibek Tours");
  await expect(page.getByText("Tourricon'догу барагыңыз", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Сактоо", exact: true }).click();
  await expect(page.getByText("Профиль сакталды")).toBeVisible();
});

test("the texts of the language did not come: the profile keeps what is typed, in its language", async ({
  page,
}) => {
  await signIn(page, USER.email);
  await open(page, "/organizer/profile");
  const city = page.locator("#org-city");
  await city.fill("Чолпон-Ата");
  // The open menu asks for the texts ahead, the choice asks once more.
  let asked = 0;
  let fail = () => {};
  await page.route(/\/i18n\/ky\.ts/, async (r) => {
    if (++asked > 1) await new Promise<void>((done) => (fail = done));
    await r.abort("internetdisconnected").catch(() => {});
  });
  await page.locator("header").getByTestId("lang-currency").click();
  await expect.poll(() => asked).toBe(1);
  await page.getByRole("menuitem", { name: "Кыргызча" }).click();
  await expect.poll(() => asked).toBe(2);
  expect(await reloadsOn(page)).toBe(false);
  fail();
  await expect(city).toHaveValue("Чолпон-Ата");
  await expect(page.getByRole("heading", { name: "Профиль организатора" })).toBeVisible();
});

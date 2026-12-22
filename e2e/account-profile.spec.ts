import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { PASSWORD, open, runNotify, signIn, sql } from "./support/helpers";

// The person's own details and the end of the account (docs/telegram.md,
// docs/account-deletion.md): «Изменить имя, фамилию и никнейм» keeps «О себе»;
// a refused deletion leaves the photo where it was; after a deletion the bot's
// next run takes it away (the queue storage_purge).

const id = (n: number) => `e9f30000-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
const WRITER = { id: id(1), email: "profile-writer@e2e.kg" };
const LEAVER = { id: id(2), email: "profile-leaver@e2e.kg" };
const HOST = { id: id(3), email: "profile-host@e2e.kg" };
const ORG = id(10);
const TOUR = id(11);
const HOME = id(12);
const BOOKING = id(21);
const REGION = "e1000000-0000-0000-0000-000000000001";
const BIO = "Люблю горы и кумыс.\nХожу с палаткой с 2015 года.";
const PHOTO = fileURLToPath(new URL("../public/demo/kyrgyzstan.jpg", import.meta.url));

const profile = (person: { id: string }, column: string) =>
  sql(`select ${column} from public.profiles where id = '${person.id}'`);
const photoFiles = (person: { id: string }) =>
  sql(`select coalesce(string_agg(name, ','), '') from storage.objects
    where bucket_id = 'avatars' and name like '${person.id}/%'`);
const queuedPhotos = (person: { id: string }) =>
  sql(`select coalesce(string_agg(path, ','), '') from public.storage_purge
    where bucket = 'avatars' and path like '${person.id}/%'`);

/** «Удалить аккаунт» with the word typed in; returns the open window. */
async function askToDelete(
  page: Page,
  words = {
    open: "Удалить аккаунт",
    field: "Подтверждение",
    word: "удалить",
    confirm: "Удалить навсегда",
  },
) {
  await page.locator("#delete-account").getByRole("button", { name: words.open }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel(words.field).fill(words.word);
  await dialog.getByRole("button", { name: words.confirm }).click();
  return dialog;
}

test.beforeAll(() => {
  // After a failed test Playwright runs this again in a new worker.
  sql(`
    delete from public.bookings where tour_id = '${TOUR}';
    delete from auth.users where id in ('${WRITER.id}', '${LEAVER.id}', '${HOST.id}');
    insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at, created_at) values
      ('${WRITER.id}', '${WRITER.email}', '${PASSWORD}', '{"name": "Айпери"}', now(), now() - interval '30 days'),
      ('${LEAVER.id}', '${LEAVER.email}', '${PASSWORD}', '{"name": "Тилек"}', now(), now() - interval '30 days'),
      ('${HOST.id}', '${HOST.email}', '${PASSWORD}', '{"name": "Жылдыз", "initial_mode": "organizer"}',
        now(), now() - interval '30 days');
    update public.profiles set first_name = 'Айпери', last_name = 'Маратова', username = 'aiperi_profile',
      avatar_url = '/demo/kyrgyzstan.jpg', bio = E'${BIO.replace("\n", "\\n")}', phone = '+996 700 111 222',
      city = 'Нарын', profile_completed_at = now(), social_onboarded_at = now() where id = '${WRITER.id}';
    insert into public.organizer_profiles (id, user_id, display_name, type, region_id, city, phone)
    values ('${ORG}', '${HOST.id}', 'Жылдыз Стей', 'individual', '${REGION}', 'Нарын', '+996 555 900 281');
    -- Neither the tour nor the home is on the site: only their open requests matter.
    insert into public.tours (id, organizer_id, slug, title, short_description, description, price_kgs,
      duration_hours, max_participants, format, status)
    values ('${TOUR}', '${ORG}', 'profile-tour', 'Тур с открытой заявкой', 'Коротко.', 'Подробно.',
      9000, 8, 12, 'group', 'draft');
    insert into public.nomad_homes (id, organizer_id, slug, kind, title, region_id, price_night)
    values ('${HOME}', '${ORG}', 'profile-home', 'yurt', 'Юрта с открытой заявкой', '${REGION}', 3000);
    insert into public.nomad_home_requests (home_id, home_title, check_in, check_out, nights, guests,
      name, phone, price_night, total)
    values ('${HOME}', 'Юрта с открытой заявкой', current_date + 10, current_date + 12, 2, 2,
      'Гость', '+996555000082', 3000, 6000);
  `);
});

test("a new last name keeps «О себе», the phone and the city; an emptied «О себе» is erased", async ({
  page,
}) => {
  await signIn(page, WRITER.email);
  await open(page, "/account/profile");
  await page.getByRole("link", { name: "Изменить имя, фамилию и никнейм" }).click();
  await expect(page.getByLabel("Фамилия")).toHaveValue("Маратова");
  await page.getByLabel("Фамилия").fill("Асанова");
  await page.getByRole("button", { name: "Сохранить и продолжить" }).click();
  await expect(page).toHaveURL(/\/account\/profile$/);
  expect(profile(WRITER, "last_name")).toBe("Асанова");
  expect(profile(WRITER, "bio")).toBe(BIO);
  expect(profile(WRITER, "phone")).toBe("+996 700 111 222");
  expect(profile(WRITER, "city")).toBe("Нарын");

  await page.getByRole("link", { name: "Изменить имя, фамилию и никнейм" }).click();
  await expect(page.getByLabel("О себе")).toHaveValue(BIO);
  await page.getByLabel("О себе").fill("");
  await page.getByRole("button", { name: "Сохранить и продолжить" }).click();
  await expect(page).toHaveURL(/\/account\/profile$/);
  expect(profile(WRITER, "bio is null")).toBe("t");
});

test("a refused deletion leaves the photo; after a deletion the bot removes it", async ({
  page,
}) => {
  sql(`insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, desired_date,
      participants_count, status, status_changed_at)
    values ('${BOOKING}', '${TOUR}', '${LEAVER.id}', 'Тилек', '+996555000083', current_date + 14, 2, 'new', now())`);
  await signIn(page, LEAVER.email);
  await open(page, "/account/profile");
  await page.locator("#photo input[type=file]").setInputFiles(PHOTO);
  const crop = page.getByRole("dialog", { name: "Обрежьте фото" });
  await crop.getByRole("button", { name: "Сохранить" }).click();
  await expect(crop).toBeHidden();
  await expect(page.getByRole("button", { name: "Сменить фото" })).toBeVisible();
  const url = profile(LEAVER, "avatar_url");
  const shown = await fetch(url);
  expect(shown.status).toBe(200);
  const bytes = Buffer.from(await shown.arrayBuffer());
  const files = photoFiles(LEAVER);
  expect(url.endsWith(`/avatars/${files}`)).toBe(true);

  // What is in the folder while the database is being asked: a tab closed at
  // that moment must lose nothing.
  const whileAsked: string[] = [];
  await page.route("**/rest/v1/rpc/delete_own_account", async (route) => {
    whileAsked.push(photoFiles(LEAVER));
    await route.continue();
  });

  // An open request: the database refuses, and nothing about the person changes.
  const dialog = await askToDelete(page);
  await expect(dialog.getByRole("alert")).toHaveText(
    "Сначала отмените открытые заявки на туры — они в «Моих заявках»",
  );
  expect(whileAsked).toEqual([files]);
  expect(sql(`select count(*) from auth.users where id = '${LEAVER.id}'`)).toBe("1");
  expect(queuedPhotos(LEAVER)).toBe("");
  expect(profile(LEAVER, "avatar_url")).toBe(url);
  expect(photoFiles(LEAVER)).toBe(files);
  const kept = await fetch(url);
  expect(kept.status).toBe(200);
  expect(kept.headers.get("content-type")).toBe(shown.headers.get("content-type"));
  expect(Buffer.from(await kept.arrayBuffer()).equals(bytes)).toBe(true);

  // The request is closed: the account goes, and its photo waits for the bot.
  sql(`update public.bookings set status = 'cancelled' where id = '${BOOKING}'`);
  await dialog.getByRole("button", { name: "Удалить навсегда" }).click();
  await expect(page).toHaveURL(/\/$/);
  expect(sql(`select count(*) from auth.users where id = '${LEAVER.id}'`)).toBe("0");
  expect(whileAsked).toEqual([files, files]);
  expect(queuedPhotos(LEAVER)).toBe(files);

  await runNotify();
  expect(queuedPhotos(LEAVER)).toBe("");
  expect(photoFiles(LEAVER)).toBe("");
  expect((await fetch(url)).status).toBe(404);
});

test("a host with an open request reads why the account stays, in Russian and in Kyrgyz", async ({
  page,
}) => {
  await signIn(page, HOST.email);
  await open(page, "/account/profile");
  const russian = await askToDelete(page);
  await expect(russian.getByRole("alert")).toContainText("Сначала закройте заявки на ваши дома");

  await open(page, "/ky/account/profile");
  const dialog = await askToDelete(page, {
    open: "Аккаунтту өчүрүү",
    field: "Ырастоо",
    word: "жок кылуу",
    confirm: "Биротоло өчүрүү",
  });
  await expect(dialog.getByRole("alert")).toContainText("үйлөрүңүзгө келген өтүнмөлөрдү жабыңыз");
  expect(sql(`select count(*) from auth.users where id = '${HOST.id}'`)).toBe("1");
});

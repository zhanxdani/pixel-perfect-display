import { expect, test } from "@playwright/test";
import { PASSWORD, signIn, sql } from "./support/helpers";

// The organizer's cabinet and the onboarding page must never send a person to
// each other in a circle. The cabinet's guard reads `current_organizer_id()`
// (with the profile), the onboarding page reads `get_my_organizer_profile()`:
// when the first one fails or lags, an organizer was thrown between the two
// pages until the browser stopped it («Attempt to use history.replaceState()
// more than 100 times per 10 seconds» on an iPhone, docs/errors.md).

const id = (n: number) => `e9d30000-0000-0000-0000-00000000000${n}`;
const USER = { id: id(1), email: "organizer-guard@e2e.kg" };
const ORG = id(2);

test.beforeAll(() => {
  sql(`
    insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at, created_at)
    values ('${USER.id}', '${USER.email}', '${PASSWORD}', '{"name": "Айгуль", "initial_mode": "organizer"}',
      now(), now() - interval '30 days');
    update public.profiles set first_name = 'Айгуль', last_name = 'Сатарова', username = 'aigul_guard',
      active_mode = 'organizer' where id = '${USER.id}';
    insert into public.organizer_profiles (id, user_id, display_name, type, region_id, city, phone)
    values ('${ORG}', '${USER.id}', 'Айгуль Тур', 'individual',
      'e1000000-0000-0000-0000-000000000001', 'Каракол', '+996 555 900 300');
  `);
});

test.afterAll(() => {
  sql(`
    delete from public.organizer_profiles where id = '${ORG}';
    delete from auth.users where id = '${USER.id}';
  `);
});

test("the organizer id fails to load: no circle between the cabinet and the onboarding; «Повторить» opens the cabinet", async ({
  page,
}) => {
  await signIn(page, USER.email);

  // From now on the guard's half of the profile does not arrive.
  let broken = true;
  await page.route("**/rpc/current_organizer_id", (route) =>
    broken ? route.fulfill({ status: 500, json: { message: "e2e: no answer" } }) : route.continue(),
  );
  const moves: string[] = [];
  page.on("framenavigated", (frame) => {
    if (frame === page.mainFrame()) moves.push(new URL(frame.url()).pathname);
  });

  // Not open(): it waits for the network to go quiet, and a circle never does.
  await page.goto("/organizer");
  // The page says the data did not load and stays where it is.
  const alert = page.getByRole("alert").filter({ hasText: "Не удалось загрузить данные." });
  await expect(alert).toBeVisible();
  await expect(page).toHaveURL(/\/organizer\/onboarding$/);
  // No form of a new organizer for someone who is one already.
  await expect(page.getByRole("button", { name: "Создать профиль" })).toHaveCount(0);
  const settled = moves.length;
  await page.waitForTimeout(2000);
  expect(moves.length).toBe(settled);
  // The load, one move to the onboarding page — not a hundred.
  expect(moves.length).toBeLessThanOrEqual(4);

  // The answer comes back: «Повторить» reads the profile again and opens the cabinet.
  broken = false;
  await alert.getByRole("button", { name: "Повторить" }).click();
  await expect(page).toHaveURL(/\/organizer$/);
  await expect(page.getByRole("navigation", { name: "Разделы кабинета" })).toBeVisible();
});

import { expect, test } from "@playwright/test";
import { PASSWORD, open, signIn, signOut, sql } from "./support/helpers";

// «Организатор» next to a name (docs/social.md, «Значок «Организатор»»): one
// account is a traveller and a tour operator. Дана sees her friend Нурлан
// marked on his profile (with his company, a link to its page), in her
// friends and in their chat; in English too. Дана, only a traveller, is not
// marked anywhere.

const id = (n: number) => `e9c10000-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
const NURLAN = { id: id(1), email: "nurlan-mark@e2e.kg", username: "nurlan_mark", name: "Нурлан" };
const DANA = { id: id(2), email: "dana-mark@e2e.kg", username: "dana_mark", name: "Дана" };
const COMPANY = {
  id: "e9c20000-0000-0000-0000-000000000001",
  name: "Тянь-Шань Тур",
  slug: "tian-shan-mark",
};
const PEOPLE = [NURLAN, DANA];
const ids = PEOPLE.map((p) => `'${p.id}'`).join(", ");

test.describe.configure({ mode: "serial" });

test.beforeAll(() => {
  sql(`
    insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at, created_at)
    values ${PEOPLE.map((p) => `('${p.id}', '${p.email}', '${PASSWORD}', '{"name": "${p.name}"}', now(), now() - interval '30 days')`).join(", ")};
    ${PEOPLE.map(
      (p) => `update public.profiles set first_name = '${p.name}', last_name = 'Тестов',
        name = '${p.name} Тестов', username = '${p.username}', avatar_url = '/demo/kyrgyzstan.jpg',
        profile_completed_at = now(), social_onboarded_at = now() where id = '${p.id}';`,
    ).join("\n")}
    insert into public.organizer_profiles (id, user_id, display_name, type, slug)
    values ('${COMPANY.id}', '${NURLAN.id}', '${COMPANY.name}', 'company', '${COMPANY.slug}');
    insert into public.friendships (user_low, user_high, requested_by, status, accepted_at)
    values (least('${NURLAN.id}'::uuid, '${DANA.id}'::uuid), greatest('${NURLAN.id}'::uuid, '${DANA.id}'::uuid),
      '${DANA.id}', 'accepted', now());
  `);
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem("tourricon:install-dismissed", new Date().toISOString()),
  );
});

test.afterAll(() => {
  sql(`
    delete from public.telegram_chat_notifications where user_id in (${ids});
    delete from auth.users where id in (${ids});
  `);
});

test("Дана sees Нурлан marked: on his profile, in her friends, in their chat; in English", async ({
  page,
}) => {
  await signIn(page, DANA.email);
  await open(page, `/u/${NURLAN.username}`);
  const profile = page.getByTestId("traveller-profile");
  const badge = profile.getByTestId("organizer-badge");
  await expect(badge).toHaveText(`Организатор · ${COMPANY.name}`);
  await expect(badge).toHaveAttribute("href", `/organizers/${COMPANY.slug}`);

  await open(page, "/account/friends?tab=friends");
  const row = page.getByTestId("friends-list").getByTestId(`person-${NURLAN.username}`);
  await expect(row.getByTestId("organizer-badge")).toHaveText("Организатор");

  await open(page, `/account/messages?with=${NURLAN.username}`);
  await page.getByTestId("chat-input").fill("Есть места на Сон-Куль в июле?");
  await page.getByTestId("chat-input").press("Enter");
  await expect(page.getByTestId("chat-message")).toHaveCount(1);
  await expect(page.getByTestId("friend-chat-row").getByTestId("organizer-badge")).toHaveText(
    "Организатор",
  );
  const header = page.getByTestId("organizer-badge").filter({ hasText: COMPANY.name });
  await expect(header).toHaveAttribute("href", `/organizers/${COMPANY.slug}`);

  await open(page, `/en/u/${NURLAN.username}`);
  await expect(page.getByTestId("traveller-profile").getByTestId("organizer-badge")).toHaveText(
    `Organizer · ${COMPANY.name}`,
  );
  await signOut(page);
});

test("a traveller is not marked: Нурлан sees Дана without it", async ({ page }) => {
  await signIn(page, NURLAN.email);
  await open(page, `/u/${DANA.username}`);
  await expect(page.getByTestId("traveller-profile")).toContainText(DANA.name);
  await expect(page.getByTestId("traveller-profile").getByTestId("organizer-badge")).toHaveCount(0);
  await open(page, `/account/messages?with=${DANA.username}`);
  await expect(page.getByTestId("chat-message")).toHaveCount(1);
  await expect(page.getByTestId("organizer-badge")).toHaveCount(0);
  await signOut(page);
});

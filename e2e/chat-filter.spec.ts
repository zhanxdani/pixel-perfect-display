import { expect, test } from "@playwright/test";
import { PASSWORD, open, signIn, signOut, sql } from "./support/helpers";

// Chat safety, step 3 (docs/chat-safety.md): the automatic filter. Азат tries
// to send a word from the list — the message does not go, the text stays in
// the field, he sees why; the third attempt in a day pauses his sending. The
// administrator on «Переписка» → «Сигналы» sees who and what category — never
// the text — and decides «Нарушения нет»: Азат writes again. A word the team
// adds on «Список слов» works at once; the refusal in English.

const id = (n: number) => `e9a50000-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
const AZAT = { id: id(1), email: "azat-filter@e2e.kg", name: "Азат", username: "azat_flt" };
const BEKA = { id: id(2), email: "beka-filter@e2e.kg", name: "Бека", username: "beka_flt" };
const PEOPLE = [AZAT, BEKA];
const ids = PEOPLE.map((p) => `'${p.id}'`).join(", ");

test.describe.configure({ mode: "serial" });

test.beforeAll(() => {
  sql(`
    insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at, created_at)
    values ${PEOPLE.map((p) => `('${p.id}', '${p.email}', '${PASSWORD}', '{"name": "${p.name}"}', now(), now() - interval '30 days')`).join(", ")};
    ${PEOPLE.map(
      (
        p,
      ) => `update public.profiles set first_name = '${p.name}', last_name = 'Тестов', name = '${p.name}',
        username = '${p.username}', avatar_url = '/demo/kyrgyzstan.jpg', profile_completed_at = now(),
        social_onboarded_at = now() where id = '${p.id}';`,
    ).join("\n")}
    insert into public.friendships (user_low, user_high, requested_by, status, accepted_at)
    values (least('${AZAT.id}'::uuid, '${BEKA.id}'::uuid), greatest('${AZAT.id}'::uuid, '${BEKA.id}'::uuid),
      '${AZAT.id}', 'accepted', now());
  `);
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("tourricon:install-dismissed", new Date().toISOString());
    // The banner about the new edition of the policy is checked in chat-reports.spec.ts.
    for (const uid of [
      "e9a50000-0000-0000-0000-000000000001",
      "00000000-0000-0000-0000-000000000000",
    ])
      localStorage.setItem(`tourricon:legal-seen:2026-12-05:${uid}`, "1");
  });
});

test.afterAll(() => {
  sql(`
    delete from public.chat_filter_terms where term = 'обрез*';
    delete from public.telegram_chat_notifications where user_id in (${ids});
    delete from auth.users where id in (${ids});
  `);
});

test("a forbidden word: not sent, the text stays, the third attempt pauses sending", async ({
  page,
}) => {
  await signIn(page, AZAT.email);
  await open(page, `/account/messages?with=${BEKA.username}`);
  const input = page.getByTestId("chat-input");
  await input.fill("Есть кокаин, недорого");
  await input.press("Enter");
  const alert = page.getByRole("alert");
  await expect(alert).toContainText("Сообщение не отправлено: в нём есть запрещённое — наркотики.");
  await expect(alert).toContainText("После трёх таких попыток за сутки");
  await expect(input).toHaveValue("Есть кокаин, недорого");
  await expect(page.getByTestId("chat-message")).toHaveCount(0);

  // An ordinary message goes.
  await input.fill("Привет! Едем в выходные на Ала-Куль?");
  await input.press("Enter");
  await expect(page.getByTestId("chat-message")).toHaveCount(1);

  for (const text of ["Нужен героин", "к.о.к.а.и.н есть?"]) {
    await input.fill(text);
    // The form ignores Enter while the message before is still being sent:
    // each attempt waits for its answer.
    const answered = page.waitForResponse((r) => r.url().includes("/rpc/send_friend_message"));
    await input.press("Enter");
    await answered;
  }
  await expect(page.getByTestId("chat-restricted")).toContainText(
    "Отправка сообщений приостановлена до решения модератора",
  );
  await expect(page.getByTestId("chat-message")).toHaveCount(1);
  await signOut(page);
  expect(sql(`select count(*) from public.friend_messages where sender_id = '${AZAT.id}'`)).toBe(
    "1",
  );
});

test("the administrator sees the signal without any text and lifts the pause", async ({ page }) => {
  await signIn(page, "admin@e2e.kg");
  await open(page, "/admin/chat?tab=signals");
  const row = page.getByTestId("chat-signal-row").filter({ hasText: "Азат (@azat_flt)" });
  await expect(row).toContainText("Пытался отправить запрещённое · наркотики · 3 раза");
  await expect(row).toContainText("отправка приостановлена");
  await expect(page.getByTestId("chat-signals")).not.toContainText("кокаин");
  await expect(page.getByTestId("chat-signals")).not.toContainText("героин");
  await row.getByRole("button", { name: "Нарушения нет" }).click();
  await expect(page.getByText("Решение сохранено")).toBeVisible();
  await expect(
    page.getByTestId("chat-signal-row").filter({ hasText: "Азат (@azat_flt)" }),
  ).toHaveCount(0);

  // A word the team adds works at once.
  await open(page, "/admin/chat?tab=terms");
  await page.getByLabel("Слово", { exact: true }).fill("Обрез*");
  await page.getByLabel("Категория", { exact: true }).selectOption("weapons");
  await page.getByRole("button", { name: "Добавить" }).click();
  await expect(page.getByText("Слово добавлено")).toBeVisible();
  await expect(page.getByTestId("chat-filter-term").filter({ hasText: "обрез*" })).toContainText(
    "оружие",
  );
  await signOut(page);
});

test("Азат writes again; the new word is refused, in English too", async ({ page }) => {
  await signIn(page, AZAT.email);
  await open(page, `/account/messages?with=${BEKA.username}`);
  const input = page.getByTestId("chat-input");
  await input.fill("Продам обрезы, недорого");
  await input.press("Enter");
  await expect(page.getByRole("alert")).toContainText("в нём есть запрещённое — оружие");

  await open(page, `/en/account/messages?with=${BEKA.username}`);
  await page.getByTestId("chat-input").fill("Want some cocaine?");
  await page.getByTestId("chat-input").press("Enter");
  await expect(page.getByRole("alert")).toContainText(
    "Message not sent: it mentions something forbidden — drugs.",
  );
  // Two attempts since the decision: still writing.
  await page.getByTestId("chat-input").fill("Sorry, wrong chat. See you on Saturday!");
  await page.getByTestId("chat-input").press("Enter");
  await expect(page.getByTestId("chat-message")).toHaveCount(2);
  await signOut(page);
});

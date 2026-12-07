import { readFileSync } from "node:fs";
import { devices, expect, test, type Page } from "@playwright/test";
import { open, PASSWORD, signIn, signOut, sql } from "./support/helpers";

// «Станьте партнёром» (docs/partners.md, «Стать партнёром»): the card that
// ends the partners row and the /partners grid, /partnership in ru / en / ky,
// a guest's draft kept through signing in, files in the private bucket, the
// request in /admin/partner-requests for a moderator (a signed link to the
// file, status, note, the nav badge, the journal) and its status for the sender.

const PARTNER = {
  id: "e9100000-0000-0000-0000-000000000001",
  slug: "row-partner",
  name: "Партнёр ленты",
};
const MOD = { id: "e9200000-0000-0000-0000-000000000001", email: "pr-moderator@e2e.kg" };
const SENDER = "aigul@e2e.kg";
const COMPANY = "Юрты Сон-Куля";
const MESSAGE = "Хотим рекламу на главной и скидку для туристов Tourricon.";
const PNG = readFileSync(new URL("../public/icons/icon-192.png", import.meta.url));
const PDF = Buffer.from("%PDF-1.4\n% partnership test\n1 0 obj <<>> endobj\ntrailer <<>>\n%%EOF\n");

test.describe.configure({ mode: "serial" });

function clean() {
  sql(`delete from public.partner_requests;
    delete from storage.objects where bucket_id = 'partner-requests';
    delete from public.admin_audit_log where action like 'partner_request.%';
    delete from public.partners where id = '${PARTNER.id}';`);
}

test.beforeAll(() => {
  clean();
  sql(`insert into public.partners (id, slug, name, logo_url, is_active, sort_order)
      values ('${PARTNER.id}', '${PARTNER.slug}', '${PARTNER.name}', '/demo/kyrgyzstan.jpg?row', true, 1);
    insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at)
      values ('${MOD.id}', '${MOD.email}', '${PASSWORD}', '{"name": "Модератор Заявок"}', now())
      on conflict (id) do nothing;
    update public.profiles set is_moderator = true where id = '${MOD.id}';`);
});

test.afterAll(() => {
  clean();
  sql(`delete from auth.users where id = '${MOD.id}';`);
});

/** The files of partner-requests in Storage. */
const storedFiles = () =>
  Number(sql(`select count(*) from storage.objects where bucket_id = 'partner-requests'`));

const form = (page: Page) => page.locator("#partnership-form");

test.describe("desktop 1440", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("the row and /partners end with «Станьте партнёром», which opens /partnership", async ({
    page,
  }) => {
    await open(page, "/");
    const card = page.getByTestId("become-partner-card");
    await expect(card).toHaveAttribute("href", "/partnership");
    await expect(card).toHaveAccessibleName("Станьте партнёром Tourricon");
    await expect(card).toContainText("Здесь может быть ваш логотип!");
    await expect(card).toContainText("Стать партнёром");
    // The ram from the mockup is there, loaded.
    await expect
      .poll(() => card.locator("img").evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(0);

    await open(page, "/partners");
    const last = page.locator("main article").last();
    await expect(last.getByRole("heading", { level: 2 })).toHaveText("Станьте партнёром Tourricon");
    await last.getByRole("link", { name: "Оставить заявку" }).click();
    await expect(page).toHaveURL(/\/partnership$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Здесь может быть ваш логотип!",
    );
    await expect(page.getByRole("heading", { name: "Что получают партнёры" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Как это работает" })).toBeVisible();
    // The link preview is the mockup itself.
    await expect(page.locator("meta[property='og:image']")).toHaveAttribute(
      "content",
      /\/partners\/become-partner-og\.jpg$/,
    );
  });

  test("a guest fills the form, signs in, the draft is back; files go with the request", async ({
    page,
  }) => {
    await open(page, "/partnership");
    const f = form(page);
    await expect(f.getByText("Войдите, чтобы отправить заявку")).toBeVisible();
    await expect(f.getByRole("button", { name: "Прикрепить файлы" })).toBeDisabled();
    await expect(f.getByText("Прикрепить файлы можно после входа")).toBeVisible();

    // Nothing filled in: the form says what is missing, without leaving the page.
    await f.getByRole("button", { name: "Войти и отправить" }).click();
    await expect(f.getByText("Заполните поле")).toHaveCount(4);
    await expect(f.getByText("Нужно ваше согласие")).toBeVisible();
    await expect(page).toHaveURL(/\/partnership$/);

    await f.locator("label").filter({ hasText: "Платный баннер" }).click();
    await f.getByLabel("Компания или проект").fill(COMPANY);
    await f.getByLabel("Контактное лицо").fill("Айгуль");
    await f.getByLabel("Email для ответа").fill("yurts@e2e.kg");
    await f.getByLabel("Телефон").fill("+996 700 123 456");
    await f.getByLabel("Сайт или соцсеть").fill("son-kul.kg");
    await f.getByLabel("Сообщение").fill("Коротко");
    await f.getByRole("checkbox", { name: /Соглашаюсь на обработку/ }).click();
    await f.getByRole("button", { name: "Войти и отправить" }).click();
    await expect(f.getByText("Напишите хотя бы 10 символов")).toBeVisible();
    await f.getByLabel("Сообщение").fill(MESSAGE);
    await expect(f.getByText(`${MESSAGE.length} из 4000`)).toBeVisible();
    await f.getByRole("button", { name: "Войти и отправить" }).click();

    // Sign in, and back to the form with what was written.
    await expect(page).toHaveURL(/\/login\?redirect=%2Fpartnership%23partnership-form$/);
    // The same address loaded in full: the dev server compiles the sign-in page
    // on its first visit and may mount it twice after a client-side move.
    const login = new URL(page.url());
    await open(page, login.pathname + login.search);
    await page.getByLabel("Email").fill(SENDER);
    await page.getByLabel("Пароль", { exact: true }).fill(PASSWORD);
    await page.locator("form button[type=submit]").click();
    await expect(page).toHaveURL(/\/partnership#partnership-form$/);
    await page.waitForLoadState("networkidle");
    await expect(f.getByLabel("Компания или проект")).toHaveValue(COMPANY);
    await expect(f.getByLabel("Сообщение")).toHaveValue(MESSAGE);
    await expect(f.getByLabel("Сайт или соцсеть")).toHaveValue("son-kul.kg");
    await expect(f.getByRole("radio", { name: /Реклама/ })).toBeChecked();
    await expect(f.getByText("Войдите, чтобы отправить заявку")).toHaveCount(0);

    // Files: a wrong type is refused, an image and a PDF upload, one is removed again.
    const input = f.getByTestId("partner-files-input");
    await input.setInputFiles([
      { name: "virus.exe", mimeType: "application/octet-stream", buffer: Buffer.from("MZ") },
      { name: "Логотип.png", mimeType: "image/png", buffer: PNG },
      { name: "Презентация.pdf", mimeType: "application/pdf", buffer: PDF },
    ]);
    await expect(f.getByText("virus.exe: этот тип файла не подходит")).toBeVisible();
    await expect(f.getByText("Логотип.png", { exact: true })).toBeVisible();
    await expect(f.getByText("Презентация.pdf", { exact: true })).toBeVisible();
    await expect(f.getByRole("progressbar")).toHaveCount(0);
    await expect.poll(storedFiles).toBe(2);
    await f.getByRole("button", { name: "Убрать файл Презентация.pdf" }).click();
    await expect(f.getByText("Презентация.pdf", { exact: true })).toHaveCount(0);
    await expect.poll(storedFiles).toBe(1);

    // Consent is asked again after signing in (it is not part of the draft).
    await f.getByRole("checkbox", { name: /Соглашаюсь на обработку/ }).click();
    await f.getByRole("button", { name: "Отправить заявку" }).click();
    await expect(f.getByRole("heading", { name: "Заявка отправлена" })).toBeVisible();
    await expect(
      f.getByText("Спасибо! Модератор ответит на yurts@e2e.kg в течение двух рабочих дней."),
    ).toBeVisible();

    const row = JSON.parse(
      sql(`select row_to_json(r) from public.partner_requests r where company = '${COMPANY}'`),
    ) as {
      kind: string;
      email: string;
      website: string;
      phone: string;
      message: string;
      lang: string;
      status: string;
      attachments: { name: string; type: string }[];
    };
    expect(row).toMatchObject({
      kind: "ad",
      email: "yurts@e2e.kg",
      website: "https://son-kul.kg",
      phone: "+996 700 123 456",
      message: MESSAGE,
      lang: "ru",
      status: "new",
    });
    expect(row.attachments).toEqual([
      expect.objectContaining({ name: "Логотип.png", type: "image/png" }),
    ]);

    // The sender's requests and their status.
    const mine = page.locator("aside section").filter({ hasText: "Ваши заявки" });
    await expect(page.getByRole("heading", { name: "Ваши заявки" })).toBeVisible();
    await expect(mine.getByText(COMPANY)).toBeVisible();
    await expect(mine.getByText("Отправлена")).toBeVisible();
    await expect(mine.getByText(/Реклама · .* · Файлов: 1/)).toBeVisible();
  });

  test("a moderator handles the request: the file, the status, the note, the badge", async ({
    page,
  }) => {
    await signIn(page, MOD.email);
    await open(page, "/admin/partner-requests");
    const nav = page.getByRole("navigation", { name: "Разделы админ-панели" }).first();
    const link = nav.getByRole("link", { name: /Заявки партнёров/ });
    await expect(link).toContainText("1");

    const card = page.getByTestId("partner-request").filter({ hasText: COMPANY });
    await expect(card).toContainText("Новая");
    await expect(card).toContainText("Реклама");
    await expect(card).toContainText(MESSAGE);
    await expect(card).toContainText("Айгуль");
    await expect(card.getByRole("link", { name: "Ответить письмом" })).toHaveAttribute(
      "href",
      `mailto:yurts@e2e.kg?subject=${encodeURIComponent(`Tourricon — партнёрство: ${COMPANY}`)}`,
    );
    await expect(card.getByRole("link", { name: /son-kul\.kg/ })).toHaveAttribute(
      "href",
      "https://son-kul.kg",
    );

    // The file opens by a signed link in a new tab.
    const [popup] = await Promise.all([
      page.waitForEvent("popup"),
      card.getByRole("button", { name: /Логотип\.png/ }).click(),
    ]);
    await popup.waitForURL(/\/storage\/v1\/object\/sign\/partner-requests\/.+\.png\?token=/);
    await popup.close();

    await card.getByLabel("Статус").selectOption({ label: "В работе" });
    await card.getByLabel("Заметка для коллег").fill("Созвонились, ждём логотип в PNG");
    await card.getByRole("button", { name: "Сохранить" }).click();
    await expect(card.getByText("Сохранено")).toBeVisible();
    await expect(card).toContainText("Изменил(а) Модератор Заявок");
    await expect(link).not.toContainText("1");

    await page.reload();
    await page.waitForLoadState("networkidle");
    await expect(card.getByLabel("Статус")).toHaveValue("in_progress");
    await expect(card.getByLabel("Заметка для коллег")).toHaveValue(
      "Созвонились, ждём логотип в PNG",
    );
    await page.getByRole("tab", { name: /В работе/ }).click();
    await expect(page).toHaveURL(/status=in_progress/);
    await expect(page.getByTestId("partner-request")).toHaveCount(1);
    await page.getByRole("tab", { name: /Спам/ }).click();
    await expect(page.getByText("С таким статусом заявок нет.")).toBeVisible();

    expect(
      sql(`select count(*) from public.admin_audit_log
        where action = 'partner_request.update' and admin_id = '${MOD.id}'
          and new_value ->> 'status' = 'in_progress'`),
    ).toBe("1");

    // The sender sees «Рассматриваем»; the note stays with the staff.
    await signOut(page);
    await signIn(page, SENDER);
    await open(page, "/partnership");
    await expect(page.locator("aside").getByText("Рассматриваем")).toBeVisible();
    await expect(page.getByText("Созвонились")).toHaveCount(0);
  });

  test("a guest cannot open the requests; the page is in English and Kyrgyz", async ({ page }) => {
    await open(page, "/admin/partner-requests");
    await expect(page.getByTestId("partner-request")).toHaveCount(0);

    await open(page, "/en/partnership");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your logo could be here!");
    await expect(form(page).getByLabel("Company or project")).toBeVisible();
    await expect(form(page).getByRole("button", { name: "Sign in and send" })).toBeVisible();
    await open(page, "/ky/partnership");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Бул жерде сиздин логотип болушу мүмкүн!",
    );
  });
});

const { defaultBrowserType: _browser, ...IPHONE } = devices["iPhone 15"];

test.describe("iPhone 15", () => {
  test.use(IPHONE);

  test("/partnership fits the phone: no sideways scroll, the form is reachable", async ({
    page,
  }) => {
    await open(page, "/partnership");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    ).toBeLessThanOrEqual(0);
    await page.getByRole("link", { name: "Оставить заявку" }).first().click();
    await expect(
      form(page).getByRole("heading", { name: "Заявка на партнёрство" }),
    ).toBeInViewport();
  });
});

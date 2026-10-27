import { devices, expect, test, type Page } from "@playwright/test";
import { due, mock, resetEsim, runWorker } from "./support/esim";
import { open, signIn, signOut, sql } from "./support/helpers";

// eSIM Travel on the site (docs/extra.md): the admin opens sales, a guest is
// asked to sign in, the buyer orders and sees how to pay, the admin marks
// the payment, the worker gets the eSIM from the TransitPay stand-in, and the
// buyer installs it from «Мои eSIM». Screenshots go to E2E_SHOTS when set.

const SHOTS = process.env["E2E_SHOTS"];
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
};
const noInstallPrompt = (page: Page) =>
  page.addInitScript(() =>
    localStorage.setItem("tourricon:install-dismissed", new Date().toISOString()),
  );

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await resetEsim("sales_enabled = false, markup_percent = 0, payment_instructions_ru = null");
  await runWorker(); // the catalogue and the balance
});

// Sales closed again for the specs after this one (/esim «в разработке»).
test.afterAll(async () => {
  await resetEsim("sales_enabled = false, markup_percent = 0, payment_instructions_ru = null");
});

test("closed sales: «в разработке»; the admin opens them in /admin/esim", async ({ page }) => {
  await open(page, "/esim");
  await expect(page.getByText("Страница в разработке")).toBeVisible();

  await signIn(page, "admin@e2e.kg");
  await open(page, "/admin/esim");
  await expect(page.getByText("Пакетов в продаже: 3 из 3")).toBeVisible();
  await expect(page.getByText("$248.05").first()).toBeVisible();
  await page.getByLabel("Продажа открыта").click();
  await page.getByLabel("Наценка, %").fill("20");
  await page.getByRole("button", { name: "Сохранить" }).click();
  await expect(page.getByText("Чтобы открыть продажу, напишите, как оплатить")).toBeVisible();
  await page
    .getByLabel("Как оплатить (русский)")
    .fill("Переведите сумму на МБанк +996 555 000 000 (Tourricon).");
  await page.getByRole("button", { name: "Сохранить" }).click();
  await expect(page.getByText("Сохранено")).toBeVisible();
  await shot(page, "admin-settings");
  expect(sql("select sales_enabled and markup_percent = 20 from public.esim_settings")).toBe("t");
});

test("a guest picks Georgia and is asked to sign in", async ({ page }) => {
  await open(page, "/esim");
  await expect(page.getByRole("heading", { level: 1, name: "eSIM Travel" })).toBeVisible();
  await page.getByPlaceholder("Страна или регион").fill("груз");
  const georgia = page.getByRole("link", { name: /Грузия/ });
  await expect(georgia).toContainText("от $2.34");
  await expect(page.getByRole("link", { name: /Европа/ })).toHaveCount(0);
  await shot(page, "shop-destinations");
  await georgia.click();
  await expect(page).toHaveURL(/\/esim\?to=GE$/);
  await expect(page.getByRole("heading", { name: "eSIM: Грузия" })).toBeVisible();
  // Its own packages first, then the regional one; the price with the markup.
  const cards = page.locator("article");
  await expect(cards).toHaveCount(3);
  await expect(cards.nth(0)).toContainText("1 ГБ · 7 дней");
  await expect(cards.nth(0)).toContainText("$2.34");
  await expect(cards.nth(1)).toContainText("1 ГБ в день · 30 дней");
  await expect(cards.nth(2)).toContainText("Работает в 5 странах");
  await shot(page, "shop-packages");
  await cards.nth(0).getByRole("button", { name: "Купить" }).click();
  await expect(page.getByRole("dialog")).toContainText("Войдите, чтобы купить eSIM");
  await expect(page.getByRole("dialog").getByRole("link", { name: "Войти" })).toHaveAttribute(
    "href",
    /redirect=%2Fesim%3Fto%3DGE/,
  );
});

test("the buyer orders, pays, and installs the eSIM from «Мои eSIM»", async ({ page, context }) => {
  await noInstallPrompt(page);
  await signIn(page, "aigul@e2e.kg");
  await open(page, "/esim?to=GE");
  await page.locator("article").first().getByRole("button", { name: "Купить" }).click();
  await expect(page.getByRole("dialog")).toContainText("К оплате");
  await page.getByRole("dialog").getByRole("button", { name: "Заказать" }).click();
  await expect(page).toHaveURL(/\/account\/esim\?id=/);
  const card = page.locator("article").first();
  await expect(card).toContainText("Ждёт оплаты");
  await expect(card).toContainText("Сумма: $2.34");
  await expect(card).toContainText(/В назначении платежа укажите: eSIM №\d+/);
  await expect(card).toContainText("МБанк +996 555 000 000");
  await shot(page, "my-awaiting-payment");
  const id = sql("select id from public.esim_orders order by created_at desc limit 1");

  // The admin sees the money and marks the order paid.
  const admin = await context.browser()!.newPage();
  await signIn(admin, "admin@e2e.kg");
  await open(admin, "/admin/esim");
  const row = admin.getByRole("row", { name: /aigul@e2e\.kg/ });
  await expect(row).toContainText("Ждёт оплаты");
  await row.getByRole("button", { name: "Оплачено" }).click();
  await admin.getByLabel("Заметка (как и когда оплатили)").fill("МБанк, 12:40");
  await admin.getByRole("button", { name: "Подтвердить" }).click();
  await expect(admin.getByRole("dialog")).toHaveCount(0);
  // «Оплачено» starts the worker at once: the order may already be at TransitPay.
  expect(["paid", "sent"]).toContain(
    sql(`select status from public.esim_orders where id = '${id}'`),
  );
  await admin.close();

  // The worker: package check and order, Processing, Issued.
  await runWorker();
  await page.reload();
  await expect(page.locator("article").first()).toContainText("Готовим eSIM");
  due();
  await runWorker();
  due();
  await runWorker();
  expect(sql(`select status from public.esim_orders where id = '${id}'`)).toBe("issued");

  await page.reload();
  const ready = page.locator("article").first();
  await expect(ready).toContainText("Готова");
  await expect(ready).toContainText("ICCID: 8900000000000000");
  await expect(ready.locator("svg[role=img]")).toHaveCount(0);
  await ready.getByRole("button", { name: "Показать QR-код" }).click();
  await expect(ready.getByRole("img", { name: "Установка eSIM" })).toBeVisible();
  await expect(ready).toContainText("smdp.example.com");
  await expect(ready).toContainText(/E2E-MATCHING-ID-\d{4}/);
  await expect(ready).toContainText("internet");
  await shot(page, "my-ready");
  await ready.getByRole("button", { name: "Скрыть" }).click();
  await expect(ready).not.toContainText("smdp.example.com");

  // The email links to «Мои eSIM» and has no codes.
  const s = await mock("/__mock/state");
  const email = s.emails.find((e) => e.to === "aigul@e2e.kg" && e.subject.includes("готова"));
  expect(email?.html).toContain("/account/esim");
  expect(email?.html).not.toContain("E2E-MATCHING-ID");
});

test("English «My eSIMs»; nobody else gets the QR code", async ({ page }) => {
  await noInstallPrompt(page);
  await signIn(page, "aigul@e2e.kg");
  await open(page, "/en/account/esim");
  await expect(page.getByRole("heading", { level: 1, name: "My eSIMs" })).toBeVisible();
  await expect(page.locator("article").first()).toContainText("Ready");
  await expect(page.getByRole("link", { name: "My eSIMs" })).toBeVisible();

  await signOut(page);
  await signIn(page, "admin@e2e.kg");
  await open(page, "/account/esim");
  await expect(page.getByText("Здесь будут ваши eSIM для поездок.")).toBeVisible();
});

test.describe("phone", () => {
  const { defaultBrowserType: _browser, ...IPHONE } = devices["iPhone 13"];
  test.use(IPHONE);

  test("«Мои eSIM» is in the «Профиль» menu", async ({ page }) => {
    await noInstallPrompt(page);
    await signIn(page, "aigul@e2e.kg");
    await open(page, "/account");
    await page.getByRole("link", { name: "Мои eSIM" }).click();
    await expect(page).toHaveURL(/\/account\/esim$/);
    await expect(page.locator("article").first()).toContainText("Готова");
    await shot(page, "my-phone");
  });
});

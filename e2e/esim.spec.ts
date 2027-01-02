import { devices, expect, test, type Page } from "@playwright/test";
import { due, mock, resetEsim, runWorker } from "./support/esim";
import { countLoads, open, signIn, signOut, sql } from "./support/helpers";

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

const CLOSED =
  "sales_enabled = false, markup_percent = 0, payment_instructions_ru = null, install_video_url = null";

test.beforeAll(async () => {
  await resetEsim(CLOSED);
  await runWorker(); // the catalogue and the balance
});

// Sales closed again for the specs after this one (/esim «в разработке»).
test.afterAll(async () => {
  await resetEsim(CLOSED);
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
  await expect(page.getByTestId("esim-markup-example")).toHaveText(
    "Например: $10.00 у TransitPay → $12.00 на сайте",
  );

  // The shop in this very tab (links, no page load): Georgia's $1.95 + 20 %.
  // The panel has its own bar: «На сайт», then the site header's «Сервисы».
  const toShop = async () => {
    // The toasts of «Сохранить» open over the header's menu, and stay for as
    // long as the pointer is on them: wait until they are gone.
    await expect(page.locator("[data-sonner-toast]")).toHaveCount(0);
    await page.getByRole("link", { name: "На сайт", exact: true }).click();
    await expect(page).toHaveURL(/\/$/);
    await page.locator("header").getByRole("button", { name: "Сервисы" }).click();
    await page.getByRole("menuitem", { name: "Купить eSIM" }).click();
    await expect(page).toHaveURL(/\/esim$/);
  };
  await toShop();
  await expect(page.getByRole("link", { name: /Грузия/ })).toContainText("от $2.34");
  // A new markup, written «25,5 %», shows on /esim at once — not after the 5-minute cache.
  // Back to the panel past the home page: /esim → / → /admin/esim.
  await page.goBack();
  await page.goBack();
  await expect(page).toHaveURL(/\/admin\/esim$/);
  await page.getByLabel("Наценка, %").fill("25,5 %");
  await expect(page.getByTestId("esim-markup-example")).toHaveText(
    "Например: $10.00 у TransitPay → $12.55 на сайте",
  );
  await page.getByRole("button", { name: "Сохранить" }).click();
  await expect(page.getByText("Сохранено")).toBeVisible();
  expect(sql("select markup_percent from public.esim_settings")).toBe("25.50");
  await toShop();
  await expect(page.getByRole("link", { name: /Грузия/ })).toContainText("от $2.45");
  // 20 % for the specs below.
  sql("update public.esim_settings set markup_percent = 20 where id");
});

test("the shop did not load: the page says so, «Повторить» opens it", async ({ page }) => {
  await page.route(/\/esim\/EsimShop\.tsx/, (r) => r.abort("internetdisconnected"));
  await page.route("**/*", (r) =>
    r.request().method() === "HEAD" ? r.abort("internetdisconnected") : r.fallback(),
  );
  await open(page, "/esim");
  const retry = page.getByRole("main").getByRole("button", { name: "Повторить" });
  await expect(retry).toBeVisible();
  await expect(page.getByText("Страница не загрузилась")).toHaveCount(0);
  await page.unroute(/\/esim\/EsimShop\.tsx/);
  await retry.click();
  await expect(page.getByRole("heading", { level: 1, name: "eSIM от TransitPay" })).toBeVisible();
});

test("the shop's file is gone with an old build: the page is taken anew once, then «Повторить»", async ({
  page,
}) => {
  const loads = countLoads(page);
  await page.route(/\/esim\/EsimShop\.tsx/, (r) => r.fulfill({ status: 404, body: "" }));
  await open(page, "/esim");
  await expect.poll(loads).toBe(2);
  await expect(page.getByRole("main").getByRole("button", { name: "Повторить" })).toBeVisible();
  await page.waitForTimeout(1_500);
  expect(loads()).toBe(2);
});

test("a guest picks Georgia and is asked to sign in", async ({ page }) => {
  await open(page, "/esim");
  await expect(page.getByRole("heading", { level: 1, name: "eSIM от TransitPay" })).toBeVisible();
  // By continents, Asia first; packages for several countries have their own tab.
  const tabs = page.getByRole("tablist", { name: "Части света" });
  await expect(tabs.getByRole("tab")).toHaveText([/^Азия\s*1$/, /^Несколько стран\s*1$/]);
  await expect(tabs.getByRole("tab", { name: /Азия/ })).toHaveAttribute("aria-selected", "true");
  const georgia = page.getByRole("link", { name: /Грузия/ });
  const europe = page.getByRole("link", { name: /Европа/ });
  await expect(georgia).toContainText("от $2.34");
  await expect(europe).toHaveCount(0);
  await shot(page, "shop-destinations");
  await tabs.getByRole("tab", { name: /Несколько стран/ }).click();
  await expect(page).toHaveURL(/\/esim\?part=regions$/);
  await expect(europe).toContainText("Работает в 5 странах");
  await expect(georgia).toHaveCount(0);
  // The search looks through every continent.
  await page.getByPlaceholder("Страна или регион").fill("груз");
  await expect(georgia).toContainText("Азия");
  await expect(europe).toHaveCount(0);
  await georgia.click();
  await expect(page).toHaveURL(/\/esim\?to=GE$/);
  await expect(page.getByRole("heading", { name: "eSIM: Грузия" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Все страны" })).toHaveAttribute(
    "href",
    /\/esim\?part=asia$/,
  );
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

test("the guide for first-timers and the install video from /admin/esim", async ({ page }) => {
  await page.route("https://www.youtube-nocookie.com/**", (route) => route.abort());
  await open(page, "/esim");
  const guide = page.locator("#guide");
  await expect(guide.getByRole("heading", { name: "Как пользоваться eSIM" })).toBeVisible();
  // Folded: the page stays short.
  const iphone = guide.getByRole("button", { name: "Как установить на iPhone" });
  await expect(iphone).toHaveAttribute("aria-expanded", "false");
  await expect(guide.getByText(/Добавить eSIM → Использовать QR-код/)).toHaveCount(0);
  await iphone.click();
  await expect(guide.getByText(/Добавить eSIM → Использовать QR-код/)).toBeVisible();
  // No video yet: its place.
  await expect(guide.getByText("Здесь появится видео с установкой eSIM")).toBeVisible();

  // The admin adds a YouTube video; a link from elsewhere is refused.
  await signIn(page, "admin@e2e.kg");
  await open(page, "/admin/esim");
  const video = page.getByLabel("Видео «Как установить eSIM»");
  await video.fill("https://vimeo.com/123");
  await page.getByRole("button", { name: "Сохранить" }).click();
  await expect(
    page.getByText("Видео — файл MP4, загруженный здесь, или ссылка на YouTube"),
  ).toBeVisible();
  await video.fill("https://youtu.be/dQw4w9WgXcQ");
  await page.getByRole("button", { name: "Сохранить" }).click();
  await expect(page.getByText("Сохранено")).toBeVisible();

  // YouTube loads only on «Смотреть видео».
  await open(page, "/esim");
  await expect(guide.locator("iframe")).toHaveCount(0);
  await guide.getByRole("button", { name: "Смотреть видео" }).click();
  await expect(guide.locator("iframe")).toHaveAttribute(
    "src",
    "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&rel=0",
  );
  // An uploaded MP4 plays on the page.
  sql(`update public.esim_settings set install_video_url = '/e2e/install.mp4' where id`);
  await page.reload();
  await expect(guide.locator("video")).toHaveAttribute("src", "/e2e/install.mp4");
  sql(`update public.esim_settings set install_video_url = null where id`);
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
    // The step-by-step guide on /esim, scrolled to.
    await page.getByRole("link", { name: "Подробная инструкция и видео" }).first().click();
    await expect(page).toHaveURL(/\/esim#guide$/);
    await expect(page.getByRole("heading", { name: "Как пользоваться eSIM" })).toBeInViewport();
  });

  test("nothing sticks out of a 360px screen", async ({ page }) => {
    await noInstallPrompt(page);
    await page.setViewportSize({ width: 360, height: 740 });
    const fits = () =>
      page.evaluate(() => {
        const vw = document.documentElement.clientWidth;
        const out = Array.from(document.querySelectorAll("main a, main button, main input"))
          .map((el) => [el, el.getBoundingClientRect()] as const)
          .filter(([, b]) => b.width > 1 && (b.right > vw + 0.5 || b.left < -0.5))
          .map(([el]) => el.textContent?.trim());
        return { wide: document.documentElement.scrollWidth > vw, out };
      });
    await open(page, "/esim");
    const folded = page.locator("#guide button[aria-expanded=false]");
    while (await folded.count()) await folded.first().click();
    expect(await fits()).toEqual({ wide: false, out: [] });
    await open(page, "/esim?to=GE");
    await expect(page.locator("article")).toHaveCount(3);
    expect(await fits()).toEqual({ wide: false, out: [] });
    await signIn(page, "aigul@e2e.kg");
    await open(page, "/account/esim");
    await page.locator("article").first().getByRole("button", { name: "Показать QR-код" }).click();
    await expect(page.getByRole("img", { name: "Установка eSIM" })).toBeVisible();
    expect(await fits()).toEqual({ wide: false, out: [] });
  });
});

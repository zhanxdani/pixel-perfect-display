import { readFileSync } from "node:fs";
import { devices, expect, test, type Locator, type Page } from "@playwright/test";
import { forgetLanguage, open, signIn, sql, pickLanguage } from "./support/helpers";

// Partners (docs/partners.md): the moving row of logos under the home hero
// (desktop and iPhone), /partners and a page per partner in ru / en / ky, and
// the admin panel /admin/partners with its logo files.

const PARTNERS = [
  {
    id: "e9000000-0000-0000-0000-000000000001",
    slug: "ala-too-trek",
    name: "Ала-Тоо Трек",
    ru: "Походы и конные туры в горах Тянь-Шаня.",
    en: "Hikes and horse treks in the Tian Shan.",
    ky: "Теңир-Тоодогу жөө жүрүштөр жана атчан турлар.",
    website: "https://alatoo.kg",
    instagram: "https://instagram.com/alatoo.trek",
    telegram: "https://t.me/alatoo_trek",
  },
  {
    id: "e9000000-0000-0000-0000-000000000002",
    slug: "nomad-tea",
    name: "Nomad Tea",
    ru: "Чайная у дороги на Иссык-Куль.",
  },
  {
    id: "e9000000-0000-0000-0000-000000000003",
    slug: "kol-sail",
    name: "Көл Парус",
    ru: "Прогулки под парусом.",
  },
] as const;
const HIDDEN = {
  id: "e9000000-0000-0000-0000-000000000004",
  slug: "hidden-partner",
  name: "Скрытый партнёр",
};
const LOGO = readFileSync(new URL("../public/demo/kyrgyzstan.jpg", import.meta.url));

const q = (v: string | undefined) => (v === undefined ? "null" : `'${v.replace(/'/g, "''")}'`);

function seed() {
  sql(`delete from public.partners;
    insert into public.partners (id, slug, name, logo_url, description_ru, description_en, description_ky,
      website_url, instagram_url, telegram_url, is_active, sort_order) values
    ${PARTNERS.map((p, i) => {
      const x = p as Partial<(typeof PARTNERS)[0]>;
      return `(${q(p.id)}, ${q(p.slug)}, ${q(p.name)}, '/demo/kyrgyzstan.jpg?${p.slug}', ${q(p.ru)},
        ${q(x.en)}, ${q(x.ky)}, ${q(x.website)}, ${q(x.instagram)}, ${q(x.telegram)}, true, ${i + 1})`;
    }).join(",\n")},
    (${q(HIDDEN.id)}, ${q(HIDDEN.slug)}, ${q(HIDDEN.name)}, '/demo/kyrgyzstan.jpg?hidden', null, null, null,
      null, null, null, false, 4);`);
}

test.beforeAll(seed);
// Other specs see the home page without partners.
test.afterAll(() => {
  sql(`delete from public.partners;
    delete from storage.objects where bucket_id = 'site-media' and name like 'partners/%';
    delete from public.admin_audit_log where action like 'partner.%';`);
});

const partnersRow = (page: Page) => page.getByRole("group", { name: "Логотипы партнёров" });

/** How far the row's track moved between two readings, in px, whichever way round the loop. */
async function trackShift(marquee: Locator, ms: number) {
  const read = () =>
    marquee.locator(".marquee-track").evaluate((el) => ({
      x: new DOMMatrix(getComputedStyle(el).transform).m41,
      loop: el.scrollWidth / 2,
    }));
  const a = await read();
  await marquee.page().waitForTimeout(ms);
  const b = await read();
  let d = b.x - a.x;
  if (d > a.loop / 2) d -= a.loop;
  if (d < -a.loop / 2) d += a.loop;
  return d;
}

/**
 * The card most in view (away from the faded edges), the middle of its visible part and
 * where it leads. A banner card (280 px) is about as wide as a phone screen, so the
 * whole card is rarely inside the row.
 */
async function logoPoint(row: Locator) {
  await row.scrollIntoViewIfNeeded();
  const point = await row.evaluate((el) => {
    const r = el.getBoundingClientRect();
    let best: { href: string; x: number; y: number; seen: number } | null = null;
    // Partners' cards only: the «Станьте партнёром» card leads to /partnership.
    for (const a of el.querySelectorAll("a[href*='/partners/']")) {
      const b = a.getBoundingClientRect();
      const left = Math.max(b.left, r.left + 40);
      const right = Math.min(b.right, r.right - 40);
      const seen = right - left;
      if (seen >= 120 && (!best || seen > best.seen)) {
        best = {
          href: a.getAttribute("href")!,
          x: (left + right) / 2,
          y: b.top + b.height / 2,
          seen,
        };
      }
    }
    return best;
  });
  if (!point) throw new Error("no logo on screen");
  const partner = PARTNERS.find((p) => point.href.endsWith(`/partners/${p.slug}`));
  if (!partner) throw new Error(`unexpected link ${point.href}`);
  return { ...point, name: partner.name };
}

test.describe("partners row, desktop 1440", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("right under the hero: moves, stops under the mouse, a click opens the partner page", async ({
    page,
  }) => {
    await open(page, "/");
    const section = page
      .locator("section")
      .filter({ has: page.getByRole("heading", { name: "Наши партнёры", exact: true }) });
    await expect(section.getByRole("link", { name: "Все партнёры" })).toHaveAttribute(
      "href",
      "/partners",
    );
    // After the hero, before the first section of the feed.
    const heroBottom = await page
      .getByRole("heading", { level: 1 })
      .evaluate((h) => h.closest("section")!.getBoundingClientRect().bottom + window.scrollY);
    const top = (await section.boundingBox())!.y;
    const tours = (await page.getByRole("heading", { name: "Туры на Tourricon" }).boundingBox())!.y;
    expect(top).toBeGreaterThanOrEqual(heroBottom - 1);
    expect(top).toBeLessThan(tours);

    const row = partnersRow(page);
    await row.scrollIntoViewIfNeeded();
    // Each shown partner once for keyboards and screen readers, in the admin's order;
    // the repeats are out of the tab order with an empty alt; the hidden partner nowhere.
    const own = row.locator("a[href*='/partners/']:not([tabindex='-1'])");
    await expect(own).toHaveCount(PARTNERS.length);
    // …and «Станьте партнёром» last, once (docs/partners.md, «Стать партнёром»).
    const become = row.getByRole("link", { name: "Станьте партнёром Tourricon" });
    await expect(become).toHaveCount(1);
    await expect(become).toHaveAttribute("href", "/partnership");
    await expect(row.locator("a:not([tabindex='-1'])").last()).toHaveAttribute(
      "href",
      "/partnership",
    );
    expect(
      await own.locator("img").evaluateAll((imgs) => imgs.map((i) => i.getAttribute("alt"))),
    ).toEqual(PARTNERS.map((p) => p.name));
    await expect(row).toHaveAttribute("data-running", "true");
    await expect(row.locator("a[tabindex='-1'] img[alt='']").first()).toBeAttached();
    await expect(row.locator(`a[href$='/${HIDDEN.slug}']`)).toHaveCount(0);

    expect(await trackShift(row, 1500)).toBeLessThan(-10);
    const p = await logoPoint(row);
    await page.mouse.move(p.x, p.y);
    await expect(row).not.toHaveAttribute("data-running", "true");
    expect(Math.abs(await trackShift(row, 800))).toBeLessThan(1);
    await page.mouse.click(p.x, p.y);
    await expect(page).toHaveURL(new RegExp(`${p.href}$`));
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(p.name);
  });

  test("in English and Kyrgyz the row speaks the page's language", async ({ page }) => {
    await open(page, "/en");
    const en = page
      .locator("section")
      .filter({ has: page.getByRole("heading", { name: "Our partners" }) });
    await expect(en.getByRole("link", { name: "All partners" })).toHaveAttribute(
      "href",
      "/en/partners",
    );
    await expect(
      en.getByRole("group", { name: "Partner logos" }).locator("a:not([tabindex='-1'])").first(),
    ).toHaveAttribute("href", `/en/partners/${PARTNERS[0].slug}`);
    await open(page, "/ky");
    const ky = page
      .locator("section")
      .filter({ has: page.getByRole("heading", { name: "Биздин өнөктөштөр" }) });
    await expect(ky.getByRole("link", { name: "Бардык өнөктөштөр" })).toHaveAttribute(
      "href",
      "/ky/partners",
    );
  });
});

const { defaultBrowserType: _browser, ...IPHONE } = devices["iPhone 15"];

test.describe("partners row, iPhone 15", () => {
  test.use(IPHONE);

  test("the row moves; a tap on a logo opens the partner page", async ({ page }) => {
    await open(page, "/");
    const row = partnersRow(page);
    await row.scrollIntoViewIfNeeded();
    await expect(row).toHaveAttribute("data-running", "true");
    expect(await trackShift(row, 1500)).toBeLessThan(-10);
    const p = await logoPoint(row);
    await page.touchscreen.tap(p.x, p.y);
    await expect(page).toHaveURL(new RegExp(`${p.href}$`));
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(p.name);
  });
});

// Phones: the hero is compact, so the partners' heading is on the first screen.
for (const size of [
  { width: 390, height: 844 },
  { width: 360, height: 740 },
]) {
  test.describe(`partners row, phone ${size.width}×${size.height}`, () => {
    test.use({ viewport: size, isMobile: true, hasTouch: true });

    for (const [path, title] of [
      ["/", "Наши партнёры"],
      ["/en", "Our partners"],
      ["/ky", "Биздин өнөктөштөр"],
    ] as const) {
      test(`${path}: the heading is visible without scrolling`, async ({ page }) => {
        await open(page, path);
        const heading = page.getByRole("heading", { name: title, exact: true });
        await expect(heading).toBeVisible();
        expect(await page.evaluate(() => window.scrollY)).toBe(0);
        const box = (await heading.boundingBox())!;
        expect(box.y + box.height).toBeLessThanOrEqual(size.height);
      });
    }
  });
}

test.describe("partner pages", () => {
  test("/partners: cards with descriptions and links; a page per partner in three languages", async ({
    page,
  }) => {
    await open(page, "/partners");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Партнёры");
    const cards = page.locator("main article");
    // The partners, then «Станьте партнёром».
    await expect(cards).toHaveCount(PARTNERS.length + 1);
    await expect(cards.getByRole("heading", { level: 2 })).toHaveText([
      ...PARTNERS.map((p) => p.name),
      "Станьте партнёром Tourricon",
    ]);
    const first = cards.first();
    await expect(first.getByText(PARTNERS[0].ru)).toBeVisible();
    for (const [name, href] of [
      ["Сайт", PARTNERS[0].website],
      ["Instagram", PARTNERS[0].instagram],
      ["Telegram", PARTNERS[0].telegram],
    ] as const) {
      const link = first.getByRole("link", { name, exact: true });
      await expect(link).toHaveAttribute("href", href);
      await expect(link).toHaveAttribute("target", "_blank");
      await expect(link).toHaveAttribute("rel", "noopener noreferrer");
    }
    await first.getByRole("link", { name: /Подробнее/ }).click();
    await expect(page).toHaveURL(/\/partners\/ala-too-trek$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(PARTNERS[0].name);
    await expect(page.getByText(PARTNERS[0].ru)).toBeVisible();
    await expect(page.getByRole("link", { name: "Все партнёры" })).toHaveAttribute(
      "href",
      "/partners",
    );
    await expect(page.getByRole("img", { name: `Логотип ${PARTNERS[0].name}` })).toBeVisible();

    // The language switch keeps the partner; the description follows the page's language.
    await pickLanguage(page, "English");
    await expect(page).toHaveURL(/\/en\/partners\/ala-too-trek$/);
    await expect(page.getByText(PARTNERS[0].en)).toBeVisible();
    await expect(page.getByRole("link", { name: "All partners" })).toHaveAttribute(
      "href",
      "/en/partners",
    );
    await expect(page.locator("head link[rel=alternate][hreflang=ky]")).toHaveAttribute(
      "href",
      /\/ky\/partners\/ala-too-trek$/,
    );
    await pickLanguage(page, "Кыргызча");
    await expect(page).toHaveURL(/\/ky\/partners\/ala-too-trek$/);
    await expect(page.getByText(PARTNERS[0].ky)).toBeVisible();

    // No English description: the Russian one.
    await open(page, "/en/partners/nomad-tea");
    await expect(page.getByText(PARTNERS[1].ru)).toBeVisible();

    // Hidden or unknown: not found (in Russian for someone who reads Russian).
    await forgetLanguage(page);
    await open(page, `/partners/${HIDDEN.slug}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Партнёр не найден");
    await open(page, "/en/partners/no-such-partner");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Partner not found");

    // The footer leads to the partners in the page's language.
    await open(page, "/ky");
    await expect(page.locator("footer").getByRole("link", { name: "Өнөктөштөр" })).toHaveAttribute(
      "href",
      "/ky/partners",
    );
  });
});

const storedLogos = () =>
  Number(
    sql(
      `select count(*) from storage.objects where bucket_id = 'site-media' and name like 'partners/%'`,
    ),
  );

test.describe("admin: partners", () => {
  test.afterAll(seed);

  test("add with a logo, @handles become links, order, hide, edit, delete — files cleaned up", async ({
    page,
  }) => {
    sql(`delete from storage.objects where bucket_id = 'site-media' and name like 'partners/%'`);
    await signIn(page, "admin@e2e.kg");
    await open(page, "/admin");
    await page
      .getByRole("navigation", { name: "Разделы админ-панели" })
      .first()
      .getByRole("link", { name: "Партнёры" })
      .click();
    await expect(page).toHaveURL(/\/admin\/partners$/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Партнёры");
    await expect(page.locator("tbody tr")).toHaveCount(PARTNERS.length + 1);

    await page.getByRole("button", { name: "Добавить партнёра" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Добавить", exact: true }).click();
    await expect(dialog.getByText("Укажите название — до 80 символов")).toBeVisible();
    await expect(dialog.getByText("Загрузите логотип", { exact: true })).toBeVisible();

    await dialog.getByLabel("Название *").fill("Тестовый партнёр");
    const file = dialog.getByTestId("partner-logo-input");
    await file.setInputFiles({
      name: "notes.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("x"),
    });
    await expect(dialog.getByText("Логотип — только PNG, WebP или JPEG.")).toBeVisible();
    await file.setInputFiles({ name: "logo.jpg", mimeType: "image/jpeg", buffer: LOGO });
    await expect(dialog.locator("img[src*='/site-media/partners/']")).toBeVisible();
    expect(storedLogos()).toBe(1);

    await dialog.getByLabel("Описание (RU)").fill("Тестовое описание");
    await dialog.getByLabel("Описание (KY)").fill("Сыноо сүрөттөмөсү");
    await dialog.getByLabel("Сайт", { exact: true }).fill("test-partner.kg");
    await dialog.getByLabel("Instagram").fill("@test.partner");
    await dialog.getByLabel("Telegram").fill("@test_partner");
    await dialog.getByLabel("Сайт", { exact: true }).focus();
    await expect(dialog.getByLabel("Instagram")).toHaveValue("https://instagram.com/test.partner");
    await expect(dialog.getByLabel("Telegram")).toHaveValue("https://t.me/test_partner");
    await dialog.getByRole("button", { name: "Добавить", exact: true }).click();
    await expect(page.getByText("Партнёр добавлен")).toBeVisible();
    await expect(dialog).toBeHidden();

    const row = page.getByRole("row").filter({ hasText: "Тестовый партнёр" });
    await expect(row).toBeVisible();
    expect(
      sql(`select slug || ' ' || website_url || ' ' || instagram_url || ' ' || telegram_url || ' '
             || (description_en is null)::text || ' ' || sort_order
           from public.partners where name = 'Тестовый партнёр'`),
    ).toBe(
      "testovyi-partner https://test-partner.kg https://instagram.com/test.partner https://t.me/test_partner true 5",
    );
    const logoPath = () =>
      sql(`select substring(logo_url from '/site-media/(partners/[^?]+)') from public.partners
           where name = 'Тестовый партнёр'`);
    const first = logoPath();
    expect(sql(`select count(*) from storage.objects where name = '${first}'`)).toBe("1");

    // A logo uploaded and then cancelled is removed; the saved one stays.
    await row.getByRole("button", { name: "Изменить" }).click();
    await dialog.getByTestId("partner-logo-input").setInputFiles({
      name: "logo2.jpg",
      mimeType: "image/jpeg",
      buffer: LOGO,
    });
    await expect.poll(storedLogos).toBe(2);
    await dialog.getByRole("button", { name: "Отмена" }).click();
    await expect.poll(storedLogos).toBe(1);
    expect(logoPath()).toBe(first);

    // A replaced logo: the old file goes once the partner is saved.
    await row.getByRole("button", { name: "Изменить" }).click();
    await dialog.getByTestId("partner-logo-input").setInputFiles({
      name: "logo3.jpg",
      mimeType: "image/jpeg",
      buffer: LOGO,
    });
    await expect.poll(storedLogos).toBe(2);
    await dialog.getByRole("button", { name: "Сохранить" }).click();
    await expect(page.getByText("Партнёр сохранён")).toBeVisible();
    await expect.poll(storedLogos).toBe(1);
    expect(logoPath()).not.toBe(first);
    expect(sql(`select count(*) from storage.objects where name = '${logoPath()}'`)).toBe("1");

    // Order: up one place (above the hidden partner).
    await page.getByRole("button", { name: "Поднять «Тестовый партнёр» выше" }).click();
    await expect
      .poll(() => sql(`select string_agg(slug, ',' order by sort_order) from public.partners`))
      .toBe("ala-too-trek,nomad-tea,kol-sail,testovyi-partner,hidden-partner");

    // Hidden: not on the site any more.
    await page.getByRole("switch", { name: "Показывать «Тестовый партнёр» на сайте" }).click();
    await expect(page.getByText("«Тестовый партнёр» скрыт")).toBeVisible();
    expect(sql(`select is_active from public.partners where name = 'Тестовый партнёр'`)).toBe("f");

    // Delete, with confirmation: the row and its logo file go.
    await row.getByRole("button", { name: "Удалить" }).click();
    const confirm = page.getByRole("alertdialog");
    await expect(confirm.getByText("Удалить партнёра «Тестовый партнёр»?")).toBeVisible();
    await confirm.getByRole("button", { name: "Удалить" }).click();
    await expect(page.getByText("Партнёр удалён")).toBeVisible();
    await expect(row).toHaveCount(0);
    await expect.poll(storedLogos).toBe(0);

    // The admin log names the partner and the actions.
    await open(page, "/admin/log?action=partner");
    const log = page.locator("tbody");
    await expect(log.getByText("Партнёр добавлен").first()).toBeVisible();
    await expect(log.getByText("Партнёр удалён").first()).toBeVisible();
    await expect(log.getByText("Порядок партнёров изменён").first()).toBeVisible();
    await expect(log.getByText("Тестовый партнёр", { exact: true }).first()).toBeVisible();
    await expect(log.getByText("Порядок в ленте", { exact: true })).toBeVisible();
    // Links are shown whole, files by their name.
    await expect(log.getByText("https://test-partner.kg").first()).toBeVisible();
  });
});

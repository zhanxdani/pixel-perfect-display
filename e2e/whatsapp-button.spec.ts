import { expect, test } from "@playwright/test";
import { open, signIn, signOut, sql } from "./support/helpers";

// «Написать в WhatsApp» and the organizer's links (docs/whatsapp-button.md):
// the organizer shows their WhatsApp and links in the profile, a tourist sees
// the button with a ready message on the tour and on the organizer's page,
// the click is counted for the organizer, a tour can have its own number.

const ORGANIZER = "altyn@e2e.kg"; // owns «Поход в ущелье Ала-Арча» (seed)
const HIKE = {
  id: "e5000000-0000-0000-0000-000000000001",
  slug: "ala-archa-hike",
  title: "Поход в ущелье Ала-Арча",
};
const DRAFT = { id: "e5000000-0000-0000-0000-0000000000a1", slug: "wa-draft-tour" };
const orgOf = `(select organizer_id from public.tours where id = '${HIKE.id}')`;

function reset() {
  sql(`
    update public.organizer_profiles
    set whatsapp_public = false, instagram = null, tiktok = null, facebook = null, website = null
    where id = ${orgOf};
    update public.tours set whatsapp = null where id = '${HIKE.id}';
    delete from public.tours where id = '${DRAFT.id}';
    delete from public.tour_stat_hits where tour_id = '${HIKE.id}';
    update public.tour_daily_stats set whatsapp = 0 where tour_id = '${HIKE.id}';
  `);
}

/** The chat a click opens: answered here, nothing goes to WhatsApp. */
async function stubWhatsApp(page: import("@playwright/test").Page) {
  await page
    .context()
    .route("https://wa.me/**", (route) =>
      route.fulfill({ status: 200, contentType: "text/html", body: "<title>wa</title>" }),
    );
}

test.describe.serial("«Написать в WhatsApp» and links", () => {
  let whatsappBefore = "";
  test.beforeAll(() => {
    whatsappBefore = sql(
      `select coalesce(whatsapp, '') from public.organizer_profiles where id = ${orgOf}`,
    );
    reset();
    sql(`
      insert into public.tours (id, organizer_id, slug, title, price_kgs, status)
      values ('${DRAFT.id}', ${orgOf}, '${DRAFT.slug}', 'Черновик для WhatsApp', 1500, 'draft');
    `);
  });

  test.afterAll(() => {
    reset();
    sql(`
      update public.organizer_profiles set whatsapp = nullif('${whatsappBefore}', '')
      where id = ${orgOf};
    `);
  });

  test("without the switch there is no button: the profile's number stays private", async ({
    page,
  }) => {
    sql(`update public.organizer_profiles set whatsapp = '+996 555 123 456' where id = ${orgOf}`);
    expect(
      sql(`select public_whatsapp is null from public.organizer_profiles where id = ${orgOf}`),
    ).toBe("t");
    await open(page, `/tours/${HIKE.slug}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(HIKE.title);
    await expect(page.getByTestId("whatsapp-button")).toHaveCount(0);
  });

  test("the organizer shows WhatsApp and adds links in the profile", async ({ page }) => {
    await signIn(page, ORGANIZER);
    await open(page, "/organizer/profile");
    await page.locator("#org-whatsapp").fill("0555 123 456");
    await page.getByRole("switch", { name: /Показывать кнопку/ }).click();
    await page.locator("#org-instagram").fill("https://www.instagram.com/altyn.too/");
    await page.locator("#org-tiktok").fill("@altyn.too");
    await page.locator("#org-website").fill("altyn-too.kg");

    // A link that is not a site.
    await page.locator("#org-facebook").fill("not a link at all");
    await page.getByRole("button", { name: "Сохранить", exact: true }).click();
    await expect(page.locator("#org-facebook-error")).toHaveText(
      "Вставьте ссылку на страницу в Facebook",
    );

    await page.locator("#org-facebook").fill("facebook.com/altyn.too");
    await page.getByRole("button", { name: "Сохранить", exact: true }).click();
    await expect(page.getByText("Профиль сохранён")).toBeVisible();
    // Stored clean; the number for everyone comes from the trigger.
    expect(
      sql(`select concat_ws('|', public_whatsapp, instagram, tiktok, facebook, website)
           from public.organizer_profiles where id = ${orgOf}`),
    ).toBe("996555123456|altyn.too|altyn.too|https://facebook.com/altyn.too|https://altyn-too.kg");
    await expect(page.locator("#org-instagram")).toHaveValue("@altyn.too");
    // «Ваша страница на Tourricon» for the Instagram bio.
    await expect(page.getByTestId("org-page-link")).toContainText("/organizers/");
  });

  test("a tourist writes from the tour page; the click is counted", async ({ page }) => {
    await stubWhatsApp(page);
    await open(page, `/tours/${HIKE.slug}`);
    const button = page.getByTestId("whatsapp-button").first();
    await expect(button).toHaveText("Написать в WhatsApp");
    const href = (await button.getAttribute("href")) ?? "";
    expect(href.startsWith("https://wa.me/996555123456?text=")).toBe(true);
    const text = decodeURIComponent(href.split("?text=")[1] ?? "");
    expect(text).toContain(`Здравствуйте! Пишу с Tourricon про тур «${HIKE.title}»`);
    expect(text).toContain(`/tours/${HIKE.slug}`);

    const popup = page.waitForEvent("popup");
    await button.click();
    await (await popup).close();
    await expect
      .poll(() =>
        sql(
          `select coalesce(sum(whatsapp), 0) from public.tour_daily_stats where tour_id = '${HIKE.id}'`,
        ),
      )
      .toBe("1");
  });

  test("the organizer's page: WhatsApp, share and links, in English too", async ({ page }) => {
    const slug = sql(`select slug from public.organizer_profiles where id = ${orgOf}`);
    await open(page, `/en/organizers/${slug}`);
    const links = page.getByTestId("organizer-links");
    await expect(links.getByRole("link", { name: "@altyn.too", exact: true })).toHaveAttribute(
      "href",
      "https://www.instagram.com/altyn.too/",
    );
    await expect(links.getByRole("link", { name: "TikTok @altyn.too" })).toHaveAttribute(
      "href",
      "https://www.tiktok.com/@altyn.too",
    );
    await expect(links.getByRole("link", { name: "altyn-too.kg" })).toHaveAttribute(
      "href",
      "https://altyn-too.kg",
    );
    await expect(page.getByRole("button", { name: "Share" })).toBeVisible();
    const button = page.getByTestId("whatsapp-button");
    await expect(button).toHaveText("Message on WhatsApp");
    const text = decodeURIComponent((await button.getAttribute("href"))?.split("?text=")[1] ?? "");
    expect(text).toContain("Hello! I found you on Tourricon:");
    expect(text).toContain(`/en/organizers/${slug}`);
  });

  test("a tour's own number; the organizer sees the clicks", async ({ page }) => {
    await signIn(page, ORGANIZER);
    await open(page, `/organizer/tours/${DRAFT.id}/edit?step=contact`);
    const field = page.getByTestId("tour-whatsapp");
    await expect(
      page.getByText("Пусто — кнопка с номером из профиля: +996 555 123 456"),
    ).toBeVisible();

    await field.fill("12");
    await page.getByRole("button", { name: "Сохранить изменения" }).click();
    await expect(page.locator("#tr-whatsapp-error")).toHaveText(
      "Проверьте номер: например, +996 555 123 456",
    );
    expect(sql(`select whatsapp is null from public.tours where id = '${DRAFT.id}'`)).toBe("t");

    await field.fill("+996 700 111 222");
    await page.getByRole("button", { name: "Сохранить изменения" }).click();
    await expect(page.getByText("Сохранено", { exact: true })).toBeVisible();
    expect(sql(`select whatsapp from public.tours where id = '${DRAFT.id}'`)).toBe("996700111222");
    await expect(field).toHaveValue("+996 700 111 222");

    // Cleared: the profile's number again.
    await field.fill("");
    await page.getByRole("button", { name: "Сохранить изменения" }).click();
    await expect(page.getByText("Сохранено", { exact: true })).toBeVisible();
    expect(sql(`select whatsapp is null from public.tours where id = '${DRAFT.id}'`)).toBe("t");

    // «Мои туры»: the hike's click from the tourist.
    await open(page, "/organizer/tours");
    await expect(page.getByTestId("tour-whatsapp-clicks")).toHaveText(
      "WhatsApp: 1 за 30 дней · всего 1",
    );
    await signOut(page);

    // A tour with its own number shows it instead of the profile's.
    sql(`update public.tours set whatsapp = '996700111222' where id = '${HIKE.id}'`);
    await open(page, `/tours/${HIKE.slug}`);
    await expect(page.getByTestId("whatsapp-button").first()).toHaveAttribute(
      "href",
      /^https:\/\/wa\.me\/996700111222\?text=/,
    );
  });

  test("switched off: no button, the number is private again", async ({ page }) => {
    sql(`update public.tours set whatsapp = null where id = '${HIKE.id}'`);
    sql(`update public.organizer_profiles set whatsapp_public = false where id = ${orgOf}`);
    expect(
      sql(`select public_whatsapp is null from public.organizer_profiles where id = ${orgOf}`),
    ).toBe("t");
    await open(page, `/tours/${HIKE.slug}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(HIKE.title);
    await expect(page.getByTestId("whatsapp-button")).toHaveCount(0);
  });
});

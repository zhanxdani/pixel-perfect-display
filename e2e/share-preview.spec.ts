import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { open, rpcFromPage, signIn, sql } from "./support/helpers";

// The home page's link preview in messengers, set in the admin panel
// (docs/share-preview.md): og:image / og:title / og:description of /, /en
// and /ky. The page's <title> — what search shows — stays the site's.

const PHOTO = readFileSync(new URL("../public/demo/kyrgyzstan.jpg", import.meta.url));

const clear = () => sql(`delete from public.share_preview where true;`);

/** The server's HTML of a page: what a messenger reads. */
async function headOf(page: Page, path: string) {
  const html = await (await page.request.get(path)).text();
  const meta = (attr: string, key: string) =>
    html.match(new RegExp(`<meta[^>]*${attr}="${key}"[^>]*content="([^"]*)"`))?.[1] ??
    html.match(new RegExp(`<meta[^>]*content="([^"]*)"[^>]*${attr}="${key}"`))?.[1] ??
    null;
  return {
    title: html.match(/<title>([^<]*)<\/title>/)?.[1] ?? null,
    og: (key: string) => meta("property", `og:${key}`),
    twitter: (key: string) => meta("name", `twitter:${key}`),
  };
}

test.describe("Link preview in the admin panel", () => {
  test.beforeAll(clear);
  test.afterAll(clear);

  test("an admin sets the picture and the offer; the home page's head shows them", async ({
    page,
  }) => {
    const before = await headOf(page, "/");
    expect(before.og("image")).not.toContain("/site-media/share/");

    await signIn(page, "admin@e2e.kg");
    await open(page, "/admin/share");
    await expect(page.getByRole("heading", { level: 1, name: "Превью ссылки" })).toBeVisible();

    await page.getByTestId("share-image-input").setInputFiles({
      name: "offer.jpg",
      mimeType: "image/jpeg",
      buffer: PHOTO,
    });
    await expect
      .poll(() =>
        sql(
          `select count(*) from storage.objects where bucket_id = 'site-media' and name like 'share/%.jpg'`,
        ),
      )
      .toBe("1");
    await page.getByLabel("Заголовок", { exact: true }).fill("−20% на туры в декабре");
    await page.getByLabel("Описание (оффер)").fill("Только до 31 декабря: Сон-Куль и Ала-Арча");
    await expect(page.getByTestId("share-preview-card")).toContainText("−20% на туры в декабре");
    await page.getByRole("button", { name: "Сохранить" }).click();
    await expect(page.getByText(/^Сохранено\. Новое превью уже на сайте/)).toBeVisible();
    await expect(page.getByTestId("share-fresh-link")).toHaveText(
      /^https:\/\/tourricon\.com\/\?p=[0-9a-z]+$/,
    );
    expect(
      sql(`select count(*) from public.admin_audit_log where action = 'share_preview.update'`),
    ).toBe("1");

    const ru = await headOf(page, "/");
    expect(ru.og("title")).toBe("−20% на туры в декабре");
    expect(ru.twitter("title")).toBe("−20% на туры в декабре");
    expect(ru.og("description")).toBe("Только до 31 декабря: Сон-Куль и Ала-Арча");
    expect(ru.og("image")).toMatch(/\/storage\/v1\/object\/public\/site-media\/share\/[^/]+\.jpg$/);
    expect(ru.og("image:width")).toBe("1200");
    expect(ru.og("image:height")).toBe("630");
    // Search keeps the site's title.
    expect(ru.title).toBe(before.title);

    // No English text: the site's own, with the new picture.
    const en = await headOf(page, "/en");
    expect(en.og("title")).toBe(en.title);
    expect(en.og("image")).toBe(ru.og("image"));
  });

  test("only admins can open the editor or save the preview", async ({ page }) => {
    await signIn(page, "aigul@e2e.kg");
    await open(page, "/admin/share");
    await expect(page.getByRole("heading", { name: "Превью ссылки" })).toHaveCount(0);
    const res = await rpcFromPage(page, "admin_save_share_preview", { p_data: { title_ru: "x" } });
    expect(String(res.body?.["message"])).toMatch(/^admin_only:/);
  });
});

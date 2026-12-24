import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { open, rpcAs, rpcFromPage, signIn, sql, SUPABASE_URL } from "./support/helpers";

// The hike guide articles (docs/hike-guides.md): the hidden drafts, the rights,
// the admin writing an article from blocks in two languages with a preview,
// publishing, the order, hiding, the guest's read with p_since (what the iOS
// app does), the site page /guides behind its flag, deletion, the log.

test.describe.configure({ mode: "serial" });

const PHOTO = readFileSync(new URL("../public/demo/kyrgyzstan.jpg", import.meta.url));
const DRAFTS = ["how-to-dress", "what-to-pack", "if-you-are-lost", "altitude-sickness"];
const MEMBER = "aigul@e2e.kg";

type Answer = {
  version: string | null;
  lang: string;
  guides: {
    id: string;
    slug: string;
    category: string;
    title: string;
    summary: string | null;
    lang: string;
    cover_url: string | null;
    body: { type: string; text?: string; items?: string[] }[];
  }[];
  ids: string[];
};

/** get_hike_guides as a guest, the way the app calls it. */
async function guestGuides(lang: string, since: string | null = null): Promise<Answer> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/get_hike_guides`, {
    method: "POST",
    headers: { "content-type": "application/json", apikey: "e2e" },
    body: JSON.stringify({ p_lang: lang, p_since: since }),
  });
  expect(res.status).toBe(200);
  return (await res.json()) as Answer;
}

const files = () =>
  Number(
    sql(
      `select count(*) from storage.objects where bucket_id = 'site-media' and name like 'guides/%'`,
    ),
  );

/** The seed: four hidden drafts, no files, the site page's flag off. */
function resetGuides() {
  sql(`delete from public.hike_guides where slug not in (${DRAFTS.map((s) => `'${s}'`).join(",")});
    update public.hike_guides set is_published = false, reviewed_by = null, sort_order = 1 where true;
    update public.site_flags set audience = 'off', percent = null, langs = null where key = 'hike_guides';
    delete from storage.objects where bucket_id = 'site-media' and name like 'guides/%';
    delete from public.admin_audit_log where action like 'hike_guide.%';`);
}

test.describe("Hike guides", () => {
  test.beforeAll(resetGuides);
  test.afterAll(resetGuides);

  test("the drafts are hidden; a guest and a non-admin cannot write", async () => {
    expect(sql(`select count(*) from public.hike_guides where not is_published`)).toBe("4");
    const guest = await guestGuides("ru");
    expect(guest.guides).toEqual([]);
    expect(guest.ids).toEqual([]);

    const id = sql(`select id from public.hike_guides where slug = 'what-to-pack'`);
    const calls: [string, Record<string, unknown>][] = [
      ["admin_hike_guides", {}],
      ["admin_save_hike_guide", { p_id: null, p_data: { title_ru: "x", category: "tips" } }],
      ["admin_publish_hike_guide", { p_id: id, p_on: true }],
      ["admin_delete_hike_guide", { p_id: id }],
      ["admin_reorder_hike_guides", { p_category: "gear", p_ids: [id] }],
    ];
    for (const [fn, args] of calls) {
      const res = await rpcAs(MEMBER, fn, args);
      expect(res.status, fn).toBeGreaterThanOrEqual(400);
      expect(JSON.stringify(res.body), fn).toContain("admin_only");
    }
    expect(sql(`select count(*) from public.hike_guides where not is_published`)).toBe("4");
  });

  test("the admin writes, previews and publishes an article; the guest reads it", async ({
    page,
  }) => {
    test.setTimeout(150_000);
    await signIn(page, "admin@e2e.kg");
    await open(page, "/admin/hike-guides");
    await expect(page.getByRole("heading", { level: 1, name: "Статьи «В походе»" })).toBeVisible();
    await expect(page.getByTestId("guide-row")).toHaveCount(4);
    await expect(page.getByTestId("guides-site-off")).toBeVisible();
    await expect(page.getByTestId("guides-tips")).toContainText("В этом разделе статей пока нет.");
    // The panel's menu has the section.
    await expect(page.getByRole("link", { name: "Статьи «В походе»" }).first()).toHaveAttribute(
      "href",
      "/admin/hike-guides",
    );

    // ---- A safety draft is not published unchecked.
    const safety = page.getByTestId("guides-safety").getByTestId("guide-row");
    await expect(safety.getByText("Не проверена")).toBeVisible();
    await safety.getByRole("switch").click();
    await expect(page.getByText("после проверки горным гидом или спасателем")).toBeVisible();
    expect(sql(`select is_published from public.hike_guides where slug = 'if-you-are-lost'`)).toBe(
      "f",
    );

    // ---- A new article in «Советы»: blocks in Russian, a copy for English.
    await page.getByRole("button", { name: "Добавить статью: Советы" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("heading", { name: "Новая статья" })).toBeVisible();
    await expect(dialog.getByLabel("Раздел")).toHaveValue("tips");
    await dialog.getByRole("button", { name: "Добавить", exact: true }).click();
    await expect(dialog.getByRole("alert")).toContainText("Укажите название");

    await dialog.getByLabel("Название * (RU)").fill("Как пить воду в походе");
    await dialog.getByLabel("Название * (EN)").fill("Water on a hike");
    await dialog.getByLabel("Коротко (RU)").fill("Проверочная статья теста.");
    await dialog.getByLabel("Адрес").fill("water");
    await expect(dialog.getByText("Блоков пока нет")).toBeVisible();
    await dialog.getByRole("button", { name: "Заголовок", exact: true }).click();
    await dialog.getByLabel("Текст блока 1").fill("Сколько брать");
    await dialog.getByRole("button", { name: "Шаги по порядку", exact: true }).click();
    await dialog.getByLabel("Текст блока 2").fill("Первый шаг\n\nВторой шаг");
    await dialog.getByRole("button", { name: "Предупреждение", exact: true }).click();
    await dialog.getByLabel("Текст блока 3").fill("Проверочное предупреждение");
    await dialog.getByRole("button", { name: "Абзац", exact: true }).click();
    await dialog.getByLabel("Текст блока 4").fill("Лишний абзац");
    // The fourth block goes up, then away.
    await dialog.getByRole("button", { name: "Блок выше: Блок 4" }).click();
    await expect(dialog.getByLabel("Текст блока 3")).toHaveValue("Лишний абзац");
    await dialog.getByRole("button", { name: "Убрать блок: Блок 3" }).click();
    await expect(dialog.getByTestId("guide-block")).toHaveCount(3);
    // A list turned into steps keeps its lines.
    await dialog.getByLabel("Вид блока 2").selectOption("list");
    await expect(dialog.getByLabel("Текст блока 2")).toHaveValue("Первый шаг\n\nВторой шаг");
    await dialog.getByLabel("Вид блока 2").selectOption("steps");

    await dialog.getByRole("tab", { name: /^EN/ }).click();
    await expect(
      dialog.getByText("Перевода нет — на этом языке покажем русский текст."),
    ).toBeVisible();
    await dialog.getByRole("button", { name: "Скопировать блоки с русского" }).click();
    await expect(dialog.getByTestId("guide-block")).toHaveCount(3);
    await dialog.getByLabel("Текст блока 1").fill("How much to take");
    await dialog.getByLabel("Текст блока 2").fill("Step one\nStep two");
    await dialog.getByLabel("Текст блока 3").fill("A test warning");

    await dialog.getByTestId("guide-cover-input").setInputFiles({
      name: "cover.jpg",
      mimeType: "image/jpeg",
      buffer: PHOTO,
    });
    await expect(dialog.locator("img[src*='/site-media/guides/']")).toBeVisible({
      timeout: 30_000,
    });
    expect(files()).toBe(1);
    await dialog.getByRole("switch", { name: "Опубликовать" }).click();

    // ---- «Как выглядит»: Russian, English, and Kyrgyz falling back to Russian.
    await dialog.getByRole("tab", { name: "Как выглядит" }).click();
    const preview = dialog.getByTestId("guide-preview");
    await expect(preview.getByRole("heading", { level: 2 })).toHaveText("Как пить воду в походе");
    await expect(preview).toContainText("Советы");
    await expect(preview.getByRole("heading", { level: 3 })).toHaveText("Сколько брать");
    await expect(preview.locator("ol > li")).toHaveText(["Первый шаг", "Второй шаг"]);
    await expect(preview.getByRole("note")).toContainText("Проверочное предупреждение");
    await dialog.getByRole("tab", { name: "EN" }).click();
    await expect(preview.getByRole("heading", { level: 2 })).toHaveText("Water on a hike");
    await expect(preview.locator("ol > li")).toHaveText(["Step one", "Step two"]);
    await expect(preview).toContainText("Проверочная статья теста.");
    await dialog.getByRole("tab", { name: "KY" }).click();
    await expect(preview.getByRole("heading", { level: 2 })).toHaveText("Как пить воду в походе");
    await expect(preview).toContainText("Макала орус тилинде көрсөтүлдү");

    await dialog.getByRole("button", { name: "Добавить", exact: true }).click();
    await expect(page.getByText("Статья добавлена")).toBeVisible();
    await expect(dialog).toBeHidden();
    const tips = page.getByTestId("guides-tips").getByTestId("guide-row");
    await expect(tips).toHaveCount(1);
    await expect(tips).toContainText("Как пить воду в походе");
    await expect(tips).toContainText("#water · Языки: RU, EN");
    await expect(tips.getByText("Опубликована")).toBeVisible();
    expect(
      sql(`select body_ru::text from public.hike_guides where slug = 'water'`).replace(/\s/g, ""),
    ).toBe(
      `[{"text":"Сколькобрать","type":"heading"},{"type":"steps","items":["Первыйшаг","Второйшаг"]},{"text":"Проверочноепредупреждение","type":"warning"}]`,
    );

    // ---- The guest's read: what the app downloads.
    const first = await guestGuides("ru");
    expect(first.guides.map((g) => g.slug)).toEqual(["water"]);
    expect(first.ids).toHaveLength(1);
    expect(first.version).toBeTruthy();
    const water = first.guides[0]!;
    expect(water.category).toBe("tips");
    expect(water.lang).toBe("ru");
    expect(water.cover_url).toContain("/site-media/guides/");
    expect(water.body.map((b) => b.type)).toEqual(["heading", "steps", "warning"]);
    expect(water.body[1]!.items).toEqual(["Первый шаг", "Второй шаг"]);
    const english = (await guestGuides("en")).guides[0]!;
    expect([english.title, english.lang, english.summary]).toEqual([
      "Water on a hike",
      "en",
      "Проверочная статья теста.",
    ]);
    expect((await guestGuides("ky")).guides[0]!.lang).toBe("ru");
    // Nothing changed since the version: no articles, the same list of ids.
    const same = await guestGuides("ru", first.version);
    expect(same.guides).toEqual([]);
    expect(same.ids).toEqual(first.ids);

    // ---- Editing: only the changed article comes after the version.
    await tips.getByRole("button", { name: "Изменить" }).click();
    await expect(
      dialog.getByRole("heading", { name: "Статья «Как пить воду в походе»" }),
    ).toBeVisible();
    await expect(dialog.getByTestId("guide-block")).toHaveCount(3);
    await dialog.getByLabel("Текст блока 1").fill("Сколько воды брать");
    await dialog.getByRole("button", { name: "Сохранить" }).click();
    await expect(page.getByText("Статья сохранена")).toBeVisible();
    const changed = await guestGuides("ru", first.version);
    expect(changed.guides.map((g) => g.slug)).toEqual(["water"]);
    expect(changed.guides[0]!.body[0]!.text).toBe("Сколько воды брать");
    expect(changed.version! > first.version!).toBe(true);

    // ---- The order inside the category.
    const second = await rpcFromPage(page, "admin_save_hike_guide", {
      p_id: null,
      p_data: {
        title_ru: "Солнце и очки",
        category: "tips",
        slug: "sun",
        body_ru: [{ type: "paragraph", text: "Проверочный текст." }],
        is_published: true,
      },
    });
    expect(second.status).toBe(200);
    await open(page, "/admin/hike-guides");
    await expect(tips).toHaveCount(2);
    await expect(tips.nth(1)).toContainText("Солнце и очки");
    await tips.nth(1).getByRole("button", { name: "Выше" }).click();
    await expect(tips.nth(0)).toContainText("Солнце и очки");
    expect(
      sql(
        `select string_agg(slug, ',' order by sort_order) from public.hike_guides where category = 'tips'`,
      ),
    ).toBe("sun,water");
    expect((await guestGuides("ru")).guides.map((g) => g.slug)).toEqual(["sun", "water"]);

    // ---- Hiding: the article leaves «ids», so the app removes it.
    await tips.nth(0).getByRole("switch").click();
    await expect(page.getByText("Статья скрыта")).toBeVisible();
    await expect(tips.nth(0).getByText("Скрыта")).toBeVisible();
    const afterHide = await guestGuides("ru", changed.version);
    expect(afterHide.ids).toEqual(first.ids);
    expect(afterHide.guides.map((g) => g.slug)).not.toContain("sun");
  });

  test("the site page /guides: closed by its flag, then the articles in three languages", async ({
    page,
  }) => {
    await open(page, "/guides");
    await expect(page.getByRole("heading", { level: 1, name: "В походе" })).toHaveCount(0);
    await expect(page.locator("meta[name='robots']")).toHaveAttribute("content", /noindex/);
    await expect(page.getByRole("contentinfo").getByRole("link", { name: "В походе" })).toHaveCount(
      0,
    );

    // Open in Russian only: search is told of no other language.
    const versions = page.locator("link[rel='alternate'][hreflang]");
    const setLangs = (langs: string) =>
      sql(
        `update public.site_flags set audience = 'all', langs = ${langs} where key = 'hike_guides'`,
      );
    setLangs("array['ru']");
    await open(page, "/guides");
    await expect(versions).toHaveCount(2);
    for (const lang of ["ru", "x-default"])
      await expect(page.locator(`link[hreflang='${lang}']`)).toHaveCount(1);

    setLangs("null");
    await open(page, "/guides");
    await expect(versions).toHaveCount(4);
    await expect(page.getByRole("heading", { level: 1, name: "В походе" })).toBeVisible();
    await expect(page.locator("meta[name='robots']")).not.toHaveAttribute("content", /noindex/);
    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { level: 2 })).toHaveText(["Советы"]);
    const article = page.getByTestId("guide-article");
    await expect(article).toHaveCount(1);
    await expect(article).toContainText("Как пить воду в походе");
    await expect(article.locator("ol > li").first()).toBeHidden();
    await article.locator("summary").click();
    await expect(article.getByRole("heading", { level: 3 })).toHaveText("Сколько воды брать");
    await expect(article.locator("ol > li")).toHaveText(["Первый шаг", "Второй шаг"]);
    await expect(article.getByRole("note")).toContainText("Проверочное предупреждение");
    await expect(article.locator("img[src*='/site-media/guides/']")).toBeVisible();
    await expect(
      page.getByRole("contentinfo").getByRole("link", { name: "В походе" }),
    ).toHaveAttribute("href", "/guides");
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);

    // /guides#water opens that article.
    await open(page, "/guides#water");
    await expect(article.locator("ol > li").first()).toBeVisible();
    // An address cut in the middle of a letter: the articles, none of them opened.
    await page.goto("about:blank");
    await open(page, "/guides#%E0");
    await expect(article).toContainText("Как пить воду в походе");
    await expect(article.locator("ol > li").first()).toBeHidden();

    await open(page, "/en/guides");
    await expect(page.getByRole("heading", { level: 1, name: "On the trail" })).toBeVisible();
    await expect(main.getByRole("heading", { level: 2 })).toHaveText(["Tips"]);
    await expect(article).toContainText("Water on a hike");
    await open(page, "/ky/guides");
    await expect(page.getByRole("heading", { level: 1, name: "Жортуулда" })).toBeVisible();
    await article.locator("summary").click();
    await expect(article).toContainText("Макала орус тилинде көрсөтүлдү");
  });

  test("the admin deletes an article with its cover; the log has every action", async ({
    page,
  }) => {
    await signIn(page, "admin@e2e.kg");
    await open(page, "/admin/hike-guides");
    const tips = page.getByTestId("guides-tips").getByTestId("guide-row");
    const row = tips.filter({ hasText: "Как пить воду в походе" });
    expect(files()).toBe(1);
    await row.getByRole("button", { name: "Удалить" }).click();
    await expect(
      page.getByRole("alertdialog").getByRole("heading", {
        name: "Удалить статью «Как пить воду в походе»?",
      }),
    ).toBeVisible();
    await page.getByRole("alertdialog").getByRole("button", { name: "Удалить" }).click();
    await expect(page.getByText("Статья удалена")).toBeVisible();
    await expect(tips).toHaveCount(1);
    await expect.poll(files).toBe(0);
    expect((await guestGuides("ru")).ids).toEqual([]);

    expect(
      sql(`select string_agg(action, ',' order by action) from (select distinct action from public.admin_audit_log
             where action like 'hike_guide.%') a`),
    ).toBe(
      "hike_guide.create,hike_guide.delete,hike_guide.hide,hike_guide.reorder,hike_guide.update",
    );
  });
});

import { readFileSync } from "node:fs";
import { devices, expect, test, type Page } from "@playwright/test";
import { forgetLanguage, open, pickLanguage, rpcAs, signIn, sql } from "./support/helpers";

// The video guides (docs/tutorials.md): the skeleton page in three languages,
// the admin filling a guide with a video and a poster, the page playing it,
// YouTube links, hiding, order, deletion with its files, the log.

const PHOTO = readFileSync(new URL("../public/demo/kyrgyzstan.jpg", import.meta.url));
const { defaultBrowserType: _b, ...IPHONE } = devices["iPhone 15"];

/** A short WebM recorded in the browser, posted as MP4 (the test Chromium has no H.264). */
async function clip(page: Page): Promise<Buffer> {
  const b64 = await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 540;
    canvas.height = 960;
    const ctx = canvas.getContext("2d")!;
    const recorder = new MediaRecorder(canvas.captureStream(15), { mimeType: "video/webm" });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => chunks.push(e.data);
    const stopped = new Promise((r) => (recorder.onstop = r));
    recorder.start();
    const started = performance.now();
    await new Promise<void>((resolve) => {
      const draw = () => {
        const t = (performance.now() - started) / 1500;
        ctx.fillStyle = `hsl(${180 + t * 60}, 40%, 45%)`;
        ctx.fillRect(0, 0, 540, 960);
        ctx.fillStyle = "#fff";
        ctx.fillRect(100, 100 + t * 700, 120, 120);
        if (t < 1) requestAnimationFrame(draw);
        else resolve();
      };
      draw();
    });
    recorder.stop();
    await stopped;
    const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer());
    let s = "";
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s);
  });
  return Buffer.from(b64, "base64");
}

const files = () =>
  Number(
    sql(
      `select count(*) from storage.objects where bucket_id = 'site-media' and name like 'tutorials/%'`,
    ),
  );

/** The skeleton's guides in its order (20261202120000_cc_tutorials_v2.sql): travellers 1–9, organizers 10–16. */
const SKELETON = [
  "register",
  "find-tour",
  "tour-page",
  "send-request",
  "my-bookings",
  "telegram",
  "leave-review",
  "trip-with-friends",
  "language-currency",
  "become-organizer",
  "add-tour",
  "moderation",
  "departures",
  "manage-tours",
  "organizer-requests",
  "organizer-profile",
];

/** The seed skeleton: sixteen guides, no files, no extra guides. */
function resetTutorials() {
  sql(`delete from public.tutorial_videos where slug not in (${SKELETON.map((s) => `'${s}'`).join(",")});
    update public.tutorial_videos set title_ru = 'Как зарегистрироваться и войти',
      title_en = 'How to sign up and sign in' where slug = 'register';
    update public.tutorial_videos set video_url = null, youtube_url = null, poster_url = null,
      duration_seconds = null, is_active = true where true;
    update public.tutorial_videos set sort_order = array_position(array[${SKELETON.map((s) => `'${s}'`).join(",")}], slug)
      where true;
    delete from storage.objects where bucket_id = 'site-media' and name like 'tutorials/%';
    delete from public.admin_audit_log where action like 'tutorial.%';`);
}

test.describe("Video guides", () => {
  test.beforeAll(resetTutorials);
  test.afterAll(resetTutorials);

  test("the skeleton: sixteen guides «Скоро» in three languages, the footer link", async ({
    page,
  }) => {
    await open(page, "/tutorials");
    await expect(
      page.getByRole("heading", { level: 1, name: "Как пользоваться Tourricon" }),
    ).toBeVisible();
    // The footer has «Туристам» / «Организаторам» headings too: look in the page body.
    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { level: 2, name: "Туристам" })).toBeVisible();
    await expect(main.getByRole("heading", { level: 2, name: "Организаторам" })).toBeVisible();
    await expect(page.getByTestId("tutorial-soon")).toHaveCount(16);
    await expect(page.getByTestId("tutorial-play")).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 3 })).toHaveText([
      "Как зарегистрироваться и войти",
      "Как найти интересный тур",
      "Как посмотреть подробности тура",
      "Как отправить заявку организатору",
      "Мои заявки и переписка с организатором",
      "Как получать уведомления в Telegram",
      "Как оставить отзыв после тура",
      "Как поехать в тур с друзьями",
      "Язык сайта и валюта цен",
      "Как стать организатором",
      "Как организатору добавить тур",
      "Модерация: если тур отклонили",
      "Выезды: даты и места",
      "Мои туры: изменить, скрыть, удалить",
      "Как отвечать на заявки",
      "Профиль организатора и отзывы",
    ]);
    await expect(page.locator("#send-request")).toHaveCount(1);
    await expect(
      page.getByRole("contentinfo").getByRole("link", { name: "Видеоуроки" }),
    ).toHaveAttribute("href", "/tutorials");

    await pickLanguage(page, "English");
    await expect(page).toHaveURL(/\/en\/tutorials$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "How to use Tourricon" }),
    ).toBeVisible();
    await expect(page.getByRole("heading", { level: 3 }).first()).toHaveText(
      "How to sign up and sign in",
    );
    await open(page, "/ky/tutorials");
    await expect(
      page.getByRole("heading", { level: 1, name: "Tourricon кантип колдонулат" }),
    ).toBeVisible();
    await expect(page.getByRole("heading", { level: 3 }).first()).toHaveText(
      "Кантип катталуу жана кирүү керек",
    );
  });

  test("a non-admin cannot save, reorder or delete", async () => {
    const save = await rpcAs("aigul@e2e.kg", "admin_save_tutorial", {
      p_id: null,
      p_data: { title_ru: "x" },
    });
    expect(save.status).toBeGreaterThanOrEqual(400);
    expect(JSON.stringify(save.body)).toContain("admin_only");
    const del = await rpcAs("aigul@e2e.kg", "admin_delete_tutorial", {
      p_id: "00000000-0000-0000-0000-000000000000",
    });
    expect(JSON.stringify(del.body)).toContain("admin_only");
    const order = await rpcAs("aigul@e2e.kg", "admin_reorder_tutorials", { p_ids: [] });
    expect(JSON.stringify(order.body)).toContain("admin_only");
  });

  test("the admin fills a guide: video, poster, texts; the page plays it", async ({ page }) => {
    test.setTimeout(150_000);
    await signIn(page, "admin@e2e.kg");
    await open(page, "/admin/tutorials");
    await expect(page.getByRole("heading", { level: 1, name: "Видеоуроки" })).toBeVisible();
    await expect(page.getByTestId("tutorial-row")).toHaveCount(16);
    await expect(page.getByText("Скоро", { exact: true })).toHaveCount(16);

    // ---- Edit «Как зарегистрироваться и войти»: a video, a poster from it, an English title.
    const row = page.getByTestId("tutorial-row").filter({ hasText: "Как зарегистрироваться" });
    await row.getByRole("button", { name: "Изменить" }).click();
    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByRole("heading", { name: "Урок «Как зарегистрироваться и войти»" }),
    ).toBeVisible();
    await dialog.getByTestId("tutorial-video-input").setInputFiles({
      name: "register.mp4",
      mimeType: "video/mp4",
      buffer: await clip(page),
    });
    await expect(dialog.getByRole("button", { name: "Заменить видео" })).toBeVisible({
      timeout: 30_000,
    });
    expect(files()).toBe(1);
    // The duration was measured from the file.
    await expect(dialog.getByLabel("Длительность, секунд")).not.toHaveValue("");
    await dialog.getByRole("button", { name: "Взять кадр из видео" }).click();
    await expect(dialog.locator("img[src*='/site-media/tutorials/']")).toBeVisible({
      timeout: 30_000,
    });
    expect(files()).toBe(2);
    await dialog.getByLabel("Название * (EN)").fill("How to sign up on Tourricon");
    await dialog.getByRole("button", { name: "Сохранить" }).click();
    await expect(page.getByText("Урок сохранён")).toBeVisible();
    await expect(dialog).toBeHidden();
    await expect(row.getByText("Есть видео")).toBeVisible();
    expect(
      sql(`select (video_url like '%/site-media/tutorials/%')::text || ' ' || (poster_url like '%/site-media/tutorials/%')::text
             || ' ' || (duration_seconds >= 1)::text || ' ' || title_en
           from public.tutorial_videos where slug = 'register'`),
    ).toBe("true true true How to sign up on Tourricon");

    // ---- The page: the first card plays, the others are still «Скоро».
    await open(page, "/tutorials");
    await expect(page.getByTestId("tutorial-play")).toHaveCount(1);
    await expect(page.getByTestId("tutorial-soon")).toHaveCount(15);
    await page.getByTestId("tutorial-play").click();
    const video = page.locator("video[src*='/site-media/tutorials/']");
    await expect(video).toBeVisible();
    await expect
      .poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState))
      .toBeGreaterThan(0);
    await open(page, "/en/tutorials");
    await expect(page.getByRole("heading", { level: 3 }).first()).toHaveText(
      "How to sign up on Tourricon",
    );
    // JSON-LD: one VideoObject with the file.
    const ld = await page.locator("script[type='application/ld+json']").allTextContents();
    expect(ld.join(" ")).toContain('"VideoObject"');
    expect(ld.join(" ")).toContain("/site-media/tutorials/");

    // ---- Replacing the poster by hand removes the old file; the YouTube link.
    await open(page, "/admin/tutorials");
    await page
      .getByTestId("tutorial-row")
      .filter({ hasText: "Как найти интересный тур" })
      .getByRole("button", { name: "Изменить" })
      .click();
    await dialog.getByLabel("Или ссылка на YouTube").fill("https://vimeo.com/12345");
    await dialog.getByRole("button", { name: "Сохранить" }).click();
    await expect(dialog.getByRole("alert")).toContainText("Ссылка на YouTube");
    await dialog.getByLabel("Или ссылка на YouTube").fill("https://youtu.be/dQw4w9WgXcQ");
    await dialog.getByLabel("Длительность, секунд").fill("48");
    await dialog.getByRole("button", { name: "Сохранить" }).click();
    await expect(page.getByText("Урок сохранён")).toBeVisible();
    await expect(
      page
        .getByTestId("tutorial-row")
        .filter({ hasText: "Как найти интересный тур" })
        .getByText("Есть видео"),
    ).toBeVisible();
    await open(page, "/tutorials");
    await expect(page.getByTestId("tutorial-play")).toHaveCount(2);
    await page.getByTestId("tutorial-play").nth(1).click();
    await expect(
      page.locator("iframe[src*='youtube-nocookie.com/embed/dQw4w9WgXcQ']"),
    ).toBeVisible();

    // ---- Hiding, order, a new guide, deleting it with its files.
    await open(page, "/admin/tutorials");
    const rows = page.getByTestId("tutorial-row");
    await rows.nth(5).getByRole("switch").click();
    await expect(rows.nth(5).getByText("Скрыт")).toBeVisible();
    await rows.nth(1).getByRole("button", { name: "Выше" }).click();
    await expect(rows.nth(0)).toContainText("Как найти интересный тур");
    expect(sql(`select slug from public.tutorial_videos order by sort_order limit 1`)).toBe(
      "find-tour",
    );

    await page.getByRole("button", { name: "Добавить урок" }).click();
    await dialog.getByLabel("Название * (RU)").fill("Как сменить язык");
    await dialog.getByLabel("Раздел").selectOption("organizer");
    await dialog.getByTestId("tutorial-poster-input").setInputFiles({
      name: "poster.jpg",
      mimeType: "image/jpeg",
      buffer: PHOTO,
    });
    await expect(dialog.locator("img[src*='/site-media/tutorials/']")).toBeVisible({
      timeout: 30_000,
    });
    const before = files();
    await dialog.getByRole("button", { name: "Добавить", exact: true }).click();
    await expect(page.getByText("Урок добавлен")).toBeVisible();
    await expect(rows).toHaveCount(17);
    await expect(rows.nth(16)).toContainText("Как сменить язык");
    await rows.nth(16).getByRole("button", { name: "Удалить" }).click();
    await page.getByRole("button", { name: "Удалить", exact: true }).last().click();
    await expect(page.getByText("Урок удалён")).toBeVisible();
    await expect(rows).toHaveCount(16);
    await expect.poll(files).toBe(before - 1);

    // Russian again after /en/tutorials above (docs/i18n.md, «Запомненный язык»).
    await forgetLanguage(page);
    await open(page, "/tutorials");
    await expect(page.getByRole("heading", { level: 3 })).toHaveCount(15);
    await expect(page.getByRole("heading", { level: 3 }).first()).toHaveText(
      "Как найти интересный тур",
    );

    // ---- The log.
    expect(
      sql(`select string_agg(action, ',' order by action) from (select distinct action from public.admin_audit_log
             where action like 'tutorial.%') a`),
    ).toBe("tutorial.create,tutorial.delete,tutorial.reorder,tutorial.update");
  });

  test.describe("iPhone 15", () => {
    test.use(IPHONE);
    test("one column, no horizontal scroll", async ({ page }) => {
      await open(page, "/tutorials");
      await expect(
        page.getByRole("heading", { level: 1, name: "Как пользоваться Tourricon" }),
      ).toBeVisible();
      const cards = page.getByRole("heading", { level: 3 });
      const first = await cards.nth(0).boundingBox();
      const second = await cards.nth(1).boundingBox();
      expect(second!.y).toBeGreaterThan(first!.y + 100);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(1);
    });
  });
});

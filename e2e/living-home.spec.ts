import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { open, rpcFromPage, signIn, sql } from "./support/helpers";

// The living home page in the admin panel (docs/living-home.md): the hero
// background — a photo or a video — with its history, and category photos in
// «Справочники → Категории». What the admin saves is what get_hero_data gives.

const smallPhoto = readFileSync(new URL("../public/demo/kyrgyzstan.jpg", import.meta.url));

/** A JPEG of the given size, drawn in the browser. */
async function jpeg(page: Page, width: number, height: number): Promise<Buffer> {
  const b64 = await page.evaluate(
    async ({ width, height }) => {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d")!;
      const g = ctx.createLinearGradient(0, 0, width, height);
      g.addColorStop(0, "#2f6f73");
      g.addColorStop(1, "#e8c07d");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, width, height);
      const blob = await new Promise<Blob>((r) => canvas.toBlob((b) => r(b!), "image/jpeg", 0.8));
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let s = "";
      for (const b of bytes) s += String.fromCharCode(b);
      return btoa(s);
    },
    { width, height },
  );
  return Buffer.from(b64, "base64");
}

/**
 * A short Full HD clip recorded in the browser. The test Chromium has no H.264,
 * so the clip is WebM handed over as an MP4: the browser plays it by its
 * content, and the checks (type, size, length, frame) run as for a real MP4.
 */
async function clip(page: Page): Promise<Buffer> {
  const b64 = await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 1920;
    canvas.height = 1080;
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
        ctx.fillRect(0, 0, 1920, 1080);
        ctx.fillStyle = "#fff";
        ctx.fillRect(200 + t * 1200, 500, 120, 120);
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

const unsplash = (page: Page) =>
  page.route("https://images.unsplash.com/**", (r) =>
    r.fulfill({ body: smallPhoto, contentType: "image/jpeg" }),
  );

const heroFiles = () =>
  sql(`select count(*) from storage.objects where bucket_id = 'site-media' and name like 'hero/%'`);

/** Back to the seeded background (the oldest row) and categories without photos. */
const resetHero = () =>
  sql(`delete from public.site_hero_media
         where id <> (select id from public.site_hero_media order by created_at limit 1);
       update public.site_hero_media set is_active = true where not is_active;
       update public.categories set cover_url = null, cover_alt_ru = null, cover_alt_en = null,
         cover_focal_x = 50, cover_focal_y = 50 where cover_url is not null;`);

test.describe("Living home in the admin panel", () => {
  test.beforeAll(resetHero);
  test.afterAll(resetHero);

  test("an admin uploads a video background, makes it active, then deletes it", async ({
    page,
  }) => {
    await unsplash(page);
    await signIn(page, "admin@e2e.kg");
    await open(page, "/admin/home");
    await expect(page.getByRole("heading", { level: 1, name: "Главная страница" })).toBeVisible();
    // The seeded background: the first photo of the old hero.
    const current = page.getByRole("region", { name: "Сейчас на главной" });
    await expect(current.getByText("Заснеженные пики Тянь-Шаня в ущелье Ала-Арча")).toBeVisible();
    await expect(page.getByRole("row")).toHaveCount(2);
    await expect(page.getByRole("row").nth(1).getByText("На главной")).toBeVisible();

    // A photo that is too narrow: a friendly message, nothing uploaded.
    const files = Number(heroFiles());
    await page.locator("input[name=hero-photo]").setInputFiles({
      name: "small.jpg",
      mimeType: "image/jpeg",
      buffer: smallPhoto,
    });
    const photoForm = page.getByRole("form", { name: "Новый фон: фото" });
    await expect(
      photoForm.getByText("Фото 1600 пикселей в ширину — нужно не меньше 1920"),
    ).toBeVisible();
    // A big enough one uploads; «Отмена» removes it again.
    await photoForm.locator("input[name=hero-image]").setInputFiles({
      name: "wide.jpg",
      mimeType: "image/jpeg",
      buffer: await jpeg(page, 2400, 1350),
    });
    await expect(photoForm.getByRole("button", { name: "Заменить" }).first()).toBeVisible();
    // WebP with its 1600 and 800 px copies for phones.
    expect(Number(heroFiles())).toBe(files + 3);
    expect(
      sql(
        `select string_agg(regexp_replace(name, '^hero/[0-9a-f-]{36}', ''), ',' order by name)
         from storage.objects where bucket_id = 'site-media' and name ~ '^hero/[0-9a-f-]{36}-'`,
      ),
    ).toBe("-1600w.webp,-2400w.webp,-800w.webp");
    await photoForm.getByRole("button", { name: "Отмена" }).click();
    await expect(photoForm).toHaveCount(0);
    await expect.poll(() => Number(heroFiles())).toBe(files);

    // A video: the poster is taken from it right away.
    await page.locator("input[name=hero-video]").setInputFiles({
      name: "clip.mp4",
      mimeType: "video/mp4",
      buffer: await clip(page),
    });
    const form = page.getByRole("form", { name: "Новый фон: видео" });
    await expect(form.getByRole("button", { name: "Взять кадр из видео" })).toBeVisible();
    await expect(form.locator("img[src*='/site-media/hero/']").first()).toBeVisible({
      timeout: 20_000,
    });
    // The video, and the poster with its two copies.
    expect(Number(heroFiles())).toBe(files + 4);

    // Saving without a description is refused in the form.
    await form.getByRole("button", { name: "Сохранить" }).click();
    await expect(form.getByText("Опишите фон по-русски")).toBeVisible();

    await form.getByLabel(/Описание фона \(RU\)/).fill("Облака над Сон-Кулем");
    await form.getByLabel("Место (RU)").fill("Сон-Куль, Нарынская область");
    await form.getByLabel("Ссылка места").fill("/tours?q=Сон-Куль");
    // The focal point: a click on the computer preview, near the right edge.
    const desktop = form.getByRole("button", { name: /^Предпросмотр: Компьютер/ });
    const box = (await desktop.boundingBox())!;
    await desktop.click({ position: { x: box.width * 0.9, y: box.height * 0.3 } });
    await expect(desktop).not.toHaveAttribute("aria-label", /50% × 50%/);
    // The place label is in both previews.
    await expect(form.getByText("Сон-Куль, Нарынская область", { exact: true })).toHaveCount(2);
    await expect(form.getByLabel("Сделать активным")).toBeChecked();
    await form.getByRole("button", { name: "Сохранить" }).click();
    await expect(page.getByText("Фон сохранён и уже на главной")).toBeVisible();

    const saved = sql(
      `select kind || '|' || alt_ru || '|' || place_href || '|' || (focal_x > 60) || '|' ||
         (poster_url like '%/site-media/hero/%-2400w.webp') from public.site_hero_media where is_active`,
    );
    expect(saved).toBe("video|Облака над Сон-Кулем|/tours?q=Сон-Куль|true|true");
    const hero = await rpcFromPage(page, "get_hero_data", { p_lang: "en" });
    expect(hero.body?.["media"]).toMatchObject({
      kind: "video",
      alt: "Облака над Сон-Кулем",
      place_label: "Сон-Куль, Нарынская область",
    });
    expect(
      sql(
        `select string_agg(action, ',' order by action) from public.admin_audit_log where action like 'hero_media.%'`,
      ),
    ).toBe("hero_media.activate,hero_media.create");

    // History: the video is on the home page; the seeded photo goes back.
    await expect(current.getByText("Облака над Сон-Кулем").first()).toBeVisible();
    const videoRow = page.getByRole("row", { name: /Облака над Сон-Кулем/ });
    const seedRow = page.getByRole("row", { name: /Заснеженные пики/ });
    await expect(videoRow.getByText("На главной")).toBeVisible();
    await expect(videoRow.getByRole("button", { name: "Удалить" })).toHaveCount(0);
    await seedRow.getByRole("button", { name: "Сделать активным" }).click();
    await expect(page.getByText("Фон теперь на главной")).toBeVisible();
    await expect(seedRow.getByText("На главной")).toBeVisible();

    // Deleting the video removes its files too.
    await videoRow.getByRole("button", { name: "Удалить" }).click();
    const dialog = page.getByRole("alertdialog", { name: "Удалить фон?" });
    await dialog.getByRole("button", { name: "Удалить" }).click();
    await expect(page.getByText("Фон удалён")).toBeVisible();
    await expect(videoRow).toHaveCount(0);
    await expect.poll(() => Number(heroFiles())).toBe(files);

    // The log names the background and the actions in Russian.
    await open(page, "/admin/log");
    await expect(page.getByRole("cell", { name: "Фон главной удалён" })).toBeVisible();
    await expect(page.getByRole("cell", { name: "Фон главной сменён" }).first()).toBeVisible();
  });

  test("a browser that cannot take a frame (like Safari on iPhone): a message, the cover by hand", async ({
    page,
  }) => {
    // Seeks to a moment of the video never end, as in Safari on iPhone, where the
    // frame was waited for for ever and the cover stayed on «Проверяем файл…».
    // Seeks to the very end still work: the check reads the clip's length that way.
    await page.addInitScript(() => {
      const d = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "currentTime")!;
      Object.defineProperty(HTMLMediaElement.prototype, "currentTime", {
        configurable: true,
        get: d.get,
        set(v: number) {
          if (v > 1e6) d.set!.call(this, v);
        },
      });
    });
    await unsplash(page);
    await signIn(page, "admin@e2e.kg");
    await open(page, "/admin/home");
    const files = Number(heroFiles());
    await page.locator("input[name=hero-video]").setInputFiles({
      name: "clip.mp4",
      mimeType: "video/mp4",
      buffer: await clip(page),
    });
    const form = page.getByRole("form", { name: "Новый фон: видео" });
    // The video uploads; the cover gives up after its time limit and says what to do.
    await expect(
      form.getByText("Не получилось взять кадр из видео на этом устройстве", { exact: false }),
    ).toBeVisible({ timeout: 30_000 });
    await expect(form.getByText("Проверяем файл…")).toHaveCount(0);
    expect(await page.evaluate(() => document.querySelectorAll("body > video").length)).toBe(0);
    expect(Number(heroFiles())).toBe(files + 1);

    // «Выбрать файл» works again: a cover of its own, then the background saves.
    await form.locator("input[name=hero-poster]").setInputFiles({
      name: "cover.jpg",
      mimeType: "image/jpeg",
      buffer: await jpeg(page, 2400, 1350),
    });
    await expect(form.locator("img[src*='/site-media/hero/']").first()).toBeVisible({
      timeout: 20_000,
    });
    await form.getByLabel(/Описание фона \(RU\)/).fill("Видео без кадра");
    await form.getByLabel("Сделать активным").uncheck();
    await form.getByRole("button", { name: "Сохранить" }).click();
    await expect(page.getByText("Фон сохранён", { exact: false })).toBeVisible();
    expect(
      sql(
        `select kind || '|' || (poster_url like '%/site-media/hero/%-2400w.webp')
         from public.site_hero_media where alt_ru = 'Видео без кадра'`,
      ),
    ).toBe("video|true");
    sql(`delete from public.site_hero_media where alt_ru = 'Видео без кадра'`);
  });

  test("an admin gives a category its own photo, then removes it", async ({ page }) => {
    await signIn(page, "admin@e2e.kg");
    await open(page, "/admin/references");
    await expect(
      page.getByText("Фото показывается на главной, когда посетитель нажимает на категорию"),
    ).toBeVisible();
    await expect(
      page.getByText("Порядок категорий здесь = порядок в лентах на главной"),
    ).toBeVisible();
    const row = page.getByRole("row", { name: /Озёра/ });
    await expect(row.getByText(/^(Из тура|Нет)$/)).toBeVisible();
    const before = await row.getByText(/^(Из тура|Нет)$/).innerText();

    await row.getByRole("button", { name: "Фото: Озёра" }).click();
    const dialog = page.getByRole("dialog", { name: "Фото: Озёра" });
    await dialog.locator("input[type=file]").setInputFiles({
      name: "lake.jpg",
      mimeType: "image/jpeg",
      buffer: await jpeg(page, 2000, 1200),
    });
    await expect(dialog.getByRole("button", { name: "Заменить фото" })).toBeVisible();
    await dialog.getByRole("button", { name: "Сохранить" }).click();
    await expect(dialog.getByText("Опишите фото по-русски")).toBeVisible();
    await dialog.getByLabel(/Описание фото \(RU\)/).fill("Озеро Сон-Куль летом");
    const frame = dialog.getByRole("button", { name: /^Точка фокуса/ });
    const box = (await frame.boundingBox())!;
    await frame.click({ position: { x: box.width * 0.2, y: box.height * 0.8 } });
    await dialog.getByRole("button", { name: "Сохранить" }).click();
    await expect(page.getByText("Фото категории сохранено")).toBeVisible();
    await expect(row.getByText("Своё фото")).toBeVisible();

    const lakes = "82b6b7c4-a376-48a7-a066-45b8c9b20e9b";
    expect(
      sql(
        `select cover_alt_ru || '|' || (cover_focal_x < 40) || '|' || (cover_focal_y > 60) from public.categories where id = '${lakes}'`,
      ),
    ).toBe("Озеро Сон-Куль летом|true|true");
    const hero = await rpcFromPage(page, "get_hero_data", { p_lang: "ru" });
    const lake = (hero.body?.["categories"] as { id: string }[]).find((c) => c.id === lakes);
    expect(lake).toMatchObject({ photo_source: "category", photo_alt: "Озеро Сон-Куль летом" });
    const file = sql(
      `select substring(cover_url from '/site-media/(.*)$') from public.categories where id = '${lakes}'`,
    );
    const copies = file.replace(/-2400w\.webp$/, "-%w.webp");
    expect(file).toMatch(/^categories\/[0-9a-f-]{36}-2400w\.webp$/);
    expect(sql(`select count(*) from storage.objects where name like '${copies}'`)).toBe("3");

    // Removing: the tour photo (or none) is back, the file is gone.
    await row.getByRole("button", { name: "Фото: Озёра" }).click();
    await dialog.getByRole("button", { name: "Убрать фото" }).click();
    await dialog.getByRole("button", { name: "Сохранить" }).click();
    await expect(page.getByText("Фото категории убрано")).toBeVisible();
    await expect(row.getByText(before, { exact: true })).toBeVisible();
    await expect
      .poll(() => sql(`select count(*) from storage.objects where name like '${copies}'`))
      .toBe("0");
    expect(sql(`select count(*) from public.admin_audit_log where action = 'category.cover'`)).toBe(
      "2",
    );
  });

  test("only admins open the page or call the functions", async ({ page }) => {
    await signIn(page, "aigul@e2e.kg");
    await open(page, "/admin/home");
    await expect(page.getByRole("heading", { name: "Главная страница" })).toHaveCount(0);
    const res = await rpcFromPage(page, "admin_upsert_hero_media", { p_data: { kind: "image" } });
    expect(String(res.body?.["message"])).toMatch(/^admin_only:/);
  });
});

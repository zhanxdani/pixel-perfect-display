import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { open, signIn, sql } from "./support/helpers";

// Contests in the public site (docs/contests.md): the list, the contest page,
// the entry page, sending a photo, Instagram in the profile and «Мои конкурсы».

const CONTEST = "ec000000-0000-0000-0000-000000000001";
const ENTRY = "ec100000-0000-0000-0000-00000000000";
const ADMIN = "e0000000-0000-0000-0000-000000000001";
const ALTYN = "e0000000-0000-0000-0000-000000000002";
const AIGUL = "e0000000-0000-0000-0000-000000000003";
const TREK = "e0000000-0000-0000-0000-000000000004";
const NURBEK = "e0000000-0000-0000-0000-000000000005";
const ALA_ARCHA = "e2000000-0000-0000-0000-000000000001";
const PHOTO = fileURLToPath(new URL("../public/demo/kyrgyzstan.jpg", import.meta.url)); // 1600×1000

test.describe("Contests", () => {
  test.beforeAll(() => {
    sql(`
      insert into public.contests (id, slug, status, title, short_description, rules, prizes, cover_url,
        announced_at, entries_open_at, entries_close_at, voting_open_at, voting_close_at, results_due_at,
        require_instagram_handle, min_photo_width, require_adult, premoderate_entries,
        min_voter_account_age_days, max_likes_per_user, comment_weight, min_comment_length)
      values ('${CONTEST}', 'e2e-nature', 'accepting', 'Лучшее фото природы', 'Горы, озёра и джайлоо',
        E'Одна работа от участника.\\nТолько свои снимки.', E'1 место — тур на Сон-Куль\\n2 место — фотопечать',
        '/demo/kyrgyzstan.jpg', now() - interval '10 days', now() - interval '5 days', now() + interval '5 days',
        now() - interval '5 days', now() + interval '10 days', now() + interval '12 days',
        true, 1600, true, true, 0, 5, 0.5, 20);
      insert into public.contest_translations (contest_id, lang, title, short_description)
      values ('${CONTEST}', 'en', 'Best nature photo', 'Mountains, lakes and pastures');
      insert into public.contest_entries (id, contest_id, user_id, photo_url, photo_width, photo_height,
        title, story, location_id, status, approved_at, instagram_handle_snapshot)
      values
        ('${ENTRY}1', '${CONTEST}', '${ADMIN}', '/demo/kyrgyzstan.jpg', 1600, 1000, 'Утро в Ала-Арче',
          'Встал в пять утра, чтобы поймать туман.', '${ALA_ARCHA}', 'approved', now() - interval '3 days', 'tourricon'),
        ('${ENTRY}2', '${CONTEST}', '${ALTYN}', '/demo/kyrgyzstan.jpg', 1600, 1000, 'Пики после дождя',
          null, null, 'approved', now() - interval '2 days', null),
        ('${ENTRY}3', '${CONTEST}', '${TREK}', '/demo/kyrgyzstan.jpg', 1600, 1000, 'Табун у озера',
          null, null, 'approved', now() - interval '1 day', null);
    `);
  });

  // Other specs see the users as they were.
  test.afterAll(() => {
    sql(`
      delete from public.contests where id = '${CONTEST}';
      delete from storage.objects where bucket_id = 'contest-entries';
      update public.profiles set instagram_handle = null where id in ('${AIGUL}', '${NURBEK}');
    `);
  });

  test("a guest sees the list, the contest, the gallery and an entry", async ({ page }) => {
    await open(page, "/");
    await expect(page.getByRole("link", { name: "Конкурсы" }).first()).toBeVisible();
    const banner = page.getByRole("region", { name: "Конкурс" });
    await expect(banner.getByText("Лучшее фото природы")).toBeVisible();
    await expect(banner.getByText("Участвовать")).toBeVisible();

    await open(page, "/contests");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Конкурсы Tourricon");
    await expect(page.getByRole("tab", { name: "Идут сейчас" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(page.getByText("Приз: 1 место — тур на Сон-Куль")).toBeVisible();
    await page.getByRole("link", { name: /Лучшее фото природы/ }).click();

    await expect(page).toHaveURL(/\/contests\/e2e-nature$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Лучшее фото природы");
    await expect(page.getByText("Приём работ").first()).toBeVisible();
    await expect(page.getByText("Войдите, чтобы участвовать и голосовать")).toBeVisible();
    await expect(page.getByRole("link", { name: /Утро в Ала-Арче/ })).toBeVisible();
    await expect(page.getByRole("link", { name: /Табун у озера/ })).toBeVisible();

    // Liking needs an account.
    await page
      .getByRole("button", { name: /^Нравится/ })
      .first()
      .click();
    await expect(page.getByRole("dialog").getByText("Войдите, чтобы голосовать")).toBeVisible();
    await page.keyboard.press("Escape");

    await page.getByRole("link", { name: /Утро в Ала-Арче/ }).click();
    await expect(page).toHaveURL(/\/contests\/e2e-nature\/entries\//);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Утро в Ала-Арче");
    await expect(page.getByText("Встал в пять утра")).toBeVisible();
    await expect(page.getByRole("link", { name: /Туры в это место/ })).toHaveAttribute(
      "href",
      /\/tours\?q=/,
    );
    await expect(page.getByRole("link", { name: "@tourricon" })).toHaveAttribute(
      "rel",
      "noopener nofollow ugc",
    );
    await expect(page.getByText("Войдите, чтобы комментировать")).toBeVisible();
    await expect(page).toHaveTitle("Утро в Ала-Арче — Лучшее фото природы");

    // The English site shows the translation.
    await open(page, "/en/contests");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tourricon contests");
    await expect(page.getByText("Best nature photo")).toBeVisible();
  });

  test("a voter saves Instagram, likes and comments", async ({ page }) => {
    await signIn(page, "nurbek@e2e.kg");
    await open(page, "/contests/e2e-nature");
    await expect(page.getByText("Осталось голосов: 5")).toBeVisible();

    const like = page.getByRole("button", { name: /^Нравится/ }).first();
    await expect(like).toHaveAttribute("aria-pressed", "false");
    await like.click();
    await expect(like).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByText("Осталось голосов: 4")).toBeVisible();
    expect(sql(`select count(*) from public.contest_votes where user_id = '${NURBEK}'`)).toBe("1");

    await open(page, `/contests/e2e-nature/entries/${ENTRY}2`);
    await expect(
      page.getByText("Комментарии от 20 символов учитываются в конкурсе (один от человека)"),
    ).toBeVisible();
    await page.getByLabel("Ваш комментарий").fill("Отличный свет и красивые облака над пиками!");
    await page.getByRole("button", { name: "Отправить", exact: true }).click();
    // In the list, not on the page: the field holds the same text until the comment is saved.
    await expect(
      page.getByRole("listitem").filter({ hasText: "Отличный свет и красивые облака над пиками!" }),
    ).toBeVisible();
    expect(
      sql(`select counted_comments_count from public.contest_entries where id = '${ENTRY}2'`),
    ).toBe("1");

    // Own comment: editable for 15 minutes.
    await page.getByRole("button", { name: "Изменить" }).click();
    await page
      .getByRole("textbox", { name: "Ваш комментарий" })
      .last()
      .fill("Отличный свет и облака!");
    await page.getByRole("button", { name: "Сохранить" }).click();
    await expect(page.getByText("Отличный свет и облака!")).toBeVisible();
    await expect(page.getByText("изменён")).toBeVisible();

    // The Instagram form on the contest page.
    await open(page, "/contests/e2e-nature");
    await expect(page.getByText("Чтобы участвовать, укажите свой Instagram.")).toBeVisible();
    await page.getByLabel("Ваш Instagram").fill("@nurbek.photo");
    await page.getByRole("button", { name: "Сохранить" }).click();
    await expect(page.getByRole("link", { name: "Участвовать" })).toBeVisible();
    expect(sql(`select instagram_handle from public.profiles where id = '${NURBEK}'`)).toBe(
      "nurbek.photo",
    );
  });

  test("a participant sends a photo and withdraws it in the cabinet", async ({ page }) => {
    sql(`update public.profiles set instagram_handle = 'nurbek.photo' where id = '${NURBEK}'`);
    await signIn(page, "aigul@e2e.kg");

    // Instagram in the profile; someone else's handle is refused.
    await open(page, "/account/profile");
    const profileInput = page.locator("#instagram-profile");
    const profileSave = page
      .locator("form", { has: profileInput })
      .getByRole("button", { name: "Сохранить" });
    await profileInput.fill("nurbek.photo");
    await profileSave.click();
    await expect(
      page.getByText(
        "Этот Instagram уже указан у другого пользователя. Если это ваш аккаунт — напишите нам",
      ),
    ).toBeVisible();
    await profileInput.fill("aigul.travel");
    await profileSave.click();
    await expect(page.getByText("Instagram сохранён")).toBeVisible();

    await open(page, "/contests/e2e-nature");
    await page.getByRole("link", { name: "Участвовать" }).click();
    await expect(page).toHaveURL(/\/contests\/e2e-nature\/submit$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Участие в конкурсе");

    // A photo uploaded and left behind is removed.
    await page.locator("#contest-photo").setInputFiles(PHOTO);
    await expect(page.getByText(/Фото загружено/)).toBeVisible();
    const objects = () =>
      sql(`select count(*) from storage.objects
           where bucket_id = 'contest-entries' and name like '${CONTEST}/${AIGUL}/%'`);
    expect(objects()).toBe("1");
    await page.getByRole("link", { name: "Лучшее фото природы" }).first().click();
    await expect(page).toHaveURL(/\/contests\/e2e-nature$/);
    await expect.poll(objects).toBe("0");

    await page.getByRole("link", { name: "Участвовать" }).click();
    await page.locator("#contest-photo").setInputFiles(PHOTO);
    await expect(page.getByText(/Фото загружено/)).toBeVisible();
    await page.getByRole("button", { name: "Отправить работу" }).click();
    await expect(page.getByText("Укажите название")).toBeVisible();

    await page.getByLabel("Название").fill("Каракол на рассвете");
    await page.getByLabel("Ссылка на пост в Instagram").fill("https://example.com/post");
    await expect(page.getByText(/Ссылка должна вести на пост/)).toBeVisible();
    await page
      .getByLabel("Ссылка на пост в Instagram")
      .fill("https://www.instagram.com/p/Cabc123/");
    await page.getByRole("combobox", { name: "Место съёмки" }).click();
    await page.getByPlaceholder("Найти место").fill("Кар");
    await page.getByRole("option", { name: "Каракол" }).click();
    await page.locator("#consent-rules").check();
    await page.locator("#consent-license").check();
    await page.locator("#consent-adult").check();
    await page.getByRole("button", { name: "Отправить работу" }).click();
    await expect(
      page.getByRole("heading", { name: "Работа отправлена на модерацию" }),
    ).toBeVisible();
    expect(
      sql(`select status || ' ' || title || ' ' || (location_id is not null) || ' ' || (photo_path is not null)
           from public.contest_entries where user_id = '${AIGUL}'`),
    ).toBe("pending Каракол на рассвете true true");
    expect(objects()).toBe("1");

    // The contest page shows the entry and its status.
    await page.getByRole("link", { name: "Смотреть галерею" }).click();
    await expect(page.getByText("Ваша работа")).toBeVisible();
    await expect(page.getByText("На модерации").first()).toBeVisible();

    // «Мои конкурсы»: withdrawing.
    await open(page, "/account/contests");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Мои конкурсы");
    await expect(page.getByText("Каракол на рассвете")).toBeVisible();
    await page.getByRole("button", { name: "Отозвать работу" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Отозвать" }).click();
    await expect(page.getByText("Работа отозвана")).toBeVisible();
    await expect(page.getByText("Отозвана", { exact: true })).toBeVisible();
    expect(sql(`select status from public.contest_entries where user_id = '${AIGUL}'`)).toBe(
      "withdrawn",
    );
  });
});

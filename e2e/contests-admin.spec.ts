import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";
import { expect, test, type Page } from "@playwright/test";
import { open, PASSWORD, rpcFromPage, signIn, signOut, sql, SUPABASE_URL } from "./support/helpers";

// Contests end to end (docs/contests.md, «Админка» and «Письма»): the admin
// creates and runs a contest, a participant sends a photo, voters like and
// comment, the admin annuls likes and publishes the results; the emails go
// out through the Edge Function with a stand-in for Resend.

test.describe.configure({ mode: "serial" });

const SLUG = "e2e-admin-mountains";
const PHOTO = fileURLToPath(new URL("../public/demo/kyrgyzstan.jpg", import.meta.url)); // 1600×1000
const USERS = {
  author: {
    id: "ec200000-0000-0000-0000-000000000001",
    email: "contest-author@e2e.kg",
    name: "Aidai",
    age: "60 days",
  },
  voter: {
    id: "ec200000-0000-0000-0000-000000000002",
    email: "contest-voter@e2e.kg",
    name: "Nurlan",
    age: "3 days",
  },
  young: {
    id: "ec200000-0000-0000-0000-000000000003",
    email: "contest-young@e2e.kg",
    name: "Bek",
    age: "2 hours",
  },
  mobile: {
    id: "ec200000-0000-0000-0000-000000000004",
    email: "contest-mobile@e2e.kg",
    name: "Asel",
    age: "60 days",
  },
} as const;

/** "YYYY-MM-DDTHH:mm" in Bishkek (UTC+6), `hours` from now, for datetime-local fields. */
const bishkek = (hours: number) =>
  new Date(Date.now() + (hours + 6) * 3600_000).toISOString().slice(0, 16);

/** A solid PNG of the given size (a photo that is too small). */
function png(width: number, height: number): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf: Buffer) => {
    let c = 0xffffffff;
    for (const b of buf) c = crcTable[(c ^ b) & 0xff]! ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.alloc(1 + width * 3, 0x6a);
  row[0] = 0;
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const contestId = () => sql(`select id from public.contests where slug = '${SLUG}'`);
const entryOf = (userId: string) =>
  sql(
    `select id from public.contest_entries where user_id = '${userId}' and contest_id = (select id from public.contests where slug = '${SLUG}') order by created_at limit 1`,
  );
const score = (entryId: string) =>
  sql(
    `select likes_count || ' ' || counted_comments_count || ' ' || score::float8 from public.contest_entries where id = '${entryId}'`,
  );

async function noHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

test.describe("Contests: admin, participants, emails", () => {
  test.beforeAll(() => {
    const values = Object.values(USERS)
      .map(
        (u) =>
          `('${u.id}', '${u.email}', '${PASSWORD}', '{"name": "${u.name}"}', now(), now() - interval '${u.age}')`,
      )
      .join(",\n");
    sql(`
      insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at, created_at)
      values ${values};
      update public.profiles set instagram_handle = 'asel.travels' where id = '${USERS.mobile.id}';
    `);
  });

  test.afterAll(() => {
    sql(`
      delete from public.contests where slug in ('${SLUG}', '${SLUG}-2');
      delete from storage.objects where bucket_id = 'contest-entries';
      delete from public.admin_audit_log where entity_id in (${Object.values(USERS)
        .map((u) => `'${u.id}'`)
        .join(", ")});
      delete from auth.users where id in (${Object.values(USERS)
        .map((u) => `'${u.id}'`)
        .join(", ")});
    `);
  });

  test("1) the admin creates a contest with an English version and opens entries", async ({
    page,
  }) => {
    await signIn(page, "admin@e2e.kg");
    await open(page, "/admin/contests");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Конкурсы");
    await page.getByRole("link", { name: "Создать конкурс" }).click();
    await expect(page.getByRole("heading", { name: "Новый конкурс" })).toBeVisible();

    // Основное: Russian texts, the slug follows the title.
    await page.locator("#contest-ru-title").fill("Горы Кыргызстана");
    await expect(page.locator("#contest-slug")).toHaveValue("gory-kyrgyzstana");
    await page.locator("#contest-slug").fill(SLUG);
    await page.locator("#contest-ru-short").fill("Покажите горы, какими вы их увидели");
    await page.locator("#contest-ru-rules").fill("Одна работа от участника.\nТолько свои снимки.");
    await page
      .locator("#contest-ru-prizes")
      .fill("1 место — тур на Сон-Куль\n2 место — фотопечать");
    await page.getByRole("tab", { name: "English" }).click();
    await page.locator("#contest-en-title").fill("Mountains of Kyrgyzstan");
    await page.locator("#contest-en-short").fill("Show the mountains the way you saw them");
    await page.locator("#contest-en-rules").fill("One entry per person.\nOnly your own photos.");
    await page
      .locator("#contest-en-prizes")
      .fill("1st place — a Son-Kul tour\n2nd place — a print");

    // Даты in Bishkek time; a wrong order is caught.
    await page.getByRole("tab", { name: "Даты" }).click();
    await expect(page.getByText("Всё время — бишкекское (UTC+6)")).toBeVisible();
    await page.locator("#contest-entries_open_at").fill(bishkek(2));
    await page.locator("#contest-entries_close_at").fill(bishkek(1));
    await page.locator("#contest-voting_open_at").fill(bishkek(3));
    await page.locator("#contest-voting_close_at").fill(bishkek(240));
    await page.getByRole("button", { name: "Создать конкурс" }).click();
    await expect(page.getByText("Конец приёма должен быть позже начала")).toBeVisible();
    await page.locator("#contest-entries_close_at").fill(bishkek(120));

    // Голосование and Подсчёт, with the live formula.
    await page.getByRole("tab", { name: "Голосование" }).click();
    await page.locator("#contest-min_voter_account_age_days").fill("1");
    await page.getByRole("tab", { name: "Подсчёт" }).click();
    await page.locator("#contest-comment_weight").fill("0.5");
    await expect(page.getByText("Балл = лайки × 1 + комментарии × 0.5 + жюри × 0")).toBeVisible();

    await page.getByRole("button", { name: "Создать конкурс" }).click();
    await expect(page).toHaveURL(/\/admin\/contests\/[0-9a-f-]{36}$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Горы Кыргызстана");
    await expect(page.getByText("Черновик", { exact: true })).toBeVisible();
    expect(
      sql(`select c.status || ' ' || t.title || ' ' || c.comment_weight::float8 || ' ' || c.min_voter_account_age_days
           from public.contests c join public.contest_translations t on t.contest_id = c.id and t.lang = 'en'
           where c.slug = '${SLUG}'`),
    ).toBe("draft Mountains of Kyrgyzstan 0.5 1");

    await page.getByRole("button", { name: "Открыть приём сейчас" }).click();
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Открыть приём сейчас" })
      .click();
    await expect(page.getByText("Приём работ открыт")).toBeVisible();
    await expect(page.getByText("Приём работ", { exact: true })).toBeVisible();
    expect(sql(`select status from public.contests where slug = '${SLUG}'`)).toBe("accepting");

    // The audit log shows the action with the contest's name.
    await open(page, "/admin/log?action=contest");
    await expect(page.getByRole("cell", { name: /Приём работ открыт/ })).toBeVisible();
    await expect(page.getByRole("link", { name: "Горы Кыргызстана" }).first()).toBeVisible();
  });

  test("2) a participant without Instagram sets it and sends a photo; a small photo is refused", async ({
    page,
  }) => {
    await signIn(page, USERS.author.email);
    await open(page, `/contests/${SLUG}`);
    await expect(page.getByText("Чтобы участвовать, укажите свой Instagram.")).toBeVisible();
    await page.getByLabel("Ваш Instagram").fill("@aidai.peaks");
    await page.getByRole("button", { name: "Сохранить" }).click();
    await page.getByRole("link", { name: "Участвовать" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Участие в конкурсе");

    await page
      .locator("#contest-photo")
      .setInputFiles({ name: "small.png", mimeType: "image/png", buffer: png(800, 600) });
    await expect(
      page.getByText(
        "Ширина фото 800 px, а для этого конкурса нужно не меньше 1600 px. Выберите фото крупнее",
      ),
    ).toBeVisible();

    await page.locator("#contest-photo").setInputFiles(PHOTO);
    await expect(page.getByText(/Фото загружено/)).toBeVisible();
    await page.getByLabel("Название").fill("Peaks at dawn");
    await page.locator("#consent-rules").check();
    await page.locator("#consent-license").check();
    await page.locator("#consent-adult").check();
    await page.getByRole("button", { name: "Отправить работу" }).click();
    await expect(
      page.getByRole("heading", { name: "Работа отправлена на модерацию" }),
    ).toBeVisible();
    expect(
      sql(`select status from public.contest_entries where user_id = '${USERS.author.id}'`),
    ).toBe("pending");
  });

  test("3) the admin approves the entry from the moderation queue (key A)", async ({ page }) => {
    await signIn(page, "admin@e2e.kg");
    await open(page, `/admin/contests/${contestId()}`);
    await expect(page.getByRole("heading", { name: "Peaks at dawn" })).toBeVisible();
    await expect(page.getByText(USERS.author.email)).toBeVisible();
    await expect(page.getByRole("link", { name: "@aidai.peaks" }).first()).toBeVisible();
    await expect(page.getByText("Клавиши: A — одобрить, R — отклонить")).toBeVisible();
    await page.keyboard.press("a");
    await expect(page.getByText("Работа одобрена")).toBeVisible();
    await expect(page.getByText("Очередь пуста — все работы проверены.")).toBeVisible();
    expect(
      sql(`select status from public.contest_entries where user_id = '${USERS.author.id}'`),
    ).toBe("approved");
    expect(
      sql(
        `select count(*) from public.contest_emails where kind = 'entry_approved' and user_id = '${USERS.author.id}'`,
      ),
    ).toBe("1");
  });

  test("4) a voter likes and comments; not their own entry; a new account is refused", async ({
    page,
  }) => {
    // Voting has started (time moves on); the voter has an entry of their own.
    sql(`
      update public.contests set entries_open_at = now() - interval '2 minutes',
        voting_open_at = now() - interval '1 minute' where slug = '${SLUG}';
      insert into public.contest_entries (contest_id, user_id, photo_url, photo_width, photo_height, title, status, approved_at)
      values ((select id from public.contests where slug = '${SLUG}'), '${USERS.voter.id}', '/demo/kyrgyzstan.jpg',
              1600, 1000, 'Lake at noon', 'approved', now());
    `);
    const authorEntry = entryOf(USERS.author.id);
    const voterEntry = entryOf(USERS.voter.id);

    await signIn(page, USERS.voter.email);
    await open(page, `/contests/${SLUG}`);
    // Only the other person's entry has a like button.
    const like = page.getByRole("button", { name: /^Нравится/ });
    await expect(like).toHaveCount(1);
    await expect(like).toHaveAttribute("aria-pressed", "false");
    await like.click();
    await expect(like).toHaveAttribute("aria-pressed", "true");
    await expect(like).toHaveAccessibleName("Нравится: 1");
    expect(score(authorEntry)).toBe("1 0 1");
    // The cron step (every minute in production): «voting started» emails are queued.
    sql(`select public.contest_emails_enqueue()`);

    const own = await rpcFromPage(page, "toggle_contest_like", { p_entry_id: voterEntry });
    expect(own.status).toBeGreaterThanOrEqual(400);
    expect(String(own.body?.["message"])).toContain("contest_own_entry");

    await open(page, `/contests/${SLUG}/entries/${authorEntry}`);
    await expect(
      page.getByText("Комментарии от 20 символов учитываются в конкурсе (один от человека)"),
    ).toBeVisible();
    await page.getByLabel("Ваш комментарий").fill("Wonderful light over the peaks at dawn!");
    await page.getByRole("button", { name: "Отправить", exact: true }).click();
    // In the list, not on the page: the field holds the same text until the comment is saved.
    await expect(
      page.getByRole("listitem").filter({ hasText: "Wonderful light over the peaks at dawn!" }),
    ).toBeVisible();
    expect(score(authorEntry)).toBe("1 1 1.5");
    await signOut(page);

    // An account younger than the contest allows: the translated error.
    await signIn(page, USERS.young.email);
    await open(page, `/contests/${SLUG}`);
    await page
      .getByRole("button", { name: /^Нравится/ })
      .first()
      .click();
    await expect(
      page.getByText("Аккаунт слишком новый, чтобы голосовать в этом конкурсе"),
    ).toBeVisible();
    await open(page, `/en/contests/${SLUG}`);
    await page.getByRole("button", { name: /^Like/ }).first().click();
    await expect(page.getByText("Your account is too new to vote in this contest.")).toBeVisible();
    expect(
      sql(`select count(*) from public.contest_votes where user_id = '${USERS.young.id}'`),
    ).toBe("0");
  });

  test("5) a second comment from the same person is not counted again", async ({ page }) => {
    const authorEntry = entryOf(USERS.author.id);
    // Past the 10-second pause between comments.
    sql(`update public.contest_comments set created_at = created_at - interval '1 minute'
         where user_id = '${USERS.voter.id}'`);
    await signIn(page, USERS.voter.email);
    await open(page, `/contests/${SLUG}/entries/${authorEntry}`);
    await page.getByLabel("Ваш комментарий").fill("And the clouds are beautiful as well!");
    await page.getByRole("button", { name: "Отправить", exact: true }).click();
    // In the list: the field holds the same text until the comment is saved.
    await expect(
      page.getByRole("listitem").filter({ hasText: "And the clouds are beautiful as well!" }),
    ).toBeVisible();
    expect(
      sql(
        `select count(*) from public.contest_comments where entry_id = '${authorEntry}' and user_id = '${USERS.voter.id}'`,
      ),
    ).toBe("2");
    expect(score(authorEntry)).toBe("1 1 1.5");
  });

  test("6) on a 375px phone the gallery, the entry page and the form are usable", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    const authorEntry = entryOf(USERS.author.id);
    await signIn(page, USERS.mobile.email);

    await open(page, `/contests/${SLUG}`);
    await expect(page.getByRole("heading", { name: "Работы участников" })).toBeVisible();
    const card = page.getByRole("link", { name: /Peaks at dawn/ });
    await card.scrollIntoViewIfNeeded();
    await expect(card).toBeVisible();
    const like = page.getByRole("button", { name: /^Нравится/ }).first();
    await like.scrollIntoViewIfNeeded();
    await expect(like).toBeVisible();
    await noHorizontalScroll(page);

    await open(page, `/contests/${SLUG}/entries/${authorEntry}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Peaks at dawn");
    const big = page.getByRole("button", { name: /^Нравится/ });
    await big.scrollIntoViewIfNeeded();
    await expect(big).toBeVisible();
    await noHorizontalScroll(page);

    await open(page, `/contests/${SLUG}/submit`);
    await expect(page.getByText("Выбрать фото")).toBeVisible();
    for (const id of ["#entry-title", "#consent-rules", "#consent-license", "#consent-adult"]) {
      await page.locator(id).scrollIntoViewIfNeeded();
      await expect(page.locator(id)).toBeVisible();
    }
    const send = page.getByRole("button", { name: "Отправить работу" });
    await send.scrollIntoViewIfNeeded();
    const box = (await send.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(375);
    await noHorizontalScroll(page);
  });

  test("7) the admin annuls a voter's likes from the anti-fraud report: the score drops", async ({
    page,
  }) => {
    const authorEntry = entryOf(USERS.author.id);
    await signIn(page, "admin@e2e.kg");
    await open(page, `/admin/contests/${contestId()}?tab=votes`);
    const card = page.getByText(
      "За работу «Peaks at dawn» 100% голосов (1 из 1) — от аккаунтов младше 7 дней",
    );
    await expect(card).toBeVisible();
    await page.getByRole("button", { name: "Показать голосовавших" }).first().click();
    await expect(page.getByText(USERS.voter.email)).toBeVisible();
    await page.getByRole("button", { name: "Аннулировать все голоса пользователя" }).click();
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Аннулировать все голоса пользователя" })
      .click();
    await expect(page.getByText("Голоса аннулированы: 1")).toBeVisible();
    expect(score(authorEntry)).toBe("0 1 0.5");
    await expect(page.getByText("Признаков накрутки не найдено.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Вернуть голоса" })).toBeVisible();

    // The entries table shows the new score.
    await page.getByRole("tab", { name: /Работы/ }).click();
    const row = page.getByRole("row", { name: /Peaks at dawn/ });
    await expect(row).toContainText("0.5");
    await expect(row).toContainText("аннул.: 1");
  });

  test("8) closing voting early, publishing results: winners on the site, emails sent", async ({
    page,
  }) => {
    await signIn(page, "admin@e2e.kg");
    await open(page, `/admin/contests/${contestId()}`);
    await page.getByRole("button", { name: "Закрыть голосование досрочно" }).click();
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Закрыть голосование досрочно" })
      .click();
    await expect(page.getByText("Голосование закрыто, конкурс перешёл к итогам")).toBeVisible();
    await expect(page.getByText("Подведение итогов", { exact: true })).toBeVisible();

    await page.getByRole("tab", { name: "Итоги" }).click();
    await expect(page.getByRole("row", { name: /1 место.*Peaks at dawn/ })).toBeVisible();
    await page.getByRole("button", { name: "Опубликовать итоги" }).click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog.getByText("Победители", { exact: true })).toBeVisible();
    await expect(dialog.getByText(/Peaks at dawn — Aidai/)).toBeVisible();
    await dialog.getByRole("button", { name: "Опубликовать итоги" }).click();
    await expect(
      page.locator("[data-sonner-toast]").getByText("Итоги опубликованы", { exact: true }),
    ).toBeVisible();
    expect(sql(`select status from public.contests where slug = '${SLUG}'`)).toBe("finished");

    // The contest page shows the winners; the contest is in «Завершённые».
    await signOut(page);
    await open(page, `/contests/${SLUG}`);
    await expect(page.getByRole("heading", { name: "Победители" })).toBeVisible();
    await expect(page.getByText("1 место").first()).toBeVisible();
    await open(page, "/contests?tab=finished");
    await expect(page.getByRole("link", { name: /Горы Кыргызстана/ })).toBeVisible();

    // The emails: the Edge Function sends the outbox through a stand-in for Resend.
    const sent = await runEmailFunction();
    const subjects = (to: string) =>
      sent
        .filter((m) => m.to === to)
        .map((m) => m.subject)
        .sort();
    expect(subjects(USERS.author.email)).toEqual(
      [
        "Ваша работа опубликована — Горы Кыргызстана",
        "Голосование началось — Горы Кыргызстана",
        "Итоги конкурса «Горы Кыргызстана»",
        "Вы победили в конкурсе «Горы Кыргызстана»!",
      ].sort(),
    );
    // The voter's entry was added directly (no moderation email); it took the 2nd place.
    expect(subjects(USERS.voter.email)).toEqual(
      [
        "Голосование началось — Горы Кыргызстана",
        "Итоги конкурса «Горы Кыргызстана»",
        "Вы победили в конкурсе «Горы Кыргызстана»!",
      ].sort(),
    );
    expect(sent.every((m) => m.idempotencyKey && m.html.includes("Tourricon"))).toBe(true);
    expect(
      sql(`select count(*) from public.contest_emails c join public.contests k on k.id = c.contest_id
                where k.slug = '${SLUG}' and c.status <> 'sent'`),
    ).toBe("0");
    // A second run sends nothing: every email goes once.
    expect(await runEmailFunction()).toEqual([]);
  });

  test("9) the CSV export opens in Excel: UTF-8 with a BOM, «;» between columns", async ({
    page,
  }) => {
    // A participant typed a formula as the title: Excel must show it as text.
    const other = `(select id from public.contest_entries where contest_id = '${contestId()}'
                    and title is distinct from 'Peaks at dawn' order by created_at limit 1)`;
    const originalTitle = sql(
      `select coalesce(title, '') from public.contest_entries where id = ${other}`,
    );
    sql(
      `update public.contest_entries set title = '=HYPERLINK("http://evil.example";"x")' where id = ${other}`,
    );
    // …and a name that starts like one after a space (some spreadsheets trim spaces on import).
    const author = `(select user_id from public.contest_entries where id = ${other})`;
    const originalName = sql(`select name from public.profiles where id = ${author}`);
    sql(`update public.profiles set name = ' +SUM(1)' where id = ${author}`);

    await signIn(page, "admin@e2e.kg");
    await open(page, `/admin/contests/${contestId()}?tab=export`);
    await expect(page.getByText("Письма участникам")).toBeVisible();
    await expect(page.getByText("отправлено")).toBeVisible();
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Скачать CSV" }).click(),
    ]);
    const csv = readFileSync((await download.path())!, "utf8");
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    const [header, ...rows] = csv.slice(1).trim().split("\r\n");
    expect(header).toContain("Название;Автор;Email;Instagram");
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.includes("Peaks at dawn"))).toContain(";aidai.peaks;");
    expect(rows.find((r) => r.includes("HYPERLINK"))).toContain(
      `;"'=HYPERLINK(""http://evil.example"";""x"")";' +SUM(1);`,
    );
    sql(
      `update public.contest_entries set title = nullif('${originalTitle.replace(/'/g, "''")}', '') where id = ${other}`,
    );
    sql(
      `update public.profiles set name = '${originalName.replace(/'/g, "''")}' where id = ${author}`,
    );
    await expect(page.getByText("Выгружено работ: 2")).toBeVisible();
    expect(
      sql(`select count(*) from public.admin_audit_log where action = 'contest.export'
           and entity_id = (select id from public.contests where slug = '${SLUG}')`),
    ).toBe("1");
  });

  test("10) news about new contests: the profile checkbox, the email and one-click unsubscribe", async ({
    page,
  }) => {
    await signIn(page, USERS.mobile.email);
    await open(page, "/account/profile");
    await page.getByLabel("Сообщать о новых конкурсах").check();
    await expect(page.getByText("Будем сообщать о новых конкурсах")).toBeVisible();
    expect(
      sql(`select contest_news_opt_in from public.profiles where id = '${USERS.mobile.id}'`),
    ).toBe("t");

    // A new contest is announced (as «Опубликовать анонс» does).
    sql(`
      insert into public.contests (slug, title, status, entries_open_at, entries_close_at, voting_open_at, voting_close_at)
      values ('${SLUG}-2', 'Осенние горы', 'draft', now() + interval '1 day', now() + interval '5 days',
              now() + interval '2 days', now() + interval '9 days');
      update public.contests set status = 'announced' where slug = '${SLUG}-2';
    `);
    const sent = await runEmailFunction();
    const news = sent.filter((m) => m.to === USERS.mobile.email);
    expect(news.map((m) => m.subject)).toEqual(["Новый конкурс: Осенние горы"]);
    expect(news[0]!.unsubscribe).toContain("List-Unsubscribe=One-Click");
    const token = /unsubscribe\/contests\?token=([0-9a-f-]{36})/.exec(news[0]!.html)?.[1];
    expect(token).toBeTruthy();

    await signOut(page);
    await open(page, `/unsubscribe/contests?token=${token}`);
    await expect(page.getByRole("heading", { name: "Вы отписались" })).toBeVisible();
    expect(
      sql(`select contest_news_opt_in from public.profiles where id = '${USERS.mobile.id}'`),
    ).toBe("f");
  });

  test("11) the English contest pages are fully English", async ({ page }) => {
    const authorEntry = entryOf(USERS.author.id);
    const cyrillic = /[А-Яа-яЁё]/;
    for (const path of [
      "/en/contests?tab=finished",
      `/en/contests/${SLUG}`,
      `/en/contests/${SLUG}/entries/${authorEntry}`,
      `/en/contests/${SLUG}/submit`,
    ]) {
      await open(page, path);
      const text = await page.locator("body").innerText();
      expect(
        text.match(cyrillic)
          ? `${path}: ${text.slice(text.search(cyrillic) - 40, text.search(cyrillic) + 40)}`
          : null,
      ).toBeNull();
    }
    await open(page, `/en/contests/${SLUG}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Mountains of Kyrgyzstan");
    await expect(page.getByRole("heading", { name: "Winners" })).toBeVisible();
  });
});

type SentEmail = {
  to: string;
  subject: string;
  html: string;
  idempotencyKey: string | null;
  /** List-Unsubscribe-Post, for news emails. */
  unsubscribe: string | null;
};

/** Runs supabase/functions/contest-emails in this process with a fake Resend. */
async function runEmailFunction(): Promise<SentEmail[]> {
  const secret = process.env["E2E_JWT_SECRET"]!;
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const head = b64({ alg: "HS256", typ: "JWT" });
  const body = b64({ role: "service_role", iss: "e2e", exp: 4102444800 });
  const serviceKey = `${head}.${body}.${createHmac("sha256", secret).update(`${head}.${body}`).digest("base64url")}`;

  const g = globalThis as unknown as {
    Deno?: unknown;
    contestEmailsHandler?: (req: Request) => Promise<Response>;
  };
  if (!g.contestEmailsHandler) {
    const env: Record<string, string> = {
      SUPABASE_URL,
      SUPABASE_SERVICE_ROLE_KEY: serviceKey,
      RESEND_API_KEY: "re_test",
      EMAIL_FROM: "Tourricon <contests@e2e.kg>",
      RESEND_RPS: "100",
    };
    g.Deno = {
      env: { get: (k: string) => env[k] },
      serve: (h: (req: Request) => Promise<Response>) => {
        g.contestEmailsHandler = h;
      },
    };
    await import("../supabase/functions/contest-emails/index.ts");
  }

  const sent: SentEmail[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.startsWith("https://api.resend.com/")) {
      const payload = JSON.parse(String(init?.body)) as {
        to: string[];
        subject: string;
        html: string;
        headers?: Record<string, string>;
      };
      const headers = new Headers(init?.headers);
      sent.push({
        to: payload.to[0]!,
        subject: payload.subject,
        html: payload.html,
        idempotencyKey: headers.get("idempotency-key"),
        unsubscribe: payload.headers?.["List-Unsubscribe-Post"] ?? null,
      });
      return new Response(JSON.stringify({ id: `re_${sent.length}` }), { status: 200 });
    }
    return realFetch(input, init);
  }) as typeof fetch;
  try {
    const cron = sql(`select cron_secret from public.contest_email_settings`);
    const res = await g.contestEmailsHandler!(
      new Request("http://localhost/functions/v1/contest-emails", {
        method: "POST",
        headers: { "x-cron-secret": cron },
      }),
    );
    expect(res.status).toBe(200);
  } finally {
    globalThis.fetch = realFetch;
  }
  return sent;
}

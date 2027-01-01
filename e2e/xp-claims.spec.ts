import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { forgetLanguage, open, PASSWORD, rpcAs, signIn, sql, setFlag } from "./support/helpers";

// Hike claims for experience (docs/xp-claims.md; plan task 6): the traveller
// files a claim with a photo (its EXIF read in the browser), the moderator
// takes it in the queue, sees the photo, the EXIF and the default experience
// and approves it — the traveller gets the experience and a claim_decided
// event; a rejection shows the reason from the list without the moderator's
// internal comment; two moderators deciding one claim at once — one decision;
// a decision undone — the claim in the queue again, the experience taken back;
// the flag off — no form, no menu item. The form runs on iPhones and in
// Telegram: e2e/webkit-specs.txt.

const TRAVELLER = {
  id: "ec600000-0000-4000-8000-000000000001",
  email: "xp-claims-traveller@e2e.kg",
  nick: "xp_claims_walker",
};
const MOD_A = { id: "ec600000-0000-4000-8000-000000000002", email: "xp-claims-mod-a@e2e.kg" };
const MOD_B = { id: "ec600000-0000-4000-8000-000000000003", email: "xp-claims-mod-b@e2e.kg" };
const USERS = [TRAVELLER, MOD_A, MOD_B];
const ids = USERS.map((u) => `'${u.id}'`).join(", ");

const PHOTO = readFileSync(new URL("../public/demo/kyrgyzstan.jpg", import.meta.url));

/** A TIFF entry: tag, type, count, and a value of 4 bytes or an offset to it. */
type Entry = { tag: number; type: number; count: number; data: Buffer };

/** An IFD at `start` (an offset in the TIFF): its entries, then the data that does not fit. */
function ifd(entries: Entry[], start: number, next = 0): Buffer {
  const head = Buffer.alloc(2 + entries.length * 12 + 4);
  head.writeUInt16LE(entries.length, 0);
  const tail: Buffer[] = [];
  let at = start + head.length;
  entries.forEach((e, i) => {
    const o = 2 + i * 12;
    head.writeUInt16LE(e.tag, o);
    head.writeUInt16LE(e.type, o + 2);
    head.writeUInt32LE(e.count, o + 4);
    if (e.data.length <= 4) e.data.copy(head, o + 8);
    else {
      head.writeUInt32LE(at, o + 8);
      tail.push(e.data);
      at += e.data.length;
    }
  });
  head.writeUInt32LE(next, 2 + entries.length * 12);
  return Buffer.concat([head, ...tail]);
}
const ascii = (tag: number, s: string): Entry => ({
  tag,
  type: 2,
  count: s.length + 1,
  data: Buffer.from(`${s}\0`, "latin1"),
});
const long = (tag: number, v: number): Entry => {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(v);
  return { tag, type: 4, count: 1, data: b };
};
const rationals = (tag: number, values: [number, number][]): Entry => {
  const b = Buffer.alloc(values.length * 8);
  values.forEach(([n, d], i) => {
    b.writeUInt32LE(n, i * 8);
    b.writeUInt32LE(d, i * 8 + 4);
  });
  return { tag, type: 5, count: values.length, data: b };
};
/** The size of an IFD with these entries (to place the next one after it). */
const ifdSize = (entries: Entry[]) =>
  2 +
  entries.length * 12 +
  4 +
  entries.reduce((n, e) => n + (e.data.length > 4 ? e.data.length : 0), 0);

/**
 * The demo photo with an EXIF block: the camera, the date the photo was
 * taken (2026-07-15 09:30) and GPS 42°30′N 75°15′E = 42.5, 75.25; and a
 * comment that makes every copy a different file (a different sha256).
 */
function photoWithExif(tag: string): Buffer {
  const gps = [
    ascii(0x0001, "N"),
    rationals(0x0002, [
      [42, 1],
      [30, 1],
      [0, 1],
    ]),
    ascii(0x0003, "E"),
    rationals(0x0004, [
      [75, 1],
      [15, 1],
      [0, 1],
    ]),
  ];
  const exifIfd = [ascii(0x9003, "2026:07:15 09:30:00")];
  const ifd0Base = [ascii(0x010f, "TestCam"), ascii(0x0110, "X1")];
  const ifd0Entries = [...ifd0Base, long(0x8769, 0), long(0x8825, 0)];
  const ifd0At = 8;
  const exifAt = ifd0At + ifdSize(ifd0Entries);
  const gpsAt = exifAt + ifdSize(exifIfd);
  const ifd0 = ifd([...ifd0Base, long(0x8769, exifAt), long(0x8825, gpsAt)], ifd0At);
  const tiff = Buffer.concat([
    Buffer.from([0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00]),
    ifd0,
    ifd(exifIfd, exifAt),
    ifd(gps, gpsAt),
  ]);
  const app1Body = Buffer.concat([Buffer.from("Exif\0\0", "latin1"), tiff]);
  const app1 = Buffer.alloc(4);
  app1.writeUInt16BE(0xffe1, 0);
  app1.writeUInt16BE(app1Body.length + 2, 2);
  const comment = Buffer.from(`xp-claims ${tag} ${Date.now()} ${Math.random()}`, "latin1");
  const com = Buffer.alloc(4);
  com.writeUInt16BE(0xfffe, 0);
  com.writeUInt16BE(comment.length + 2, 2);
  return Buffer.concat([PHOTO.subarray(0, 2), app1, app1Body, com, comment, PHOTO.subarray(2)]);
}

/** A claim straight through the function, as the traveller (a photo uploaded to the stand-in). */
async function claimAs(place: string, altitude: number | null) {
  const path = `${TRAVELLER.id}/${place.replace(/\W+/g, "-")}-${Date.now()}.jpg`;
  sql(`insert into storage.objects (bucket_id, name, owner, metadata)
       values ('xp-claim-photos', '${path}', '${TRAVELLER.id}', '{"mimetype": "image/jpeg"}')`);
  const sha = sql(`select encode(sha256(convert_to('${path}', 'UTF8')), 'hex')`);
  const res = await rpcAs(TRAVELLER.email, "submit_xp_claim", {
    p_kind: "peak",
    p_location_id: null,
    p_place_text: place,
    p_region_code: "naryn",
    p_hike_date: sql(`select ((now() at time zone 'Asia/Bishkek')::date - 20)::text`),
    p_altitude: altitude,
    p_days: null,
    p_description: "Через перевал к вершине",
    p_photos: [{ path, sha256: sha }],
  });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body as string;
}

const statusOf = (id: string) => sql(`select status from public.xp_claims where id = '${id}'`);
const totalOf = (uid: string) =>
  Number(
    sql(`select coalesce((select total from public.traveller_xp where user_id = '${uid}'), 0)`),
  );
const claimCard = (page: Page, place: string) =>
  page.getByRole("article").filter({ hasText: place });

test.describe.configure({ mode: "serial" });

test.describe("Hike claims", () => {
  test.beforeAll(() => {
    sql(`
      insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at) values
        ('${TRAVELLER.id}', '${TRAVELLER.email}', '${PASSWORD}', '{"name": "Ходок"}', now()),
        ('${MOD_A.id}', '${MOD_A.email}', '${PASSWORD}', '{"name": "Айгуль"}', now()),
        ('${MOD_B.id}', '${MOD_B.email}', '${PASSWORD}', '{"name": "Бектур"}', now());
      update public.profiles set first_name = 'Ходок', last_name = 'Горный', username = '${TRAVELLER.nick}',
        avatar_url = '/demo/kyrgyzstan.jpg', created_at = now() - interval '30 days'
      where id = '${TRAVELLER.id}';
      update public.profiles set is_moderator = true where id in ('${MOD_A.id}', '${MOD_B.id}');
      update public.site_flags set audience = 'all' where key = 'xp_claims';
    `);
  });

  test.afterAll(() => {
    sql(`
      update public.site_flags set audience = 'off' where key = 'xp_claims';
      delete from storage.objects where bucket_id = 'xp-claim-photos' and name like '${TRAVELLER.id}/%';
      delete from public.admin_audit_log where admin_id in (${ids});
      delete from auth.users where id in (${ids});
    `);
  });

  test("1) the traveller files a claim with a photo; the moderator approves it", async ({
    page,
    browser,
  }) => {
    await signIn(page, TRAVELLER.email);
    await open(page, "/account/xp/claims");
    await expect(
      page.getByRole("heading", { level: 1, name: "Мои заявки на походы" }),
    ).toBeVisible();
    await page.getByRole("link", { name: "Подать заявку" }).first().click();

    await expect(page).toHaveURL(/\/account\/xp\/claim$/);
    await expect(page.getByRole("heading", { level: 1, name: "Заявка на поход" })).toBeVisible();
    // The warning before sending (spec 9.4).
    await expect(page.getByText(/Фальшивая заявка снимает опыт/)).toBeVisible();

    await page.getByLabel("Что вы прошли").selectOption("peak");
    await page.getByLabel("Место", { exact: true }).fill("Пик Тест-4100");
    await page.getByLabel("Область").selectOption("naryn");
    // Last July, not «ten days ago»: a December–February date adds the winter bonus to the 150.
    const date = sql(
      `select make_date(extract(year from now() at time zone 'Asia/Bishkek')::int - 1, 7, 15)::text`,
    );
    await page.getByLabel("Дата похода").fill(date);
    await page.getByLabel(/Высота/).fill("4100");
    await page.getByLabel("Как прошёл поход").fill("Вышли в 4 утра, на вершине были к полудню.");
    await page.getByLabel("Добавить фото").setInputFiles({
      name: "summit.jpg",
      mimeType: "image/jpeg",
      buffer: photoWithExif("form"),
    });
    await expect(page.getByRole("img", { name: "Фото 1" })).toBeVisible();
    // Sending is possible only with «правда, мной».
    const send = page.getByRole("button", { name: "Отправить заявку" });
    await expect(send).toBeDisabled();
    await page.getByLabel(/Это правда/).check();
    await send.click();

    await expect(page).toHaveURL(/\/account\/xp\/claims$/);
    const card = claimCard(page, "Пик Тест-4100");
    await expect(card.getByText("На проверке")).toBeVisible();
    const claimId = sql(
      `select id from public.xp_claims where user_id = '${TRAVELLER.id}' and place_text = 'Пик Тест-4100'`,
    );
    expect(claimId).toMatch(/^[0-9a-f-]{36}$/);
    // The EXIF of the photo, read in the browser, is kept for the moderator.
    expect(
      sql(`select exif::text from public.xp_claim_photos where claim_id = '${claimId}'`),
    ).toContain('"lat": 42.5');

    // The moderator: the queue, «Взять в работу», the photo, the EXIF, the default experience.
    const modContext = await browser.newContext();
    const mod = await modContext.newPage();
    await signIn(mod, MOD_A.email);
    await open(mod, "/admin");
    await expect(mod.getByTestId("moderator-overview").getByText("Заявки на походы")).toBeVisible();
    await open(mod, "/admin/xp/claims");
    await expect(mod.getByRole("heading", { level: 1, name: "Заявки на походы" })).toBeVisible();
    const row = mod.getByRole("article").filter({ hasText: "Пик Тест-4100" });
    await expect(row.getByText(TRAVELLER.nick)).toBeVisible();
    await row.getByRole("button", { name: "Взять в работу" }).click();
    await expect(row.getByText("В работе у вас")).toBeVisible();
    await expect(row.getByRole("img", { name: "Фото 1" })).toBeVisible();
    // «Снято»: in 2027 the hike's own date above is 15.07.2026 too.
    await expect(row.getByText(/Снято 15\.07\.2026/)).toBeVisible();
    await expect(row.getByText(/42\.5, 75\.25/)).toBeVisible();
    await expect(row.getByLabel("Опыт")).toHaveValue("150");
    // What the approval unlocks besides the XP, before deciding.
    await expect(row.getByText(/Одобрение откроет достижения: .*Четырёхтысячник/)).toBeVisible();
    await row.getByRole("button", { name: "Одобрить" }).click();
    await expect(row.getByText("Одобрена")).toBeVisible();
    await modContext.close();

    expect(statusOf(claimId)).toBe("approved");
    expect(totalOf(TRAVELLER.id)).toBeGreaterThanOrEqual(150);
    // The traveller's congratulation waits in get_my_xp (an unseen claim_decided event).
    const mine = (await rpcAs(TRAVELLER.email, "get_my_xp", {})).body as {
      unseen_events: { kind: string; payload: { claim_id: string; xp: number } }[];
    };
    expect(
      mine.unseen_events.some(
        (e) => e.kind === "claim_decided" && e.payload.claim_id === claimId && e.payload.xp === 150,
      ),
    ).toBe(true);

    await page.reload();
    await expect(claimCard(page, "Пик Тест-4100").getByText("Одобрена")).toBeVisible();
    await expect(claimCard(page, "Пик Тест-4100").getByText("+150 XP")).toBeVisible();
  });

  test("2) a rejection: the reason from the list, without the internal comment", async ({
    page,
    browser,
  }) => {
    const claimId = await claimAs("Перевал Отказной", 3500);
    const modContext = await browser.newContext();
    const mod = await modContext.newPage();
    await signIn(mod, MOD_A.email);
    await open(mod, "/admin/xp/claims");
    const row = mod.getByRole("article").filter({ hasText: "Перевал Отказной" });
    await row.getByLabel("Причина отказа").selectOption("photo_mismatch");
    await row.getByLabel("Внутренний комментарий").fill("ВНУТРЕННЕЕ: фото из интернета");
    await row.getByRole("button", { name: "Отклонить" }).click();
    await expect(row.getByText("Отклонена")).toBeVisible();
    await modContext.close();
    expect(statusOf(claimId)).toBe("rejected");

    await signIn(page, TRAVELLER.email);
    await open(page, "/account/xp/claims");
    const card = claimCard(page, "Перевал Отказной");
    await expect(card.getByText("Отклонена")).toBeVisible();
    await expect(card.getByText("Фото не подтверждают поход")).toBeVisible();
    await expect(page.getByText(/ВНУТРЕННЕЕ/)).toHaveCount(0);
  });

  test("3) two moderators decide one claim at once: one decision, the experience once", async () => {
    const claimId = await claimAs("Пик Гонки", 3200);
    const before = totalOf(TRAVELLER.id);
    const [a, b] = await Promise.all([
      rpcAs(MOD_A.email, "staff_decide_xp_claim", { p_claim: claimId, p_decision: "approve" }),
      rpcAs(MOD_B.email, "staff_decide_xp_claim", {
        p_claim: claimId,
        p_decision: "reject",
        p_reason_code: "insufficient",
      }),
    ]);
    const ok = [a, b].filter((r) => r.status < 300);
    const failed = [a, b].filter((r) => r.status >= 300);
    expect(ok).toHaveLength(1);
    expect(failed).toHaveLength(1);
    expect(JSON.stringify(failed[0]!.body)).toContain("xp_claim_already_decided");
    expect(
      Number(
        sql(`select count(*) from public.xp_events where kind = 'claim_decided'
                  and payload ->> 'claim_id' = '${claimId}'`),
      ),
    ).toBe(1);
    const gained = totalOf(TRAVELLER.id) - before;
    if (statusOf(claimId) === "approved") expect(gained).toBeGreaterThanOrEqual(80);
    else expect(gained).toBe(0);
  });

  test("4) a decision undone: the claim waits again, the experience is taken back", async ({
    page,
    browser,
  }) => {
    const claimId = await claimAs("Пик Отменный", 2500);
    const before = totalOf(TRAVELLER.id);
    const modContext = await browser.newContext();
    const mod = await modContext.newPage();
    await signIn(mod, MOD_A.email);
    await open(mod, "/admin/xp/claims");
    // By the heading: the other claims' cards name this place among «Другие заявки туриста».
    const row = mod
      .getByRole("article")
      .filter({ has: mod.getByRole("heading", { name: "Пик Отменный" }) });
    await row.getByRole("button", { name: "Одобрить" }).click();
    await expect(row.getByText("Одобрена", { exact: true })).toBeVisible();
    // By the season a hike gives more: 40 for winter and the winter badge with its
    // bonus. The exact sums are in cc_xp_decisions_test.sql; here all of it goes back.
    const awarded = Number(sql(`select xp_awarded from public.xp_claims where id = '${claimId}'`));
    expect(awarded).toBeGreaterThanOrEqual(40);
    expect(totalOf(TRAVELLER.id)).toBeGreaterThanOrEqual(before + awarded);

    // «Не отменять» changes nothing; «Отменить решение» says what it does first.
    await row.getByRole("button", { name: "Отменить решение" }).click();
    await expect(row.getByText(/Опыт, достижения и бонусы за неё будут сняты/)).toBeVisible();
    await row.getByRole("button", { name: "Не отменять" }).click();
    expect(statusOf(claimId)).toBe("approved");
    await row.getByRole("button", { name: "Отменить решение" }).click();
    await row.getByLabel("Комментарий к отмене").fill("Нажали не туда");
    await row.getByRole("button", { name: "Отменить решение" }).click();
    await expect(mod.getByText("Решение отменено, заявка снова ждёт решения")).toBeVisible();
    // The same row, to be decided anew.
    await expect(row.getByText("Ждёт решения", { exact: true })).toBeVisible();
    await expect(row.getByRole("button", { name: "Одобрить" })).toBeVisible();
    expect(statusOf(claimId)).toBe("pending");
    expect(totalOf(TRAVELLER.id)).toBe(before);
    expect(
      sql(`select new_value ->> 'comment' from public.admin_audit_log
           where action = 'xp.claim_undo' and entity_id::text = '${claimId}'`),
    ).toBe("Нажали не туда");

    await signIn(page, TRAVELLER.email);
    await open(page, "/account/xp/claims");
    await expect(claimCard(page, "Пик Отменный").getByText("На проверке")).toBeVisible();

    // A rejection is undone from its tab; a decision older than a day is the admin's to undo.
    await row.getByLabel("Причина отказа").selectOption("other");
    await row.getByRole("button", { name: "Отклонить" }).click();
    await expect(row.getByText("Отклонена", { exact: true })).toBeVisible();
    await mod.getByRole("tab", { name: "Отклонены" }).click();
    await expect(row.getByRole("button", { name: "Отменить решение" })).toBeVisible();
    sql(
      `update public.xp_claims set decided_at = now() - interval '25 hours' where id = '${claimId}'`,
    );
    await open(mod, "/admin/xp/claims");
    await mod.getByRole("tab", { name: "Отклонены" }).click();
    await expect(row.getByText("Отклонена", { exact: true })).toBeVisible();
    await expect(row.getByRole("button", { name: "Отменить решение" })).toHaveCount(0);
    await modContext.close();
  });

  test("5) English pages; the flag off — no form, no menu item", async ({ page }) => {
    await signIn(page, TRAVELLER.email);
    await open(page, "/en/account/xp/claims");
    await expect(page.getByRole("heading", { level: 1, name: "My hike claims" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Hike claims" }).first()).toBeVisible();

    setFlag("xp_claims", "off");
    try {
      // The English page remembered English: the Russian address opens in Russian again.
      await forgetLanguage(page);
      await open(page, "/account/xp/claim");
      await expect(page.getByText("Заявки на походы пока закрыты")).toBeVisible();
      await expect(page.getByRole("button", { name: "Отправить заявку" })).toHaveCount(0);
      await expect(page.getByRole("link", { name: "Заявки на походы" })).toHaveCount(0);
    } finally {
      setFlag("xp_claims", "all");
    }
  });
});

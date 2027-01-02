import { expect, test, type Page } from "@playwright/test";
import {
  PASSWORD,
  countLoads,
  open,
  rpcAs,
  signIn,
  signOut,
  sql,
  setFlag,
} from "./support/helpers";

// The traveller's experience on the site (docs/xp.md, «Интерфейс
// путешественника»; task 9 of the XP plan), all behind the flag «battle»:
// the card above the home feed (signed in: «Золото · 1 420 XP», «до Платины
// 1 080 XP», «Выйди на батл»; a guest: the promo to /battle) without shifting
// the page; the profile /u/<ник> — the league's frame, the league and XP in its
// header, the «XP» counter, «Достижения» by its privacy setting; the league's
// frame in reviews, the friends list and the chat of a booking; the league
// badge and «Опытный турист» at the name in the organizer's booking;
// /account/xp (+ /en) — the total, the progress, the leagues with «ты
// здесь», achievements, «Как заработать опыт» from get_xp_catalog, «Мои
// заявки на походы» under the flag «xp_claims»; the congratulation on a new
// league shown once. With the flag off none of it is there. In
// webkit-specs.txt: the home page and the profile open inside Telegram and on
// iPhones.

const id = (n: number) => `e9c00000-0000-0000-0000-00000000000${n}`;
const G = { id: id(1), email: "gulnara-xp@e2e.kg", username: "gulnara_xp", name: "Гульнара" };
const F = { id: id(2), email: "farid-xp@e2e.kg", username: "farid_xp", name: "Фарид" };
const PEOPLE = [G, F];
const ORGANIZER = "trek@e2e.kg"; // owns Burana (seed)
const BURANA = { id: "e5000000-0000-0000-0000-000000000007", slug: "burana-day" };
const BOOKING = "e9d00000-0000-0000-0000-000000000001";
const ids = PEOPLE.map((p) => `'${p.id}'`).join(", ");

test.describe.configure({ mode: "serial" });

test.beforeAll(() => {
  sql(`
    insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at, created_at)
    values ${PEOPLE.map((p) => `('${p.id}', '${p.email}', '${PASSWORD}', '{"name": "${p.name}"}', now(), now() - interval '30 days')`).join(", ")};
    ${PEOPLE.map(
      (p) => `update public.profiles set first_name = '${p.name}', last_name = 'Тестова',
        name = '${p.name} Тестова', username = '${p.username}', avatar_url = '/demo/kyrgyzstan.jpg',
        profile_completed_at = now(), social_onboarded_at = now() where id = '${p.id}';`,
    ).join("\n")}
    insert into public.friendships (user_low, user_high, status, requested_by, accepted_at)
    values (least('${G.id}'::uuid, '${F.id}'::uuid), greatest('${G.id}'::uuid, '${F.id}'::uuid),
      'accepted', '${G.id}', now());
    -- Гульнара: «Первый шаг» quietly (+50), then 1370 more — 1420, Gold, a congratulation.
    select public.xp_unlock_achievement('${G.id}', 'first_tour', true);
    select public.xp_award('${G.id}', 1370, 'manual', null, 'manual', null, 'promo', 'e2e', false);
    -- Фарид: 300 (Silver) quietly, an achievement, and «Достижения» for himself only.
    select public.xp_unlock_achievement('${F.id}', 'reviewer', true);
    select public.xp_award('${F.id}', 225, 'manual', null, 'manual', null, 'promo', 'e2e', true);
    insert into public.profile_privacy (user_id, achievements) values ('${F.id}', 'only_me')
      on conflict (user_id) do update set achievements = 'only_me';
    -- Гульнара's booking of Burana, done, with a review.
    insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, desired_date,
      participants_count, status, status_changed_at, is_demo)
    values ('${BOOKING}', '${BURANA.id}', '${G.id}', 'Гульнара', '+996555000201',
      (now() at time zone 'Asia/Bishkek')::date - 20, 1, 'completed', now() - interval '19 days', true);
    insert into public.reviews (booking_id, tour_id, organizer_id, tourist_id, rating, text, status)
    select '${BOOKING}', t.id, t.organizer_id, '${G.id}', 5,
      'Башня Бурана — отличный день, гид рассказал всё о городе Баласагун.', 'published'
    from public.tours t where t.id = '${BURANA.id}';
  `);
  setFlag("battle", "all");
  setFlag("xp_claims", "off");
});

test.afterAll(() => {
  setFlag("battle", "off");
  setFlag("xp_claims", "off");
  sql(`
    delete from public.reviews where tourist_id in (${ids});
    delete from public.bookings where id = '${BOOKING}';
    delete from auth.users where id in (${ids});
  `);
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem("tourricon:install-dismissed", new Date().toISOString()),
  );
});

/**
 * Signs in and waits for the cabinet the login leads to: in WebKit that
 * redirect can come late and cut the next navigation short.
 */
async function enter(page: Page, email: string) {
  await signIn(page, email);
  await page.waitForURL(/\/(account|organizer)(\/[^?]*)?(\?.*)?$/);
  await page.waitForLoadState("networkidle");
}

/** Signs in as another person (the one signed in is signed out first). */
async function switchTo(page: Page, email: string) {
  await signOut(page);
  await enter(page, email);
}

/** Closes the congratulation if it is there (tests about something else). */
async function seeCongrats(page: Page) {
  const dialog = page.getByRole("dialog", { name: /Новая лига/ });
  if (await dialog.isVisible().catch(() => false)) {
    await dialog.getByRole("button", { name: "Отлично" }).click();
    await expect(dialog).toBeHidden();
  }
}

test("0. the congratulation did not load: the page stays, the next visit shows it", async ({
  page,
}) => {
  let asked = 0;
  await page.route(/\/xp\/LeagueUpDialog\.tsx/, (r) => {
    asked++;
    return r.abort("internetdisconnected");
  });
  await enter(page, G.email);
  const loads = countLoads(page);
  await open(page, "/");
  await expect.poll(() => asked).toBeGreaterThan(0);
  await page.waitForTimeout(1_500);
  await expect(page.getByText("Страница не загрузилась")).toHaveCount(0);
  await expect(page.getByTestId("home-xp-card")).toBeVisible();
  expect(loads()).toBe(1);
});

test("1. the congratulation on a new league is shown once", async ({ page }) => {
  await enter(page, G.email);
  await open(page, "/");
  const dialog = page.getByRole("dialog", { name: "Новая лига: Золото" });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator("[data-league-badge=gold]")).toBeVisible();
  // «Поделиться»: the picture for stories and the invitation link, over the congratulation.
  await dialog.getByRole("button", { name: "Поделиться" }).click();
  const share = page.getByRole("dialog", { name: "Поделиться лигой" });
  await expect(share.getByRole("img", { name: "Картинка для публикации" })).toBeVisible();
  await expect(share.getByRole("textbox", { name: "Ссылка" })).toHaveValue(
    new RegExp(`/u/${G.username}\\?ref=1$`),
  );
  await page.keyboard.press("Escape");
  await expect(share).toBeHidden();
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Отлично" }).click();
  await expect(dialog).toBeHidden();
  await expect
    .poll(() =>
      sql(
        `select count(*) from public.xp_events where user_id = '${G.id}' and kind = 'league_up' and seen_at is null`,
      ),
    )
    .toBe("0");
  await open(page, "/account");
  await page.reload();
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("dialog", { name: /Новая лига/ })).toHaveCount(0);
});

test("1b. hours without a touch end the visit: the next congratulation comes in the same tab", async ({
  page,
}) => {
  await page.clock.install();
  await enter(page, G.email);
  await seeCongrats(page);
  await open(page, "/about");
  const news = () =>
    sql(`insert into public.xp_events (user_id, kind, payload) values
      ('${G.id}', 'league_up', '{"from": "silver", "to": "gold", "total": 1420}')`);
  const dialog = page.getByRole("dialog", { name: "Новая лига: Золото" });
  const heading = page.getByRole("heading", { level: 1 });
  news();
  // An hour later it is the same visit: nothing covers the page the person is on.
  await page.clock.fastForward("01:00:00");
  await page.reload();
  await page.waitForLoadState("networkidle");
  await heading.click();
  await page.waitForTimeout(1000);
  await expect(dialog).toHaveCount(0);
  // Back in the tab after a night: a new visit.
  await page.clock.fastForward("09:00:00");
  await heading.click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Отлично" }).click();
  await expect(dialog).toBeHidden();
  await expect
    .poll(() =>
      sql(
        `select count(*) from public.xp_events where user_id = '${G.id}' and kind = 'league_up' and seen_at is null`,
      ),
    )
    .toBe("0");
  // The new visit has its own events: what comes now waits again.
  news();
  await page.reload();
  await page.waitForLoadState("networkidle");
  await heading.click();
  await page.waitForTimeout(1000);
  await expect(dialog).toHaveCount(0);
  sql(`update public.xp_events set seen_at = now() where user_id = '${G.id}' and seen_at is null`);
});

test("1c. a congratulation left open until the next visit: its «Отлично» does not lose the new one", async ({
  page,
}) => {
  const news = (kind: string, payload: string) =>
    sql(`insert into public.xp_events (user_id, kind, payload)
         values ('${G.id}', '${kind}', '${payload}')`);
  await page.clock.install();
  await enter(page, G.email);
  await seeCongrats(page);
  // The congratulation of the evening visit: it is there, nobody touches it.
  news("achievement_unlocked", '{"code": "first_tour"}');
  await page.evaluate(() => sessionStorage.removeItem("xp-congrats-entry"));
  await open(page, "/about");
  const evening = page.getByRole("dialog", { name: "Новое достижение: Первый шаг" });
  await expect(evening).toBeVisible();
  // Overnight the league goes up; the first touch of the morning is «Отлично».
  news("league_up", '{"from": "silver", "to": "gold", "total": 1420}');
  await page.clock.fastForward("09:00:00");
  await evening.getByRole("button", { name: "Отлично" }).click();
  await expect(page.getByRole("dialog", { name: "Новая лига: Золото" })).toBeVisible();
  sql(`update public.xp_events set seen_at = now() where user_id = '${G.id}' and seen_at is null`);
});

test("2. home: the card above the feed, no layout shift", async ({ page }) => {
  await enter(page, G.email);
  await seeCongrats(page);
  await page.addInitScript(() => {
    (window as unknown as { __cls: number }).__cls = 0;
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as unknown as {
        value: number;
        hadRecentInput: boolean;
      }[]) {
        if (!e.hadRecentInput) (window as unknown as { __cls: number }).__cls += e.value;
      }
    }).observe({ type: "layout-shift", buffered: true });
  });
  await open(page, "/");
  const card = page.getByTestId("home-xp-card");
  await expect(card).toBeVisible();
  await expect(card).toContainText(/Золото · 1\s420 XP/);
  await expect(card).toContainText(/до Платины 1\s080 XP/);
  await expect(card.locator("[data-league-frame=gold]")).toBeVisible();
  // The battle is the block above the card (e2e/battle-live.spec.ts), not said twice.
  await expect(card).not.toContainText("батл");
  await expect(card.getByRole("link", { name: "Мой опыт" })).toHaveAttribute("href", /\/xp$/);
  const battle = page.getByTestId("home-battle");
  await expect(battle.getByTestId("home-battle-cta")).toHaveAttribute("href", "/battle");
  // Under the battle's block, above the feed «Туры на Tourricon».
  const feed = page.getByRole("heading", { level: 2, name: "Туры на Tourricon" });
  expect((await battle.boundingBox())!.y).toBeLessThan((await card.boundingBox())!.y);
  expect((await card.boundingBox())!.y).toBeLessThan((await feed.boundingBox())!.y);
  await page.waitForTimeout(1000);
  expect(await page.evaluate(() => (window as unknown as { __cls: number }).__cls)).toBeLessThan(
    0.1,
  );
});

test("3. home: a guest sees the promo to /battle", async ({ page }) => {
  await open(page, "/");
  const promo = page.getByTestId("home-xp-promo");
  await expect(promo).toBeVisible();
  await expect(promo).toContainText("Собирай опыт, открывай скидки");
  await expect(promo.getByRole("link")).toHaveAttribute("href", "/battle");
  await expect(page.getByTestId("home-xp-card")).toHaveCount(0);
  // The slot keeps its height whatever is in it: the same box for the guest and the signed in.
  const slot = page.getByTestId("home-xp-slot");
  const h = (await slot.boundingBox())!.height;
  expect(h).toBeGreaterThan(80);

  // A 320 px phone, in every language: the promo fits its slot — the button and
  // the badges inside the card's padding, nothing cut off.
  await page.setViewportSize({ width: 320, height: 700 });
  for (const path of ["/", "/en", "/ky"]) {
    await open(page, path);
    const card = page.getByTestId("home-xp-promo");
    await expect(card).toBeVisible();
    const fits = await card.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const pad = parseFloat(getComputedStyle(el).paddingBottom);
      return [...el.querySelectorAll("a, h2, p, [data-league-badge]")].every((c) => {
        const r = c.getBoundingClientRect();
        return r.height === 0 || (r.top >= box.top && r.bottom <= box.bottom - pad + 0.5);
      });
    });
    expect(fits, `${path}: the promo fits its slot at 320 px`).toBe(true);
  }
});

test("4. profile: frame, league and XP, achievements by their privacy", async ({ page }) => {
  // A guest on Гульнара's profile: «Достижения» are open to everyone.
  await open(page, `/u/${G.username}`);
  const profile = page.getByTestId("traveller-profile");
  await expect(profile.locator("[data-league-frame=gold]")).toBeVisible();
  await expect(page.getByTestId("profile-xp")).toContainText("Золото");
  await expect(page.getByTestId("profile-xp")).toContainText(/1\s420 XP/);
  await expect(page.getByTestId("counter-xp")).toContainText(/1\s420/);
  const ach = page.getByTestId("profile-achievements");
  await expect(ach.getByRole("heading", { name: "Достижения" })).toBeVisible();
  await expect(ach.locator("[data-achievement=first_tour]:not([data-locked])")).toBeVisible();
  await expect(ach.locator("[data-achievement=tours_5][data-locked=true]")).toHaveAttribute(
    "title",
    /.+/,
  );
  // Фарид keeps «Достижения» to himself: his friend sees the league, not the section.
  await enter(page, G.email);
  await seeCongrats(page);
  await open(page, `/u/${F.username}`);
  await expect(page.getByTestId("profile-xp")).toContainText("Серебро");
  await expect(page.getByTestId("profile-achievements")).toHaveCount(0);
  // The database answers the same: no achievements of Фарид for her.
  const r = await rpcAs(G.email, "get_traveller_xp", { p_user: F.id });
  expect(r.body).not.toHaveProperty("achievements");
  // His own profile: the section with its chip.
  await switchTo(page, F.email);
  await open(page, `/u/${F.username}`);
  const own = page.getByTestId("profile-achievements");
  await expect(own).toBeVisible();
  await expect(own.getByTestId("achievements-visibility")).toHaveAttribute("data-value", "only_me");
});

test("5. the league's frame in reviews, the friends list and at the organizer", async ({
  page,
}) => {
  await open(page, `/tours/${BURANA.slug}`);
  const review = page.locator("article", { hasText: "Башня Бурана — отличный день" });
  await expect(review.locator("[data-league-frame=gold]")).toBeVisible();

  await enter(page, F.email);
  await open(page, "/account/friends?tab=friends");
  const row = page.locator("li", { hasText: G.name }).first();
  await expect(row.locator("[data-league-frame=gold]")).toBeVisible();

  await switchTo(page, ORGANIZER);
  await open(page, `/organizer/bookings?id=${BOOKING}`);
  const sheet = page.getByRole("dialog");
  await expect(sheet.locator("[data-league-badge=gold]")).toBeVisible();
  await expect(sheet.getByText("Опытный турист")).toBeVisible();
  // The chat of the booking: the traveller in the league's frame.
  await open(page, `/organizer/bookings?chat=${BOOKING}`);
  await expect(page.getByTestId("booking-chat").locator("[data-league-frame=gold]")).toBeVisible();
});

test("6. /account/xp: total, leagues, achievements, how to earn", async ({ page }) => {
  await enter(page, G.email);
  await seeCongrats(page);
  await open(page, "/account/xp");
  await expect(page.getByRole("heading", { level: 1, name: "Опыт и награды" })).toBeVisible();
  const summary = page.getByTestId("xp-summary");
  await expect(summary).toContainText(/1\s420 XP/);
  await expect(summary.locator("[data-league-badge=gold]")).toBeVisible();
  await expect(summary.getByRole("progressbar")).toHaveAttribute(
    "aria-valuetext",
    /до Платины 1\s080 XP/,
  );
  const here = page.locator("[data-league-row=gold]");
  await expect(here).toContainText("ты здесь");
  await expect(page.locator("[data-league-row=silver]")).not.toContainText("ты здесь");
  await expect(page.locator("[data-league-row=silver]")).toContainText("eSIM −3%");
  await expect(page.locator("[data-league-row=gold]")).toContainText("Опытный турист");
  // «Мои награды» (task 10) in its place on the page.
  const rewards = page.getByTestId("my-rewards");
  await expect(rewards.getByRole("heading", { name: "Мои награды" })).toBeVisible();
  await expect(rewards.locator("[data-league-badge=gold]")).toBeVisible();
  const ach = page.getByTestId("xp-achievements");
  await expect(ach.locator("[data-achievement=first_tour]:not([data-locked])")).toBeVisible();
  await expect(ach.locator("[data-achievement=alt_4000][data-locked=true]")).toBeVisible();
  const earn = page.getByTestId("xp-earn");
  await expect(earn.getByRole("heading", { name: "Как заработать опыт" })).toBeVisible();
  await expect(earn.locator("[data-rule=tour_completed]")).toContainText("+100 XP");
  // Hikes «по заявке» only while claims are open (flag xp_claims, below).
  await expect(earn.locator("[data-rule=claim_4000]")).toHaveCount(0);
  // Never the ledger.
  await expect(page.getByText(/Журнал|promo|e2e/)).toHaveCount(0);
  // «Поделиться» of an earned achievement: the picture for stories.
  await ach
    .getByRole("button", { name: /^Поделиться: / })
    .first()
    .click();
  const share = page.getByRole("dialog", { name: "Поделиться достижением" });
  await expect(share.getByRole("img", { name: "Картинка для публикации" })).toBeVisible();
  // The link is the achievement's own page: its preview is the picture.
  const link = share.getByRole("textbox", { name: "Ссылка" });
  await expect(link).toHaveValue(new RegExp(`/u/${G.username}/a/first_tour\\?ref=1$`));
  await page.keyboard.press("Escape");
  await expect(share).toBeHidden();

  // «Достижения» not open to everyone: that page is a 404, so the link is the profile.
  sql(`insert into public.profile_privacy (user_id, achievements) values ('${G.id}', 'friends')
    on conflict (user_id) do update set achievements = 'friends'`);
  try {
    await page.reload();
    const asked = page.waitForResponse("**/rpc/get_achievement_page*");
    await ach
      .getByRole("button", { name: /^Поделиться: / })
      .first()
      .click();
    await asked;
    await expect(link).toHaveValue(new RegExp(`/u/${G.username}\\?ref=1$`));
    await page.keyboard.press("Escape");
  } finally {
    sql(`update public.profile_privacy set achievements = 'everyone' where user_id = '${G.id}'`);
  }

  // Without a nick there is no page of the person to lead to, and the battle's
  // page may be closed to the friend: the link is the home page.
  sql(`update public.profiles set username = null where id = '${G.id}'`);
  try {
    await page.reload();
    await ach
      .getByRole("button", { name: /^Поделиться: / })
      .first()
      .click();
    await expect(share.getByRole("textbox", { name: "Ссылка" })).toHaveValue(
      /^https?:\/\/[^/]+\/$/,
    );
    await page.keyboard.press("Escape");
  } finally {
    sql(`update public.profiles set username = '${G.username}' where id = '${G.id}'`);
  }
  await expect(ach.locator("[data-locked=true]").first()).toBeVisible();
  await expect(ach.getByRole("button", { name: /^Поделиться: / })).toHaveCount(1);
  // The menu leads here.
  await expect(page.getByRole("link", { name: "Опыт и награды" }).first()).toHaveAttribute(
    "href",
    "/account/xp",
  );
  // «Мои заявки на походы» only with the flag xp_claims.
  await expect(page.getByRole("link", { name: "Мои заявки на походы" })).toHaveCount(0);
  setFlag("xp_claims", "all");
  await page.reload();
  await expect(page.getByRole("link", { name: "Мои заявки на походы" })).toHaveAttribute(
    "href",
    "/account/xp/claims",
  );
  await expect(earn.locator("[data-rule=claim_4000]")).toContainText("+150 XP");
  setFlag("xp_claims", "off");

  await open(page, "/en/account/xp");
  await expect(
    page.getByRole("heading", { level: 1, name: "Experience and rewards" }),
  ).toBeVisible();
  await expect(page.locator("[data-league-row=gold]")).toContainText("you are here");
});

test("6b. a league up taken back before the visit is no news", async ({ page }) => {
  // Фарид (Серебро): Золото and back to Серебро (a correction) — both unseen.
  sql(`update public.xp_events set seen_at = now() where user_id = '${F.id}' and seen_at is null`);
  sql(`insert into public.xp_events (user_id, kind, payload) values
    ('${F.id}', 'league_up', '{"from": "silver", "to": "gold", "total": 1050}'),
    ('${F.id}', 'league_down', '{"from": "gold", "to": "silver", "total": 300}')`);
  await enter(page, F.email);
  await open(page, "/");
  // Both are marked seen without a word: no «Новая лига: Золото» for a league he has not.
  await expect
    .poll(() =>
      sql(
        `select count(*) from public.xp_events where user_id = '${F.id}' and kind like 'league%' and seen_at is null`,
      ),
    )
    .toBe("0");
  await expect(page.getByRole("dialog", { name: /Новая лига/ })).toHaveCount(0);
});

test("6d. only a decision on a claim unseen: the congratulation is not loaded", async ({
  page,
}) => {
  // claim_decided and season_result are never marked seen (the claims page and
  // /battle show them): they are no reason to load the dialog on every page.
  sql(`update public.xp_events set seen_at = now() where user_id = '${F.id}' and seen_at is null`);
  sql(`insert into public.xp_events (user_id, kind, payload) values
    ('${F.id}', 'claim_decided', '{"claim_id": "e2e", "decision": "reject"}')`);
  const loaded: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("LeagueUpDialog")) loaded.push(r.url());
  });
  await enter(page, F.email);
  await open(page, "/");
  await page.waitForLoadState("networkidle");
  expect(loaded).toEqual([]);
  await expect(page.getByRole("dialog", { name: /Новая лига|Новое достижение/ })).toHaveCount(0);
});

test("6c. home: joined the battle — the region instead of the invitation", async ({ page }) => {
  // Last of the signed-in tests: joining the battle gives experience (the totals above are 1 420).
  await enter(page, G.email);
  await seeCongrats(page);
  await open(page, "/");
  const block = page.getByTestId("home-battle");
  await expect(block.getByTestId("home-battle-cta")).toBeVisible();
  await expect(block.getByTestId("home-battle-me")).toHaveCount(0);

  // Joined (task 8): «Ты за Нарын…» instead of the invitation (spec 9.1; docs/battle.md, «Главная»).
  const joined = await rpcAs(G.email, "battle_join", {
    p_region: "naryn",
    p_city: null,
    p_show_city: false,
    p_show_in_ranking: true,
  });
  expect(joined.status, JSON.stringify(joined.body)).toBeLessThan(300);
  try {
    await page.reload();
    await page.waitForLoadState("networkidle");
    await expect(block.getByTestId("home-battle-me")).toContainText("Нарын");
  } finally {
    await rpcAs(G.email, "battle_leave", {});
  }
});

test("7. the flag off: none of it", async ({ page }) => {
  setFlag("battle", "off");
  try {
    await enter(page, G.email);
    await open(page, "/");
    await expect(page.getByTestId("home-xp-slot")).toHaveCount(0);
    await open(page, `/u/${G.username}`);
    await expect(page.getByTestId("traveller-profile")).toBeVisible();
    await expect(page.locator("[data-league-frame]")).toHaveCount(0);
    await expect(page.getByTestId("profile-xp")).toHaveCount(0);
    await expect(page.getByTestId("profile-achievements")).toHaveCount(0);
    await open(page, "/account/xp");
    await expect(page.getByRole("heading", { name: "Опыт и награды" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Опыт и награды" })).toHaveCount(0);
    // The flags cannot be read at all: back to the cabinet too, not an empty page.
    const flags = "**/rest/v1/rpc/get_site_flags*";
    await page.route(flags, (route) =>
      route.fulfill({ status: 503, contentType: "application/json", body: "{}" }),
    );
    await page.goto("/account/xp");
    await expect(page).toHaveURL(/\/account$/, { timeout: 20_000 });
    await page.unroute(flags);
    await open(page, `/tours/${BURANA.slug}`);
    await expect(page.locator("[data-league-frame]")).toHaveCount(0);
  } finally {
    setFlag("battle", "all");
  }
});

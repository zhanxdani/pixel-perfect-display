import { expect, test, type Page } from "@playwright/test";
import {
  forgetLanguage,
  markXpSeen,
  newTraveller,
  open,
  rpcAs,
  signIn,
  signOut,
  sql,
  setFlag,
} from "./support/helpers";

// The battle made visible (docs/battle.md, «Шапка», «Блок на главной», «Лента
// и обгоны»; flags «battle» and «battle_nav»): the tab «Батл» in the header
// with LIVE and the number of participants, no «Туры» there; the card in the
// phone's menu; the block right under the home hero — podium, countdown,
// feed, «Выйти на батл», a participant's «Ты за …»; the feed never shows a
// hidden participant; a poll every 45 s brings an overtake, and nothing is
// asked in a hidden tab; /battle — the race and the feed; reduced motion; the
// pinned call of a guest and of a signed-in traveller next to the helper;
// «Поделиться» for a participant; «+N очков» on the tour cards.

test.describe.configure({ mode: "serial" });

const STAMP = Date.now() % 1_000_000;
const nick = (n: string) => `bl${n}${STAMP}`;
const mail = (n: string) => `battle-live-${n}-${STAMP}@e2e.kg`;

/** Issyk-Kul 870, Chui 670, Naryn 490 — the two bonuses of joining (70) with the points. */
const PEOPLE = [
  { n: "aidai", region: "issyk_kul", points: 800, city: "Чолпон-Ата", showCity: true, shown: true },
  { n: "nurik", region: "chui", points: 600, city: "Токмок", showCity: false, shown: true },
  { n: "hidden", region: "naryn", points: 300, city: "Секретное", showCity: true, shown: false },
  { n: "dastan", region: "naryn", points: 50, city: null, showCity: false, shown: true },
] as const;
const NEWCOMER = "newcomer";

const flags = (battle: "all" | "off", nav: "all" | "off") => {
  setFlag("battle", battle);
  setFlag("battle_nav", nav);
};
const uid = (email: string) => sql(`select id from auth.users where email = '${email}'`);
const hasNoSideScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
/** CSS animations (keyframes, not the short transitions) still running inside an element. */
const running = (page: Page, testId: string) =>
  page.getByTestId(testId).evaluate((el) =>
    el
      .getAnimations({ subtree: true })
      .filter((a) => a.playState === "running" && "animationName" in a)
      .map((a) => (a as CSSAnimation).animationName),
  );

test.beforeAll(async () => {
  flags("all", "all");
  // A clean battle: no seasons, no participants (the other specs make their own).
  sql(`delete from public.battle_seasons where true`);
  sql(`delete from public.battle_participants where true`);
  sql(`insert into public.battle_seasons (names, starts_at, ends_at)
    values ('{"ru": "Зима 2027", "en": "Winter 2027", "ky": "Кыш 2027"}',
      now() - interval '1 day', now() + interval '20 days')`);
  sql(`select public.battle_close_seasons()`);
  for (const p of PEOPLE) newTraveller(mail(p.n), nick(p.n));
  newTraveller(mail(NEWCOMER), nick(NEWCOMER));
  for (const p of PEOPLE) {
    const r = await rpcAs(mail(p.n), "battle_join", {
      p_region: p.region,
      p_city: p.city,
      p_show_city: p.showCity,
      p_show_in_ranking: p.shown,
    });
    expect(r.status, `${p.n} joins`).toBeLessThan(300);
    sql(
      // A review: «Отзывы» are open to everyone by default, so the award is in the feed.
      `select public.xp_award('${uid(mail(p.n))}', ${p.points}, 'review', 'bl-${p.n}-${STAMP}', 'review')`,
    );
    markXpSeen(mail(p.n));
  }
  markXpSeen(mail(NEWCOMER));
  // The places as they stand: the next count sees the overtake (pg_cron runs it every minute).
  sql(`select public.battle_track_places()`);
  sql(`delete from public.battle_overtakes where true`);
});

test.afterAll(() => {
  flags("off", "off");
  sql(`delete from public.battle_seasons where true`);
  sql(`delete from public.battle_participants where true`);
});

test("1. header: «Батл» with LIVE and the participants, no «Туры»; the admin's switch", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page, "/");
  const header = page.locator("header");
  await expect(header.getByRole("link", { name: "Туры", exact: true })).toHaveCount(0);
  const tab = page.getByTestId("battle-nav-tab");
  await expect(tab).toBeVisible();
  await expect(tab).toHaveAttribute("href", "/battle");
  await expect(tab).toContainText("Батл");
  // LIVE and, in the same badge, the number of participants — four are in the battle.
  const badge = page.getByTestId("battle-nav-badge");
  await expect(badge).toContainText("LIVE");
  await expect(page.getByTestId("battle-nav-count")).toContainText("4");
  await expect(page.getByTestId("battle-nav-count")).toContainText("в батле 4 участника");
  // The badge keeps one width while the two swap.
  const width = (await badge.boundingBox())!.width;
  await page.waitForTimeout(1500);
  expect((await badge.boundingBox())!.width).toBeCloseTo(width, 0);
  // Only transform and opacity move.
  const moved = await tab.evaluate((el) =>
    el
      .getAnimations({ subtree: true })
      .flatMap((a) => (a.effect as KeyframeEffect).getKeyframes())
      .flatMap((k) => Object.keys(k))
      .filter((k) => !["offset", "easing", "composite", "computedOffset"].includes(k)),
  );
  expect(
    moved.every((k) => k === "transform" || k === "opacity"),
    moved.join(),
  ).toBe(true);
  await expect(page).toHaveURL(/\/$/);
  await tab.click();
  await expect(page).toHaveURL(/\/battle$/);
  await expect(page.getByTestId("battle-page")).toBeVisible();
  await expect(tab).toHaveAttribute("aria-current", "page");

  // Reduced motion: LIVE stays, nothing runs.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page, "/");
  await expect(page.getByTestId("battle-nav-badge")).toContainText("LIVE");
  expect(await running(page, "battle-nav-tab")).toEqual([]);
  await page.emulateMedia({ reducedMotion: "no-preference" });

  // The admin hides the button: the page and the home block stay.
  flags("all", "off");
  await open(page, "/");
  await expect(page.getByTestId("home-battle")).toBeVisible();
  await expect(page.getByTestId("battle-nav-tab")).toHaveCount(0);
  await open(page, "/battle");
  await expect(page.getByTestId("battle-page")).toBeVisible();
  // The button alone does not open the battle.
  flags("off", "all");
  await open(page, "/");
  await expect(page.getByTestId("flags-probe")).toHaveAttribute("data-flags-on", /battle_nav/);
  await expect(page.getByTestId("battle-nav-tab")).toHaveCount(0);
  await expect(page.getByTestId("home-battle")).toHaveCount(0);
  flags("all", "all");
});

test("2. phone: the card in the menu, nothing spills from 320 px", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, "/");
  await page.getByRole("button", { name: "Открыть меню" }).click();
  const menu = page.locator("header nav");
  const card = page.getByTestId("battle-menu-card");
  await expect(card).toBeVisible();
  await expect(card).toHaveAttribute("href", "/battle");
  await expect(card).toContainText("Батл областей");
  await expect(card).toContainText("Лидер — Иссык-Куль");
  await expect(card).toContainText(/осталось \d+ дн/);
  await expect(menu.getByRole("link", { name: "Туры", exact: true })).toHaveCount(0);
  await card.click();
  await expect(page).toHaveURL(/\/battle$/);

  for (const width of [320, 360]) {
    await page.setViewportSize({ width, height: 700 });
    for (const path of ["/", "/battle", "/ky/battle"]) {
      await open(page, path);
      await expect(page.getByTestId(path === "/" ? "home-battle" : "battle-page")).toBeVisible();
      expect(await hasNoSideScroll(page), `${path} at ${width}`).toBe(true);
    }
    // /ky/battle left Kyrgyz as the visitor's language.
    await forgetLanguage(page);
    await open(page, "/");
    await page.getByRole("button", { name: "Открыть меню" }).click();
    await expect(page.getByTestId("battle-menu-card")).toBeVisible();
    expect(await hasNoSideScroll(page), `menu at ${width}`).toBe(true);
  }
});

test("3. home: the block under the first screen; the feed without the hidden", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.addInitScript(() => {
    (window as unknown as { __cls: number }).__cls = 0;
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as unknown as {
        hadRecentInput: boolean;
        value: number;
      }[]) {
        if (!e.hadRecentInput) (window as unknown as { __cls: number }).__cls += e.value;
      }
    }).observe({ type: "layout-shift", buffered: true });
  });
  await open(page, "/");
  const block = page.getByTestId("home-battle");
  await expect(block).toBeVisible();
  // Right under the first screen, before the feed of tours.
  const hero = page.locator("h1").first();
  const tours = page.getByRole("heading", { level: 2, name: "Туры на Tourricon" });
  const top = (await block.boundingBox())!.y;
  expect((await hero.boundingBox())!.y).toBeLessThan(top);
  expect(top).toBeLessThan((await tours.boundingBox())!.y);

  await expect(block).toContainText("LIVE");
  await expect(block).toContainText("Зима 2027");
  await expect(block.getByTestId("battle-countdown")).toBeVisible();
  const cta = block.getByTestId("home-battle-cta");
  await expect(cta).toContainText("Выйти на батл");
  await expect(cta).toHaveAttribute("href", "/battle");
  // The three best regions, the leader first by rank.
  const podium = block.getByTestId("battle-podium");
  await expect(podium.locator("[data-rank='1']")).toContainText("Иссык-Куль");
  await expect(podium.locator("[data-rank='2']")).toContainText("Чуй");
  await expect(podium.locator("[data-rank='3']")).toContainText("Нарын");
  await expect(block.getByTestId("battle-map-pulse").first()).toBeAttached();

  // The feed: visible participants, a town only with consent — and no hidden one.
  const feed = block.getByTestId("battle-feed");
  await expect(feed.getByTestId("battle-feed-item").first()).toBeVisible();
  await expect(feed).toContainText(`@${nick("dastan")}`);
  await expect(feed).toContainText("+50");
  const html = await page.content();
  expect(html).not.toContain(nick("hidden"));
  expect(html).not.toContain("Секретное");
  expect(html).not.toContain("Токмок");
  const answer = await page.evaluate(async (url) => {
    const r = await fetch(url);
    return r.text();
  }, "/battle");
  expect(answer).not.toContain(nick("hidden"));

  await page.waitForTimeout(1000);
  expect(await page.evaluate(() => (window as unknown as { __cls: number }).__cls)).toBeLessThan(
    0.05,
  );

  // A participant: «Ты за Нарын · 3-е место · до 2-го места 180 очков».
  await signIn(page, mail("dastan"));
  // One line for one person: the whole battle (every region, the best fifty) is not asked for.
  const whole: string[] = [];
  page.on("request", (r) => {
    if (/\/rpc\/get_battle(\?|$)/.test(r.url())) whole.push(r.url());
  });
  await open(page, "/");
  const me = page.getByTestId("home-battle-me");
  await expect(me).toContainText("Ты за Нарын");
  await expect(me).toContainText("3-е место");
  await expect(me).toContainText(/до 2-го места 180 очков/);
  await expect(me).toContainText("мой вклад");
  expect(whole).toEqual([]);
  await expect(page.getByTestId("home-battle-cta")).not.toContainText("Выйти на батл");
});

test("4. a poll every 45 s brings the overtake; a hidden tab asks nothing", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  let asked = 0;
  page.on("request", (r) => {
    if (r.url().includes("/rpc/get_battle_feed")) asked += 1;
  });
  await page.clock.install();
  await open(page, "/");
  const block = page.getByTestId("home-battle");
  await expect(block.getByTestId("battle-feed-item").first()).toBeVisible();
  // The header and the block read once together.
  expect(asked).toBe(1);
  await expect(block.getByTestId("battle-overtake")).toHaveCount(0);

  // Naryn (490) passes Chui (670).
  sql(
    `select public.xp_award('${uid(mail("dastan"))}', 300, 'review', 'bl-pass-${STAMP}', 'review')`,
  );
  sql(`select public.battle_track_places()`);
  await page.clock.fastForward(46_000);
  await expect.poll(() => asked).toBe(2);
  await expect(block.getByTestId("battle-overtake")).toContainText("Нарын обогнал Чуй");
  await expect(block.getByTestId("battle-overtake-toast")).toContainText("Нарын обогнал Чуй");
  await expect(block.getByTestId("battle-feed-item").first()).toContainText("+300");
  await expect(block.getByTestId("battle-feed-item").first()).toHaveAttribute("data-new", "true");
  await expect(block.getByTestId("battle-podium").locator("[data-rank='2']")).toContainText(
    "Нарын",
  );

  // A hidden tab: the animations stand, nothing is asked.
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
    Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(block).toHaveAttribute("data-live", "off");
  expect(await running(page, "home-battle")).toEqual([]);
  await page.clock.fastForward(100_000);
  await page.waitForTimeout(300);
  expect(asked).toBe(2);
  // Back: one read at once.
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => "visible",
    });
    Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(block).toHaveAttribute("data-live", "on");
  await expect.poll(() => asked).toBe(3);

  // Off screen: the block's animations stand too.
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(block).toHaveAttribute("data-live", "off");
  expect(await running(page, "home-battle")).toEqual([]);
});

test("5. /battle: the race, the feed, the sticky call on a phone; reduced motion", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await open(page, "/battle");
  await expect(page.getByTestId("battle-page")).toBeVisible();
  const rows = page.getByTestId("battle-race-row");
  await expect(rows).toHaveCount(9);
  await expect(rows.nth(0)).toContainText("Иссык-Кульская область");
  await expect(rows.nth(1)).toContainText("Нарынская область");
  await expect(rows.nth(2)).toContainText("Чуйская область");
  await expect(page.getByTestId("battle-countdown").first()).toBeVisible();
  const feed = page.getByTestId("battle-feed").first();
  await expect(feed.getByTestId("battle-feed-item").first()).toBeVisible();
  await expect(feed.getByTestId("battle-feed-overtake").first()).toContainText("Нарын обогнал Чуй");
  expect(await page.content()).not.toContain(nick("hidden"));
  // Only transform and opacity move on the page.
  const moved = await page.getByTestId("battle-page").evaluate((el) =>
    el
      .getAnimations({ subtree: true })
      .flatMap((a) => (a.effect as KeyframeEffect).getKeyframes())
      .flatMap((k) => Object.keys(k))
      .filter((k) => !["offset", "easing", "composite", "computedOffset"].includes(k)),
  );
  expect(
    moved.every((k) => k === "transform" || k === "opacity"),
    moved.join(),
  ).toBe(true);

  // Reduced motion: nothing runs.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page, "/battle");
  await expect(page.getByTestId("battle-race-row")).toHaveCount(9);
  await page.waitForTimeout(500);
  expect(await running(page, "battle-page")).toEqual([]);
  await page.emulateMedia({ reducedMotion: "no-preference" });

  // The season's line and the countdown count the days alike.
  const line = await page.getByTestId("battle-season").textContent();
  const days = await page
    .getByTestId("battle-countdown")
    .first()
    .locator(".battle-cd-num .sr-only")
    .first()
    .textContent();
  expect(Number(/осталось (\d+) дн/.exec(line ?? "")?.[1])).toBe(Number(days));

  // A phone, a guest: a short call in the left corner once the hero's button is away —
  // beside the helper, above «Войти / Регистрация».
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, "/battle");
  await expect(page.getByTestId("battle-hero-cta")).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 1400));
  const sticky = page.getByTestId("battle-sticky-cta");
  const helper = page.getByTestId("kochkor-button");
  await expect(sticky).toBeVisible();
  await expect(sticky).toContainText("Выйти на батл");
  await expect(sticky).toHaveAttribute("href", /\/login\?redirect=/);
  await expect(helper).toBeVisible();
  await expect(page.getByTestId("auth-bar")).toBeVisible();
  await page.waitForTimeout(400);
  const guest = (await sticky.boundingBox())!;
  const ram = (await helper.boundingBox())!;
  const bar = (await page.getByTestId("auth-bar").boundingBox())!;
  expect(guest.x).toBeGreaterThanOrEqual(0);
  expect(guest.x + guest.width).toBeLessThan(390 / 2 + 20);
  expect(guest.x + guest.width).toBeLessThanOrEqual(ram.x);
  expect(guest.y + guest.height).toBeLessThanOrEqual(bar.y);
  expect(ram.y + ram.height).toBeLessThanOrEqual(bar.y);
  expect(await hasNoSideScroll(page)).toBe(true);

  // Signed in and not in the battle: the call across the screen above the tab bar,
  // the helper over it.
  await signIn(page, mail(NEWCOMER));
  await open(page, "/battle");
  await expect(page.getByTestId("battle-hero-cta")).toBeVisible();
  await expect(page.getByTestId("battle-hero-share")).toHaveCount(0);
  await page.evaluate(() => window.scrollTo(0, 1400));
  await expect(sticky).toBeVisible();
  await expect(helper).toBeVisible();
  await page.waitForTimeout(400);
  const box = (await sticky.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  expect(box.width).toBeGreaterThan(300);
  expect(box.y + box.height).toBeLessThanOrEqual(844);
  const over = (await helper.boundingBox())!;
  expect(over.y + over.height).toBeLessThanOrEqual(box.y);
  expect(await hasNoSideScroll(page)).toBe(true);

  // A participant: «Поделиться» in the call's place, nothing pinned.
  await signOut(page);
  // The award of test 4 moved him up a league: that congratulation is not this test's.
  markXpSeen(mail("dastan"));
  await signIn(page, mail("dastan"));
  await open(page, "/battle");
  const share = page.getByTestId("battle-hero-share");
  await expect(share).toBeVisible();
  await expect(share).toContainText("Поделиться");
  await expect(page.getByTestId("battle-hero-cta")).toHaveCount(0);
  await expect(sticky).toHaveCount(0);
  await share.click();
  await expect(page.getByRole("heading", { name: "Поделиться батлом" })).toBeVisible();
});

test("6. tour cards: «+N очков» from the rules of experience, the cards keep their size", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const amount = (code: string) =>
    Number(sql(`select amount from public.xp_rules where code = '${code}' and enabled`));
  const base = amount("tour_completed");
  const multiday = amount("tour_multiday");
  expect(base).toBeGreaterThan(0);
  await open(page, "/tours");
  const cards = page.locator("a[href^='/tours/']").filter({ has: page.locator("h3") });
  await expect(cards.first().getByTestId("tour-battle-points")).toBeVisible();
  const n = await cards.count();
  expect(n).toBeGreaterThan(0);
  const heights: number[] = [];
  let long = 0;
  for (let i = 0; i < n; i++) {
    const card = cards.nth(i);
    const slug = (await card.getAttribute("href"))!.split("/").pop()!;
    const hours = sql(
      `select coalesce(duration_hours::text, '') from public.tours where slug = '${slug}'`,
    );
    // «tour_multiday»: longer than a day (min_days 2) — and only when the card knows the duration.
    const points = base + (hours !== "" && Number(hours) > 24 ? multiday : 0);
    if (points > base) long += 1;
    const badge = card.getByTestId("tour-battle-points");
    await expect(badge).toHaveText(new RegExp(`^\\+${points} очк`));
    // Over the photo: inside the card, taking no room of its own.
    expect(await badge.evaluate((el) => getComputedStyle(el).position)).toBe("absolute");
    heights.push((await card.boundingBox())!.height);
  }
  expect(long, "the seed has a tour longer than a day").toBeGreaterThan(0);

  // The flag off: no badge, the same cards.
  flags("off", "off");
  await open(page, "/tours");
  await expect(cards.first()).toBeVisible();
  await expect(page.getByTestId("tour-battle-points")).toHaveCount(0);
  for (let i = 0; i < n; i++) {
    expect((await cards.nth(i).boundingBox())!.height).toBeCloseTo(heights[i]!, 0);
  }
  flags("all", "all");
});

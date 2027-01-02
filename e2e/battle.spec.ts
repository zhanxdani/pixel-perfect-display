import { expect, test, type Page } from "@playwright/test";
import {
  APP_URL,
  markXpSeen,
  newTraveller,
  open,
  rpcAs,
  signIn,
  sql,
  setFlag,
} from "./support/helpers";

// «Батл областей» (docs/battle.md): the page /battle (and /en/…) on a 360 px
// phone and at 1280, in the light theme and against a dark set of tokens —
// the season, the map, the regions' ranking, «Стань первым», the people's
// ranking (a hidden participant without a nick, a town only with consent), the
// guest's call, joining, the settings, «Поделиться», the link preview with the
// leader; the flag off; the admin's seasons with «Скачать» and a recount.

test.describe.configure({ mode: "serial" });

const STAMP = Date.now() % 1_000_000;
const nick = (n: string) => `bt${n}${STAMP}`;
const mail = (n: string) => `battle-${n}-${STAMP}@e2e.kg`;
const ADMIN = "admin@e2e.kg";

/** Seeded participants: region, points, visibility. */
const PEOPLE = [
  { n: "aidai", region: "issyk_kul", points: 2310, city: null, showCity: false, shown: true },
  { n: "nurik", region: "bishkek", points: 2050, city: "Бишкек", showCity: true, shown: true },
  { n: "hidden", region: "naryn", points: 900, city: "Секретное", showCity: false, shown: false },
  { n: "karakol", region: "issyk_kul", points: 500, city: "Каракол", showCity: true, shown: true },
  { n: "cholpon", region: "issyk_kul", points: 300, city: "Чолпон", showCity: false, shown: true },
] as const;
const JOINER = { n: "joiner" };

const uid = (email: string) => sql(`select id from auth.users where email = '${email}'`);

/** The midnight in Bishkek `days` from today, as SQL. */
const midnight = (days: number) =>
  `((date_trunc('day', now() at time zone 'Asia/Bishkek') + interval '${days} days') at time zone 'Asia/Bishkek')`;

test.beforeAll(async () => {
  setFlag("battle", "all");
  // A clean battle: no seasons, no participants (other specs do not use them).
  sql(`delete from public.battle_seasons where true`);
  sql(`delete from public.battle_participants where true`);
  // A finished season: open while the people join and Naryn's points come in,
  // then moved into the past and closed by the hourly job.
  sql(`insert into public.battle_seasons (names, starts_at, ends_at)
    values ('{"ru": "Осень 2026", "en": "Autumn 2026", "ky": "Күз 2026"}',
      now() - interval '60 days', now() + interval '1 hour')`);
  for (const p of PEOPLE) newTraveller(mail(p.n), nick(p.n));
  newTraveller(mail(JOINER.n), nick(JOINER.n));
  for (const p of PEOPLE) {
    const r = await rpcAs(mail(p.n), "battle_join", {
      p_region: p.region,
      p_city: p.city,
      p_show_city: p.showCity,
      p_show_in_ranking: p.shown,
    });
    expect(r.status, `${p.n} joins`).toBeLessThan(300);
  }
  sql(
    `select public.xp_award('${uid(mail("hidden"))}', 400, 'booking', 'bt-past-${STAMP}', 'tour_completed')`,
  );
  // They joined during that season: the close keeps who was in it then.
  sql(`update public.battle_participants set joined_at = now() - interval '10 days' where true`);
  sql(`update public.battle_seasons set ends_at = now() - interval '3 days'
    where names ->> 'ru' = 'Осень 2026'`);
  sql(`select public.battle_close_seasons()`);
  // The current season, 43 days left; the participants' points in it.
  sql(`insert into public.battle_seasons (names, starts_at, ends_at)
    values ('{"ru": "Зима 2027", "en": "Winter 2027", "ky": "Кыш 2027"}', now() - interval '1 day', ${midnight(43)})`);
  sql(`select public.battle_close_seasons()`);
  for (const p of PEOPLE) {
    sql(
      `select public.xp_award('${uid(mail(p.n))}', ${p.points}, 'booking', 'bt-${p.n}-${STAMP}', 'tour_completed')`,
    );
  }
});

test.afterAll(() => {
  setFlag("battle", "off");
});

const hasNoSideScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

/** A dark set of the site's tokens, as a dark theme would have them. */
async function darkTokens(page: Page) {
  await page.addStyleTag({
    content: `.dark {
      --background: oklch(0.18 0.006 247); --foreground: oklch(0.96 0.004 95);
      --card: oklch(0.22 0.006 247); --card-foreground: oklch(0.96 0.004 95);
      --primary: oklch(0.72 0.09 200); --primary-foreground: oklch(0.18 0.006 247);
      --secondary: oklch(0.3 0.02 200); --secondary-foreground: oklch(0.96 0.004 95);
      --muted: oklch(0.27 0.006 247); --muted-foreground: oklch(0.72 0.01 248);
      --accent: oklch(0.3 0.02 200); --border: oklch(0.32 0.006 247); --ring: oklch(0.72 0.09 200);
    }
    .dark body { background-color: var(--background); color: var(--foreground); }`,
  });
  await page.evaluate(() => document.documentElement.classList.add("dark"));
}

/** WCAG contrast of an element's text against the card it stands on. */
function textContrast(page: Page, selector: string) {
  return page
    .locator(selector)
    .first()
    .evaluate((el) => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 1;
      const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
      const rgb = (c: string) => {
        ctx.clearRect(0, 0, 1, 1);
        ctx.fillStyle = c;
        ctx.fillRect(0, 0, 1, 1);
        return [...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)];
      };
      const lum = (c: string) => {
        const [r, g, b] = rgb(c).map((v) => {
          const s = v / 255;
          return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
      };
      let bgEl: Element | null = el;
      let bg = "rgba(0, 0, 0, 0)";
      while (bgEl) {
        bg = getComputedStyle(bgEl).backgroundColor;
        if (!/rgba\(.*,\s*0\)$/.test(bg) && bg !== "transparent") break;
        bgEl = bgEl.parentElement;
      }
      const a = lum(getComputedStyle(el).color);
      const b = lum(bg);
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    });
}

for (const [label, size] of [
  ["360 px", { width: 360, height: 780 }],
  ["1280", { width: 1280, height: 900 }],
] as const) {
  test(`${label}: a guest sees the season, the map, the regions and the people`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    await open(page, "/battle");
    await expect(page.getByRole("heading", { level: 1, name: "Батл областей" })).toBeVisible();
    await expect(page.getByTestId("battle-season")).toHaveText(
      // Whole days, as the countdown counts them: the season ends at midnight 43 days ahead.
      /^Сезон «Зима 2027» · осталось (42|43) дн(я|ей)$/,
    );
    await expect(page.getByTestId("kyrgyzstan-map")).toBeVisible();

    // The regions in place order: Issyk-Kul (2310 + 500 + 300), Bishkek, Naryn.
    const rows = page.getByTestId("battle-regions").locator("[data-region-row]");
    await expect(rows).toHaveCount(9);
    await expect(rows.nth(0)).toHaveAttribute("data-region-row", "issyk_kul");
    await expect(rows.nth(0)).toContainText("Иссык-Кульская область");
    await expect(rows.nth(0)).toContainText(/3 участника · в среднем 1\s037/);
    await expect(rows.nth(0)).toContainText(/3\s110/);
    await expect(rows.nth(1)).toHaveAttribute("data-region-row", "bishkek");
    // Fewer than 3 participants: «Стань первым», not a zero.
    await expect(rows.nth(1)).toContainText("Стань первым за Бишкек");
    // The map: the points on the leading region, its fill by its place.
    await expect(page.locator('[data-testid="kyrgyzstan-map"] text').first()).toBeAttached();
    await expect(page.getByTestId("battle-be-first")).toContainText(
      "Стань первым за Нарынскую область",
    );

    // People: medals, nicks and leagues; a hidden one without a nick; a town only with consent.
    const top = page.getByTestId("battle-top");
    await expect(top.locator("[data-top-row]")).toHaveCount(5);
    await expect(top.locator('[data-top-row="1"]')).toContainText(`@${nick("aidai")}`);
    await expect(top.locator('[data-top-row="1"]')).toContainText("🥇");
    await expect(top.locator('[data-top-row="1"] [data-league-badge]')).toBeVisible();
    await expect(top.locator('[data-top-row="2"]')).toContainText("Бишкек");
    const hidden = top.locator("[data-hidden]");
    await expect(hidden).toHaveCount(1);
    await expect(hidden).toContainText("Скрытый участник");
    await expect(top).not.toContainText(nick("hidden"));
    await expect(top).not.toContainText("Секретное");
    await expect(top).toContainText("Каракол");
    await expect(top).not.toContainText("Чолпон");

    // The guest's call.
    await expect(page.getByTestId("battle-guest-cta")).toHaveText("Войти и выйти на батл");
    await expect(page.getByTestId("battle-guest-cta")).toHaveAttribute(
      "href",
      "/login?redirect=%2Fbattle",
    );
    expect(await hasNoSideScroll(page)).toBe(true);

    // A region: its panel and its own top.
    await page.locator('[data-region-row="issyk_kul"]').click();
    await expect(page).toHaveURL(/region=issyk_kul/);
    await expect(page.getByTestId("battle-region-panel")).toContainText("1-е место");
    await expect(top.getByRole("heading")).toHaveText("Лучшие: Иссык-Кульская область");
    await expect(top.locator("[data-top-row]")).toHaveCount(3);
    await expect(top).not.toContainText(nick("nurik"));
    expect(await hasNoSideScroll(page)).toBe(true);

    // The dark theme's tokens: the text stays readable on the cards.
    await darkTokens(page);
    expect(await textContrast(page, '[data-top-row="1"] a')).toBeGreaterThanOrEqual(4.5);
    expect(await textContrast(page, "[data-testid=battle-season]")).toBeGreaterThanOrEqual(4.5);
    await expect(page.getByTestId("battle-region-panel")).toBeVisible();
  });
}

test("en: the page in English, the past season with its winner", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await open(page, "/en/battle");
  await expect(page.getByRole("heading", { level: 1, name: "Battle of Regions" })).toBeVisible();
  await expect(page.getByTestId("battle-season")).toHaveText(
    /^Season “Winter 2027” · (42|43) days left$/,
  );
  await expect(page.getByTestId("battle-regions")).toContainText("Issyk-Kul Region");
  await expect(page.getByTestId("battle-regions")).toContainText("Be the first for Bishkek");
  await expect(page.getByTestId("battle-top")).toContainText("Hidden participant");
  await expect(page.getByTestId("battle-guest-cta")).toHaveText("Sign in and join the battle");
  expect(await hasNoSideScroll(page)).toBe(true);

  // A past season: its final map and its winner; a region's top 10.
  const picker = page.getByTestId("battle-season-picker");
  await expect(picker).toBeVisible();
  await picker.selectOption({ label: "Autumn 2026" });
  await expect(page.getByTestId("battle-season")).toHaveText(
    "Season “Autumn 2026” · The season is over",
  );
  await expect(page.getByTestId("battle-winner")).toContainText("Season winner: Naryn Region");
  await expect(page.getByTestId("battle-me")).toHaveCount(0);
  await page.locator('[data-region-row="naryn"]').click();
  await expect(page.getByTestId("battle-top").locator("[data-top-row]")).toHaveCount(1);
  await expect(page.getByTestId("battle-top")).toContainText("Hidden participant");

  await page.setViewportSize({ width: 1280, height: 900 });
  await darkTokens(page);
  expect(await textContrast(page, "[data-testid=battle-winner] p")).toBeGreaterThanOrEqual(4.5);
  expect(await hasNoSideScroll(page)).toBe(true);
});

test("the link preview names the leader; the server's page has the people", async () => {
  const html = await (await fetch(`${APP_URL}/battle`)).text();
  expect(html).toContain(
    'property="og:title" content="Батл областей: лидирует Иссык-Кульская область"',
  );
  expect(html).toMatch(/property="og:image" content="[^"]*\/og\/battle-issyk_kul\.png"/);
  expect(html).toMatch(/3\s110 очков/);
  expect(html).not.toContain(nick("hidden"));
  const en = await (await fetch(`${APP_URL}/en/battle`)).text();
  expect(en).toContain('property="og:title" content="Battle of Regions: Issyk-Kul Region leads"');
  // Open to everyone: in the sitemap, in every language.
  const map = await (await fetch(`${APP_URL}/sitemap-pages.xml`)).text();
  expect(map).toMatch(/<loc>[^<]*\/battle<\/loc>/);
  expect(map).toMatch(/<loc>[^<]*\/ky\/battle<\/loc>/);
});

test("a traveller joins, changes the settings and shares", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await signIn(page, mail(JOINER.n));
  await open(page, "/battle");
  await page.getByTestId("battle-join").click();
  const dialog = page.getByTestId("battle-join-dialog");
  await expect(dialog.getByRole("heading", { name: "Выход на батл" })).toBeVisible();
  const submit = dialog.getByTestId("battle-join-submit");
  await expect(submit).toBeDisabled();
  // The region from the map: the list follows.
  await dialog.getByRole("button", { name: "Нарынская область" }).click();
  await expect(dialog.getByRole("radio", { name: "Нарынская область" })).toBeChecked();
  await dialog.getByTestId("battle-join-city").fill("Кочкор");
  // The rules: shown on tap, accepted with the box.
  await dialog.getByRole("button", { name: "правила" }).click();
  await expect(dialog).toContainText("Область можно сменить раз в сезон");
  await expect(submit).toBeDisabled();
  await dialog.getByTestId("battle-join-rules").click();
  await submit.click();
  await expect(page.getByText("Вы в батле за Нарынскую область!")).toBeVisible();
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId("battle-me-line")).toHaveText(
    "Нарынская область · я 2-й · 70 очков",
  );
  await expect(page.getByTestId("battle-me")).toContainText("Город: Кочкор");
  // Achievements of joining: «Выход на батл» and «Первопроходец».
  expect(
    sql(`select string_agg(code, ',' order by code) from public.xp_user_achievements
      where user_id = '${uid(mail(JOINER.n))}' and code in ('battle_join', 'pioneer')`),
  ).toBe("battle_join,pioneer");

  // Points after joining count for Naryn (the joining bonuses were the first 70).
  sql(`select public.xp_award('${uid(mail(JOINER.n))}', 120, 'review', 'bt-j-${STAMP}', 'review')`);
  await page.reload();
  await page.waitForLoadState("networkidle");
  await expect(page.getByTestId("battle-me-line")).toHaveText(
    "Нарынская область · я 2-й · 190 очков",
  );

  // The settings: hidden in the ranking.
  await page.getByTestId("battle-settings").click();
  await page.getByTestId("battle-show-in-ranking").click();
  await expect(page.getByText("Сохранено")).toBeVisible();
  await expect(page.getByTestId("battle-me")).toContainText("Вы скрыты в рейтинге");
  expect(
    sql(
      `select show_in_ranking from public.battle_participants where user_id = '${uid(mail(JOINER.n))}'`,
    ),
  ).toBe("f");
  // Change of region is offered once a season.
  await expect(page.getByTestId("battle-change-region")).toBeVisible();
  expect(await hasNoSideScroll(page)).toBe(true);

  // «Поделиться»: the window with the picture of my region.
  await page.getByTestId("battle-share").click();
  await expect(page.getByRole("heading", { name: "Поделиться батлом" })).toBeVisible();
  await expect(page.getByText("Я за Нарынскую область в Батле областей Tourricon")).toBeVisible();
  const picture = page.getByRole("img", { name: "Картинка для публикации" });
  await expect(picture).toBeVisible({ timeout: 15_000 });
  // Its QR is the invitation of the one who shares (docs/xp.md, «Приглашения»):
  // the same picture drawn with that link, byte for byte.
  const same = await picture.evaluate(
    async (img, o) => {
      const m = await import("/src/lib/xpImage.ts" as string);
      const bytes = async (b: Blob) => new Uint8Array(await b.arrayBuffer()).join();
      const shown = await bytes(await (await fetch((img as HTMLImageElement).src)).blob());
      const draw = async (inviteUrl: string) =>
        bytes(await m.drawBattleImage({ ...o, format: "story", inviteUrl }));
      const origin = window.location.origin;
      return {
        invitation: shown === (await draw(`${origin}/u/${o.nick}?ref=1`)),
        page: shown === (await draw("https://tourricon.com/battle")),
      };
    },
    {
      lang: "ru",
      regionCode: "naryn",
      regionName: "Нарынская область",
      place: 2,
      seasonName: "Зима 2027",
      nick: nick(JOINER.n),
    },
  );
  expect(same).toEqual({ invitation: true, page: false });
  await page.keyboard.press("Escape");

  // Leaving: out of the ranking, the experience stays.
  await page.getByTestId("battle-leave").click();
  await page.getByTestId("battle-leave-confirm").click();
  await expect(page.getByText("Вы покинули батл")).toBeVisible();
  await expect(page.getByTestId("battle-join")).toHaveText("Вернуться в батл");
});

test("1280: «Стань первым» opens joining for that region", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  // The achievements of joining were shown at an earlier visit (docs/xp.md).
  markXpSeen(mail(JOINER.n));
  await signIn(page, mail(JOINER.n));
  await open(page, "/battle");
  await page
    .getByTestId("battle-be-first")
    .getByRole("button", { name: "Стань первым за Таласскую область" })
    .click();
  const dialog = page.getByTestId("battle-join-dialog");
  await expect(dialog.getByRole("radio", { name: "Таласская область" })).toBeChecked();
  await page.keyboard.press("Escape");
  expect(await hasNoSideScroll(page)).toBe(true);
});

test("open in Russian only: search is told of no other language", async ({ page }) => {
  sql(`update public.site_flags set langs = array['ru'] where key = 'battle'`);
  try {
    await open(page, "/battle");
    const versions = page.locator("link[rel='alternate'][hreflang]");
    await expect(versions).toHaveCount(2);
    await expect(page.locator("meta[name='robots']")).not.toHaveAttribute("content", /noindex/);
    await open(page, "/en/battle");
    await expect(page.locator("meta[name='robots']")).toHaveAttribute("content", "noindex,follow");
    // To a part of the visitors: not for search at all.
    sql(`update public.site_flags set langs = null, audience = 'percent', percent = 50
      where key = 'battle'`);
    await open(page, "/battle");
    await expect(page.locator("meta[name='robots']")).toHaveAttribute("content", "noindex,follow");
    // A link to it still shows the season's leader in a chat.
    await expect(page.locator("meta[property='og:image']")).toHaveAttribute(
      "content",
      /\/og\/battle-[a-z_]+\.png$/,
    );
  } finally {
    setFlag("battle", "all");
  }
  await open(page, "/ky/battle");
  await expect(page.locator("link[rel='alternate'][hreflang]")).toHaveCount(4);
});

test("the flag off: no page", async ({ page }) => {
  setFlag("battle", "off");
  try {
    await open(page, "/battle");
    await expect(page.getByTestId("battle-page")).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1, name: "Батл областей" })).toHaveCount(0);
    const r = await rpcAs(mail("aidai"), "get_battle", {});
    expect(r.body).toEqual({ open: false });
    const map = await (await fetch(`${APP_URL}/sitemap-pages.xml`)).text();
    expect(map).not.toContain("/battle</loc>");
  } finally {
    setFlag("battle", "all");
  }
});

test("the admin: seasons, a new one, «Скачать» the results, a recount", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await signIn(page, ADMIN);
  await open(page, "/admin/xp/seasons");
  const list = page.getByTestId("admin-battle-seasons");
  await expect(list.getByRole("heading", { level: 1 })).toContainText("Сезоны батла");
  const past = list.locator('[data-season="Осень 2026"]');
  await expect(past).toContainText("Закрыт");
  await expect(past).toContainText("1. Нарынская область · 470");
  await expect(list.locator('[data-season="Зима 2027"]')).toContainText("Идёт");
  await expect(page.getByRole("link", { name: "Сезоны батла" })).toBeVisible();

  // «Скачать»: the picture of the results, 1080×1920 and 1200×630.
  for (const [format, w, h] of [
    ["story", 1080, 1920],
    ["og", 1200, 630],
  ] as const) {
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      past.getByTestId(`season-download-${format}`).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(
      new RegExp(`^tourricon-season-.*-${format}\\.png$`),
    );
    const size = await page.evaluate(
      async (url) => {
        const img = new Image();
        img.src = url;
        await img.decode();
        return [img.naturalWidth, img.naturalHeight];
      },
      `data:image/png;base64,${(await readAll(await download.createReadStream())).toString("base64")}`,
    );
    expect(size).toEqual([w, h]);
  }

  // A recount within 7 days.
  await past.getByTestId("season-recalc").click();
  await page.getByTestId("season-recalc-confirm").click();
  await expect(page.getByText("Итоги пересчитаны")).toBeVisible();
  expect(
    sql(`select count(*) from public.admin_audit_log where action = 'battle.season_recalc'`),
  ).not.toBe("0");

  // A new season right after the current one: «Весна 2027» by default.
  await page.getByTestId("season-new").click();
  const form = page.getByTestId("season-form");
  await expect(form.getByTestId("season-name-ru")).not.toHaveValue("");
  await form.getByTestId("season-name-ru").fill(`Весна ${STAMP}`);
  await form.getByTestId("season-save").click();
  await expect(page.getByText("Сезон сохранён")).toBeVisible();
  await expect(list.locator(`[data-season="Весна ${STAMP}"]`)).toContainText("Скоро");
});

// The home page calls «Выйди на батл заранее» between the seasons: the battle's
// page shows the last one then, and still takes, hides and lets go of people.
test("between the seasons: one joins ahead, hides and leaves; a past season does not call", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 780 });
  // The current season ends and is closed; the next one is a month away.
  sql(`update public.battle_seasons set ends_at = now() - interval '1 minute'
    where names ->> 'ru' = 'Зима 2027'`);
  sql(`select public.battle_close_seasons()`);
  markXpSeen(mail(JOINER.n));

  await open(page, "/");
  await expect(page.getByTestId("home-battle")).toContainText("Выйди на батл заранее");
  await open(page, "/battle");
  await expect(page.getByTestId("battle-season")).toContainText("Зима 2027");
  await expect(page.getByTestId("battle-hero-cta")).toHaveText("Войти и выйти на батл");
  await expect(page.getByTestId("battle-guest-cta")).toBeVisible();
  // Where «Как заработать очки» of the hero leads.
  await expect(page.locator("#battle-earn")).toBeVisible();

  await signIn(page, mail(JOINER.n));
  await open(page, "/battle");
  await expect(page.getByTestId("battle-hero-cta")).toHaveText("Вернуться в батл");
  await page.getByTestId("battle-join").click();
  const dialog = page.getByTestId("battle-join-dialog");
  await dialog.getByRole("button", { name: "Нарынская область" }).click();
  await dialog.getByTestId("battle-join-rules").click();
  await dialog.getByTestId("battle-join-submit").click();
  await expect(page.getByText("Вы в батле за Нарынскую область!")).toBeVisible();
  await page.getByTestId("battle-settings").click();
  await page.getByTestId("battle-show-in-ranking").click();
  await expect(page.getByTestId("battle-me")).toContainText("Вы скрыты в рейтинге");
  await page.getByTestId("battle-leave").click();
  await page.getByTestId("battle-leave-confirm").click();
  await expect(page.getByText("Вы покинули батл")).toBeVisible();
  await expect(page.getByTestId("battle-join")).toHaveText("Вернуться в батл");
  expect(await hasNoSideScroll(page)).toBe(true);

  // A season of the past, chosen by hand, is only looked at.
  await page.getByTestId("battle-season-picker").selectOption({ label: "Осень 2026" });
  await expect(page.getByTestId("battle-winner")).toContainText("Нарынская область");
  await expect(page.getByTestId("battle-me")).toHaveCount(0);
  await expect(page.getByTestId("battle-hero-actions")).toHaveCount(0);
  // Back to the last one: the call is there again.
  await page.getByTestId("battle-season-picker").selectOption({ label: "Зима 2027" });
  await expect(page.getByTestId("battle-join")).toBeVisible();
});

test("a traveller cannot open the seasons nor save one", async () => {
  const r = await rpcAs(mail("aidai"), "admin_battle_save_season", {
    p_id: null,
    p_names: { ru: "Чужой" },
    p_starts_at: new Date(Date.now() + 400 * 86_400_000).toISOString(),
    p_ends_at: new Date(Date.now() + 500 * 86_400_000).toISOString(),
  });
  expect(r.status).toBeGreaterThanOrEqual(400);
});

async function readAll(stream: NodeJS.ReadableStream): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const c of stream) chunks.push(Buffer.from(c as Buffer));
  return Buffer.concat(chunks);
}

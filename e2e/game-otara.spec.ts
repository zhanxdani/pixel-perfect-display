import { expect, test, type Page } from "@playwright/test";
import { setFlag, signIn, sql } from "./support/helpers";

// The second game, «Отара» (docs/game.md): /game/otara behind the same switch, a
// guest's day on the pasture, the points of a signed-in traveller in the account.

test.describe.configure({ mode: "default" });

const MEMBER = "nurbek@e2e.kg";
const member = `(select id from auth.users where email = '${MEMBER}')`;
const WAYS = ["ArrowUp", "ArrowRight", "ArrowDown", "ArrowLeft"];
const phase = (page: Page, name: string) =>
  expect(page.getByTestId("otara")).toHaveAttribute("data-phase", name, { timeout: 30_000 });

function reset() {
  setFlag("game", "off");
  setFlag("battle", "off");
  sql(`delete from public.game_runs;
    delete from public.xp_ledger where source = 'game';
    update public.xp_rules set amount = 500 where code = 'game_points_per_xp';
    update public.traveller_xp t set total = coalesce((select sum(l.amount) from public.xp_ledger l
      where l.user_id = t.user_id), 0) where t.user_id = ${member};`);
}

/**
 * The page's clock is ours: a day of two and a half minutes goes by at once.
 * Meanwhile nothing is drawn, or each of its thousands of pictures would be
 * painted by the processor.
 */
async function ownClock(page: Page) {
  await page.addInitScript(() => {
    const gl = WebGL2RenderingContext.prototype;
    for (const name of ["drawElements", "drawArrays", "drawElementsInstanced"] as const) {
      const draw = gl[name] as (...args: unknown[]) => void;
      (gl as unknown as Record<string, unknown>)[name] = function (...args: unknown[]) {
        if (!(window as unknown as { blind?: boolean }).blind) draw.apply(this, args);
      };
    }
  });
  await page.clock.install();
}
const pass = async (page: Page, ms: number) => {
  await page.evaluate(() => Object.assign(window, { blind: true }));
  await page.clock.runFor(ms);
  await page.evaluate(() => Object.assign(window, { blind: false }));
};
const points = async (page: Page) =>
  Number((await page.getByTestId("otara-score").innerText()).replace(/\D/g, ""));

/** Rides in wider and wider turns until some sheep have come. */
async function gather(page: Page) {
  for (let i = 0; i < 24 && (await points(page)) === 0; i++) {
    await page.keyboard.down(WAYS[i % 4]!);
    await pass(page, 700 * (1 + Math.floor(i / 2)));
    await page.keyboard.up(WAYS[i % 4]!);
  }
  expect(await points(page)).toBeGreaterThan(0);
}
/** Lets the day go by until the sun sets or the sheep are led away. */
async function toTheEnd(page: Page) {
  const state = () => page.getByTestId("otara").getAttribute("data-phase");
  for (let i = 0; i < 20 && (await state()) === "running"; i++) await pass(page, 10_000);
  await phase(page, "over");
  return Number((await page.getByTestId("otara-total").innerText()).replace(/\D/g, ""));
}
/** The database counts real seconds: the day began long ago for it. */
const longAgo = () =>
  sql(`update public.game_runs set started_at = now() - interval '5 minutes'
    where finished_at is null`);

test.describe("The flock", () => {
  test.setTimeout(150_000);
  test.use({ viewport: { width: 400, height: 560 } });
  test.beforeAll(reset);
  test.afterAll(reset);

  // A failed test begins the file's setup again: each opens the game itself.
  const open = () => setFlag("game", "all");

  test("the switch is off: no page", async ({ page }) => {
    await page.goto("/game/otara");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Кажется, этот маршрут ещё не проложен",
    );
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  });

  test("a guest comes from the other game and plays a day; the record stays in this browser", async ({
    page,
  }) => {
    open();
    await ownClock(page);
    await page.goto("/game");
    await page.getByRole("link", { name: "Отара" }).click();
    await phase(page, "ready");
    await expect(page).toHaveURL(/\/game\/otara$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Отара");
    await expect(page.locator("header, footer")).toHaveCount(0);

    await page.getByRole("button", { name: "На джайлоо" }).click();
    await phase(page, "running");
    await expect(page.getByTestId("otara-sheep")).toHaveText("5");
    await gather(page);

    // «Чү!» waits for its next time; the pause stops the sun and the sheep.
    await page.keyboard.press("Space");
    await pass(page, 200);
    const wait = () =>
      page
        .getByRole("button", { name: /Чү!/ })
        .evaluate((el) => Number(el.style.getPropertyValue("--wait")));
    expect(await wait()).toBeGreaterThan(0.5);
    await page.keyboard.press("p");
    await phase(page, "paused");
    const stopped = await page.getByTestId("otara-score").innerText();
    await pass(page, 3000);
    expect(await page.getByTestId("otara-score").innerText()).toBe(stopped);
    await page.getByRole("button", { name: "Продолжить" }).click();
    await pass(page, 2500);

    const total = await toTheEnd(page);
    expect(total).toBeGreaterThan(0);
    await expect(page.getByTestId("game-account").getByRole("link")).toHaveAttribute(
      "href",
      /\/login\?redirect=%2Fgame%2Fotara/,
    );
    expect(sql("select count(*) from public.game_runs")).toBe("0");

    await page.reload();
    await phase(page, "ready");
    await expect(page.getByTestId("otara-start")).toContainText(
      `Рекорд ${total.toLocaleString("ru-RU")}`,
    );
    // The records of the two games are apart.
    await page.getByRole("link", { name: "Галоп по джайлоо" }).click();
    await expect(page.getByTestId("game")).toHaveAttribute("data-phase", "ready", {
      timeout: 30_000,
    });
    await expect(page.getByTestId("game-start")).not.toContainText("Рекорд");
  });

  test("the end is told on the pasture first; «Чү!» pressed meanwhile does not begin a new day", async ({
    page,
  }) => {
    open();
    await ownClock(page);
    await page.goto("/game/otara");
    await phase(page, "ready");
    await page.getByRole("button", { name: "На джайлоо" }).click();
    await phase(page, "running");
    // The shepherd stands still: a neighbour leads the sheep away, or the sun sets.
    const end = page.locator(".otara-tells").getByText(/Овцы ушли к соседу|Солнце село/);
    const result = page.getByTestId("otara-result");
    for (let i = 0; i < 380 && !(await end.count()) && !(await result.count()); i++)
      await pass(page, 400);
    await expect(end).toBeVisible();
    await expect(result).toHaveCount(0);
    await page.keyboard.press("Space");
    await pass(page, 1500);
    await phase(page, "over");
    await expect(result).toBeVisible();
  });

  test("an arrow let go on the pause does not lead the shepherd after it", async ({ page }) => {
    open();
    await ownClock(page);
    await page.goto("/game/otara");
    await phase(page, "ready");
    // Where the shepherd is, is known only to the rules of the game.
    await page.evaluate(async () => {
      const rules = await import("/src/components/game/otara/rules.ts" as string);
      const { step } = rules.Otara.prototype;
      rules.Otara.prototype.step = function (dt: number) {
        Object.assign(window, { shepherd: this.me });
        step.call(this, dt);
      };
    });
    const x = () =>
      page.evaluate(() => (window as unknown as { shepherd: { x: number } }).shepherd.x);
    await page.getByRole("button", { name: "На джайлоо" }).click();
    await phase(page, "running");
    await pass(page, 300);
    const start = await x();
    await page.keyboard.down("ArrowRight");
    await pass(page, 600);
    expect(await x()).toBeGreaterThan(start + 2);
    await page.keyboard.press("p");
    await phase(page, "paused");
    await page.keyboard.up("ArrowRight");
    await page.getByRole("button", { name: "Продолжить" }).click();
    // «3, 2, 1», and the horse comes to a stand.
    await pass(page, 3500);
    const stood = await x();
    await pass(page, 1500);
    expect(Math.abs((await x()) - stood)).toBeLessThan(0.5);
  });

  test("English and Kyrgyz; search may show it once it is open to everyone", async ({ page }) => {
    open();
    await page.goto("/en/game/otara");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Otara");
    // The other game in the same language.
    await expect(page.getByRole("link", { name: "Jailoo Gallop" })).toHaveAttribute(
      "href",
      "/en/game",
    );
    await page.goto("/ky/game/otara");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Короо кой");
    await expect(page.locator('meta[name="robots"][content*="noindex"]')).toHaveCount(0);
  });

  test("the points of a day go to the account; a day left from the pause counts too", async ({
    page,
  }) => {
    open();
    setFlag("battle", "all");
    sql(`update public.xp_rules set amount = 1 where code = 'game_points_per_xp'`);
    await signIn(page, MEMBER);
    await ownClock(page);
    await page.goto("/game/otara");
    await phase(page, "ready");
    await page.getByRole("button", { name: "На джайлоо" }).click();
    await phase(page, "running");
    await expect.poll(() => sql("select count(*) from public.game_runs")).toBe("1");
    longAgo();
    await gather(page);
    const total = await toTheEnd(page);
    const given = Math.min(10, total);
    const account = page.getByTestId("game-account");
    await expect(account).toContainText(`+${given} XP в аккаунт`);
    expect(
      sql(`select points || ' ' || xp || ' ' || (sheep >= 5) || ' ' || (place between 1 and 8)
        from public.game_runs where user_id = ${member} and game = 'otara'`),
    ).toBe(`${total} ${given} true true`);

    await page.getByRole("button", { name: "Ещё раз" }).click();
    await phase(page, "running");
    await expect
      .poll(() => sql("select count(*) from public.game_runs where finished_at is null"))
      .toBe("1");
    longAgo();
    await gather(page);
    await page.keyboard.press("p");
    await phase(page, "paused");
    await page.getByRole("link", { name: "Выйти" }).click();
    await expect
      .poll(() => sql("select count(*) from public.game_runs where points > 0"))
      .toBe("2");

    // «Опыт и награды» leads to both games.
    await page.goto("/account/xp");
    await expect(page.getByTestId("xp-game").getByRole("link")).toHaveText([
      "Галоп по джайлоо",
      "Отара",
    ]);
  });
});

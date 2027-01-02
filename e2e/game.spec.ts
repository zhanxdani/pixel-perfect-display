import { expect, test, type Page } from "@playwright/test";
import { rpcAs, setFlag, signIn, sql } from "./support/helpers";

// «Галоп по джайлоо» (docs/game.md): /game behind its switch, a run by a guest,
// the points of a signed-in traveller in the account (experience up to the day's
// limit), a result that did not get through and was sent again.

test.describe.configure({ mode: "default" });

const MEMBER = "nurbek@e2e.kg";
const member = `(select id from auth.users where email = '${MEMBER}')`;
const phase = (page: Page, name: string, timeout = 30_000) =>
  expect(page.getByTestId("game")).toHaveAttribute("data-phase", name, { timeout });
const experience = () =>
  Number(
    sql(
      `select coalesce(sum(amount), 0) from public.xp_ledger where source = 'game' and user_id = ${member}`,
    ),
  );

function reset() {
  setFlag("game", "off");
  setFlag("battle", "off");
  sql(`delete from public.game_runs;
    delete from public.xp_ledger where source = 'game';
    update public.xp_rules set amount = 500 where code = 'game_points_per_xp';
    update public.traveller_xp t set total = coalesce((select sum(l.amount) from public.xp_ledger l
      where l.user_id = t.user_id), 0) where t.user_id = ${member};`);
}

/** Counts what WebGL draws: the scene is alive as long as the number grows. */
const countDraws = (page: Page) =>
  page.addInitScript(() => {
    const draw = WebGL2RenderingContext.prototype.drawElements;
    Object.assign(window, { draws: 0 });
    WebGL2RenderingContext.prototype.drawElements = function (...args) {
      (window as unknown as { draws: number }).draws++;
      return draw.apply(this, args);
    };
  });
const draws = (page: Page) => page.evaluate(() => (window as unknown as { draws: number }).draws);

/** Starts the run and lets the horse go straight on until it meets the first obstacle. */
async function ride(page: Page, button = "Скакать") {
  await page.getByRole("button", { name: button }).click();
  await phase(page, "running");
  await phase(page, "over", 90_000);
  return Number((await page.getByTestId("game-total").innerText()).replace(/\D/g, ""));
}

test.describe("The game", () => {
  test.setTimeout(150_000);
  // A small screen: without a graphics card every pixel of the scene is drawn by the processor.
  test.use({ viewport: { width: 400, height: 400 } });
  test.beforeAll(reset);
  test.afterAll(reset);

  test("the switch is off: no page and no ways to it", async ({ page }) => {
    await page.goto("/game");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Кажется, этот маршрут ещё не проложен",
    );
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    await page.goto("/about");
    await expect(page.locator('footer a[href="/game"]')).toHaveCount(0);
  });

  test("a guest plays, pauses, keeps the record in this browser and is offered to sign in", async ({
    page,
  }) => {
    setFlag("game", "all");
    await page.goto("/about");
    await page.locator('footer a[href="/game"]').click();
    await phase(page, "ready");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Галоп по джайлоо");
    // The whole screen is the game's: no header, no footer, no helper over it.
    await expect(page.locator("header, footer")).toHaveCount(0);

    await page.getByRole("button", { name: "Скакать" }).click();
    await phase(page, "running");
    await page.keyboard.press("p");
    await phase(page, "paused");
    const stopped = await page.getByTestId("game-score").innerText();
    await page.waitForTimeout(600);
    expect(await page.getByTestId("game-score").innerText()).toBe(stopped);
    await page.getByRole("button", { name: "Продолжить" }).click();
    await phase(page, "over", 90_000);

    const points = Number((await page.getByTestId("game-total").innerText()).replace(/\D/g, ""));
    expect(points).toBeGreaterThan(0);
    await expect(page.getByTestId("game-account").getByRole("link")).toHaveAttribute(
      "href",
      /\/login\?redirect=%2Fgame/,
    );
    expect(sql("select count(*) from public.game_runs")).toBe("0");

    await page.reload();
    await phase(page, "ready");
    await expect(page.getByTestId("game-start")).toContainText(
      `Рекорд ${points.toLocaleString("ru-RU")}`,
    );
    await page.getByRole("link", { name: "Выйти" }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator("footer")).toBeVisible();
  });

  test("English and Kyrgyz; search may show it once it is open to everyone", async ({ page }) => {
    await page.goto("/en/game");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Jailoo Gallop");
    await page.goto("/ky/game");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Жайлоодогу чабыш");
    await expect(page.locator('meta[name="robots"][content*="noindex"]')).toHaveCount(0);
  });

  test("the points of a run go to the account as experience, up to the day's limit", async ({
    page,
  }) => {
    setFlag("battle", "all");
    // A short run is enough: a point of experience for each ten points of the game.
    sql(`update public.xp_rules set amount = 10 where code = 'game_points_per_xp'`);
    await signIn(page, MEMBER);
    await page.goto("/game");
    await phase(page, "ready");
    const first = await ride(page);
    const given = Math.min(10, Math.floor(first / 10));
    const account = page.getByTestId("game-account");
    await expect(account).toContainText(`+${given} XP в аккаунт`);
    await expect(account).toContainText(`${given} из 10 XP`);
    expect(experience()).toBe(given);

    sql(`update public.xp_rules set amount = 1 where code = 'game_points_per_xp'`);
    await ride(page, "Ещё раз");
    await expect(account).toContainText("На сегодня опыт за игру собран");
    expect(experience()).toBe(10);
    const row = sql(
      `select count(*) || ' ' || bool_and(points > 0 and finished_at is not null)
       from public.game_runs where user_id = ${member}`,
    );
    expect(row).toBe("2 true");

    // «Опыт и награды» tells about the game and leads to it.
    await page.goto("/account/xp");
    await expect(page.getByTestId("xp-game")).toContainText("до 10 XP в день");
    await page.getByTestId("xp-game").getByRole("link", { name: "Галоп по джайлоо" }).click();
    await phase(page, "ready");
  });

  test("a result that did not get through is sent again and counted once", async ({ page }) => {
    sql(`delete from public.game_runs; delete from public.xp_ledger where source = 'game'`);
    await signIn(page, MEMBER);
    await page.goto("/game");
    await phase(page, "ready");
    let asked = 0;
    await page.route(/\/rpc\/game_finish/, (route) =>
      ++asked === 1 ? route.abort("connectionfailed") : route.continue(),
    );
    await ride(page);
    const account = page.getByTestId("game-account");
    await expect(account).toContainText("Очки не дошли до аккаунта");
    await account.getByRole("button", { name: "Отправить ещё раз" }).click();
    await expect(account).toContainText("+10 XP в аккаунт");
    expect(asked).toBe(2);
    expect(experience()).toBe(10);
  });

  test("while experience is hidden, the page says the points are written down, not XP", async ({
    page,
  }) => {
    setFlag("battle", "off");
    await signIn(page, MEMBER);
    await page.goto("/game");
    await phase(page, "ready");
    await ride(page);
    const account = page.getByTestId("game-account");
    await expect(account).toContainText("Очки записаны в аккаунт");
    await expect(account).not.toContainText("XP");
  });

  test("a start that came late, a restart and a way out from the pause: no points are lost", async ({
    page,
  }) => {
    sql(`delete from public.game_runs; delete from public.xp_ledger where source = 'game'`);
    setFlag("game", "all");
    setFlag("battle", "all");
    await signIn(page, MEMBER);
    await page.goto("/game");
    await phase(page, "ready");
    let asked = 0;
    await page.route(/\/rpc\/game_start/, (route) =>
      ++asked <= 2 ? route.abort("connectionfailed") : route.continue(),
    );
    const counted = () =>
      sql(`select count(*) from public.game_runs where user_id = ${member} and points > 0`);
    await page.getByRole("button", { name: "Скакать" }).click();
    await expect(page.getByTestId("game-score")).toHaveText(/[1-9]/);
    await page.keyboard.press("p");
    await phase(page, "paused");
    await expect.poll(() => asked, { timeout: 15_000 }).toBe(3);
    await page.getByRole("button", { name: "Ещё раз" }).click();
    await expect.poll(counted).toBe("1");

    await expect(page.getByTestId("game-score")).toHaveText(/[1-9]/);
    await page.keyboard.press("p");
    await phase(page, "paused");
    await page.getByRole("link", { name: "Выйти" }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect.poll(counted).toBe("2");
  });

  test("the scene stops with the page, even if it was left while the models came", async ({
    page,
  }) => {
    setFlag("game", "all");
    await countDraws(page);
    let give = () => {};
    const asked = new Promise<void>((go) => {
      void page.route(/jailoo[^?]*\.glb$/, async (route) => {
        go();
        await new Promise<void>((later) => (give = later));
        await route.continue();
      });
    });
    await page.goto("/about");
    await page.locator('footer a[href="/game"]').click();
    await asked;
    await page.getByRole("link", { name: "Выйти" }).click();
    await expect(page.locator("footer")).toBeVisible();
    const came = page.waitForResponse(/jailoo[^?]*\.glb$/);
    give();
    await (await came).finished();
    await page.waitForTimeout(1500);
    expect(await draws(page)).toBe(0);
  });

  test("the pause: another window during «3, 2, 1», a turned phone, lost graphics", async ({
    page,
  }) => {
    setFlag("game", "all");
    await countDraws(page);
    // A browser that gives no storage to the sound's choice still plays.
    await page.addInitScript(() => {
      const get = Storage.prototype.getItem;
      Storage.prototype.getItem = function (key: string) {
        if (key === "tourricon:game-sound") throw new DOMException("no", "SecurityError");
        return get.call(this, key);
      };
    });
    await page.goto("/game");
    await phase(page, "ready");
    await page.getByRole("button", { name: "Скакать" }).click();
    await phase(page, "running");
    await page.keyboard.press("p");
    await phase(page, "paused");

    await page.getByRole("button", { name: "Продолжить" }).click();
    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    await phase(page, "paused");
    await page.waitForTimeout(2200);
    await phase(page, "paused");

    const before = await draws(page);
    await page.setViewportSize({ width: 420, height: 380 });
    await expect.poll(() => draws(page)).toBeGreaterThan(before);

    await page.getByRole("button", { name: "Продолжить" }).click();
    await expect(page.locator(".game-count")).toHaveCount(0);
    await phase(page, "running");
    await page.evaluate(() => {
      const gl = document.querySelector("canvas")!.getContext("webgl2")!;
      gl.getExtension("WEBGL_lose_context")!.loseContext();
    });
    await phase(page, "paused");
  });

  test("made-up points are refused", async () => {
    const run = (await rpcAs(MEMBER, "game_start", { p_game: "jailoo" })).body as string;
    const res = await rpcAs(MEMBER, "game_finish", {
      p_run: run,
      p_metres: 90_000,
      p_coins: 0,
      p_points: 90_000,
      p_seconds: 3600,
    });
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain("game_score_invalid");
  });
});

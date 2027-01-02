import { expect, test, type Page } from "@playwright/test";
import { rpcAs, setFlag, signIn, sql } from "./support/helpers";

// «Галоп по джайлоо» (docs/game.md): /game behind its switch, a run by a guest,
// the points of a signed-in traveller in the account (experience up to the day's
// limit), a result that did not get through and was sent again.

test.describe.configure({ mode: "serial" });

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
    await page.getByTestId("xp-game").getByRole("link").click();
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

import { expect, test, type Page } from "@playwright/test";
import {
  ACHIEVEMENT_RARITIES,
  DEFAULT_LEAGUES as L,
  LEAGUE_CODES,
  leagueAtLeast,
  leagueColorVar,
  leagueFor,
  leagueProgress,
} from "../src/lib/leagues";
import { open } from "./support/helpers";

// Leagues and achievement badges (docs/xp-components.md, task 4 of the XP plan):
// the league maths of src/lib/leagues.ts, then the components on the dev-only
// showcase /dev/xp — badge text contrast of every league in the light and the
// dark theme (WCAG AA, computed from the styles), the frame's ring and the
// rarity colors visible on the page (≥ 3:1), a mark of its own per league, the
// avatar frame that does not change the avatar's size, «Опытный турист» from
// Gold, a locked achievement as a silhouette with its condition in title, 24
// icons, the generic medal and the progress line. In webkit-specs.txt:
// the badges and frames are seen on iPhones and inside Telegram.

test.describe("leagues", () => {
  test("leagueFor picks the league by its threshold", () => {
    expect(leagueFor(0, L).code).toBe("bronze");
    expect(leagueFor(299, L).code).toBe("bronze");
    expect(leagueFor(300, L).code).toBe("silver");
    expect(leagueFor(999, L).code).toBe("silver");
    expect(leagueFor(1000, L).code).toBe("gold");
    expect(leagueFor(2500, L).code).toBe("platinum");
    expect(leagueFor(5000, L).code).toBe("diamond");
    expect(leagueFor(9999, L).code).toBe("diamond");
    expect(leagueFor(10000, L).code).toBe("legend");
    expect(leagueFor(1_000_000, L).code).toBe("legend");
    // Never below the first league; the list's order does not matter.
    expect(leagueFor(-5, L).code).toBe("bronze");
    expect(leagueFor(Number.NaN, L).code).toBe("bronze");
    expect(leagueFor(300, [...L].reverse()).code).toBe("silver");
    // Thresholds the admin changed.
    const custom = L.map((l) => (l.code === "silver" ? { ...l, threshold: 500 } : l));
    expect(leagueFor(300, custom).code).toBe("bronze");
    expect(leagueFor(500, custom).code).toBe("silver");
    // The catalog still loading (an empty list): spec 6's leagues, not a crash.
    expect(leagueFor(1420, []).code).toBe("gold");
    expect(leagueProgress(1420, []).toNext).toBe(1080);
  });

  test("leagueAtLeast: «от Золота», «Опытный турист»", () => {
    expect(leagueAtLeast("gold", "gold", L)).toBe(true);
    expect(leagueAtLeast("legend", "gold", L)).toBe(true);
    expect(leagueAtLeast("silver", "gold", L)).toBe(false);
    expect(leagueAtLeast("bronze", "bronze", L)).toBe(true);
  });

  test("leagueProgress: next league, XP to it, ratio", () => {
    const p = leagueProgress(1420, L);
    expect(p.current.code).toBe("gold");
    expect(p.next?.code).toBe("platinum");
    expect(p.toNext).toBe(1080);
    expect(p.ratio).toBeCloseTo(420 / 1500, 5);

    const start = leagueProgress(0, L);
    expect(start.current.code).toBe("bronze");
    expect(start.next?.code).toBe("silver");
    expect(start.toNext).toBe(300);
    expect(start.ratio).toBe(0);

    expect(leagueProgress(299, L).toNext).toBe(1);
    expect(leagueProgress(300, L).current.code).toBe("silver");
    expect(leagueProgress(300, L).ratio).toBe(0);

    for (const total of [10000, 12000]) {
      const top = leagueProgress(total, L);
      expect(top.current.code).toBe("legend");
      expect(top.next).toBeNull();
      expect(top.toNext).toBe(0);
      expect(top.ratio).toBe(1);
    }
  });

  test("leagueColorVar names the token", () => {
    expect(LEAGUE_CODES).toEqual(["bronze", "silver", "gold", "platinum", "diamond", "legend"]);
    expect(L.map((l) => [l.code, l.threshold])).toEqual([
      ["bronze", 0],
      ["silver", 300],
      ["gold", 1000],
      ["platinum", 2500],
      ["diamond", 5000],
      ["legend", 10000],
    ]);
    for (const code of LEAGUE_CODES) expect(leagueColorVar(code)).toBe(`var(--league-${code})`);
  });
});

/** A CSS color as the browser paints it: [r, g, b, alpha] in 0…255 (any syntax, oklch included). */
async function rgbaOf(page: Page, colors: string[]): Promise<number[][]> {
  return page.evaluate((list) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    return list.map((c) => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = "#000";
      ctx.fillStyle = c;
      ctx.fillRect(0, 0, 1, 1);
      return Array.from(ctx.getImageData(0, 0, 1, 1).data);
    });
  }, colors);
}

const luminance = ([r, g, b]: number[]) => {
  const lin = (v: number) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r!) + 0.7152 * lin(g!) + 0.0722 * lin(b!);
};
const contrast = (a: number[], b: number[]) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};

/** The background of a theme sample: the page the badges and rings stand on. */
const surfaceOf = (page: Page, theme: string) =>
  page
    .locator(`[data-theme-sample="${theme}"]`)
    .evaluate((el) => getComputedStyle(el).backgroundColor);

/** A token's value as the theme sample has it. */
const tokenIn = (page: Page, theme: string, name: string) =>
  page
    .locator(`[data-theme-sample="${theme}"]`)
    .evaluate((el, n) => getComputedStyle(el).getPropertyValue(n).trim(), name);

test.describe("XP components on the showcase", () => {
  test.beforeEach(async ({ page }) => {
    await open(page, "/dev/xp");
    await expect(page.getByTestId("xp-showcase")).toBeVisible();
  });

  test("badge text of every league is AA (≥ 4.5:1) in both themes", async ({ page }) => {
    for (const theme of ["light", "dark"] as const) {
      const section = page.locator(`[data-theme-sample="${theme}"]`);
      // Every badge of the league: md and sm with the name, and the mark alone.
      const all = section.locator("[data-league-badge]");
      await expect(all).toHaveCount(LEAGUE_CODES.length * 3);
      for (const badge of await all.all()) {
        const code = await badge.getAttribute("data-league-badge");
        await expect(badge).toBeVisible();
        const s = await badge.evaluate((el) => {
          const cs = getComputedStyle(el);
          const root = getComputedStyle(el.parentElement!);
          const code = el.getAttribute("data-league-badge");
          return {
            bg: cs.backgroundColor,
            fg: cs.color,
            token: root.getPropertyValue(`--league-${code}`).trim(),
            fgToken: root.getPropertyValue(`--league-${code}-fg`).trim(),
            text: (el.textContent ?? "") + (el.getAttribute("aria-label") ?? ""),
          };
        });
        expect(s.token, `--league-${code} in ${theme}`).not.toBe("");
        expect(s.fgToken, `--league-${code}-fg in ${theme}`).not.toBe("");
        const [bg, fg, token, fgToken] = await rgbaOf(page, [s.bg, s.fg, s.token, s.fgToken]);
        // The badge is painted with the league's tokens, on a solid background.
        expect(bg, `${code} ${theme} background`).toEqual(token);
        expect(fg, `${code} ${theme} text`).toEqual(fgToken);
        expect(bg![3]).toBe(255);
        const ratio = contrast(bg!, fg!);
        expect(ratio, `${code} in ${theme}: ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
        expect(s.text.trim()).not.toBe("");
      }
    }
    // The dark theme has its own values, not the light ones.
    const values = await page.evaluate((codes) => {
      const light = getComputedStyle(document.querySelector('[data-theme-sample="light"]')!);
      const dark = getComputedStyle(document.querySelector('[data-theme-sample="dark"]')!);
      return codes.map((c) => [
        light.getPropertyValue(`--league-${c}`).trim(),
        dark.getPropertyValue(`--league-${c}`).trim(),
      ]);
    }, LEAGUE_CODES);
    for (const [light, dark] of values) expect(dark).not.toBe(light);

    // Each league has a mark of its own: the leagues differ without color or name.
    const marks = await page
      .locator('[data-theme-sample="light"] [data-league-badge][role="img"] path')
      .evaluateAll((els) => els.map((el) => el.getAttribute("d")));
    expect(new Set(marks).size).toBe(LEAGUE_CODES.length);
    await expect(
      page.locator('[data-theme-sample="light"] [data-league-badge="silver"][role="img"]'),
    ).toHaveAccessibleName("Лига «Серебро»");
  });

  test("ring, progress and rarity are visible on the page (≥ 3:1) in both themes", async ({
    page,
  }) => {
    for (const theme of ["light", "dark"] as const) {
      const [surface] = await rgbaOf(page, [await surfaceOf(page, theme)]);
      for (const code of LEAGUE_CODES) {
        const ring = page.locator(
          `[data-theme-sample="${theme}"] [data-testid="frames"] [data-league-frame="${code}"] [data-league-ring]`,
        );
        const s = await ring.evaluate((el) => {
          const cs = getComputedStyle(el);
          return {
            width: parseFloat(cs.borderTopWidth),
            border: cs.borderTopColor,
            shadow: cs.boxShadow,
            display: cs.display,
            visibility: cs.visibility,
          };
        });
        expect(s.width, `${code} ring width`).toBeGreaterThanOrEqual(2);
        expect(s.display).not.toBe("none");
        expect(s.visibility).toBe("visible");
        expect(s.shadow, `${code} ring edge`).not.toBe("none");
        const edgeToken = await tokenIn(page, theme, `--league-${code}-edge`);
        expect(edgeToken, `--league-${code}-edge in ${theme}`).not.toBe("");
        const [band, edge] = await rgbaOf(page, [s.border, edgeToken]);
        // The ring stands out from the page by its band or by its edge.
        const seen = Math.max(contrast(band!, surface!), contrast(edge!, surface!));
        expect(seen, `${code} ring in ${theme}: ${seen.toFixed(2)}:1`).toBeGreaterThanOrEqual(3);
        // The ring sticks out of the frame's box all round.
        const frameBox = await page
          .locator(
            `[data-theme-sample="${theme}"] [data-testid="frames"] [data-league-frame="${code}"]`,
          )
          .boundingBox();
        const ringBox = await ring.boundingBox();
        expect(ringBox!.width).toBeGreaterThan(frameBox!.width + 4);
        expect(ringBox!.x).toBeLessThan(frameBox!.x - 2);
      }

      // The progress line's label reads on the page (its opacity counted in).
      const label = await page
        .locator(`[data-theme-sample="${theme}"] [data-testid="progress-sample"] p`)
        .evaluate((el) => {
          const cs = getComputedStyle(el);
          return { color: cs.color, opacity: Number(cs.opacity) };
        });
      const [fg] = await rgbaOf(page, [label.color]);
      const shown = fg!.map((v, i) =>
        i < 3 ? v * label.opacity + surface![i]! * (1 - label.opacity) : 255,
      );
      expect(contrast(shown, surface!), `progress label in ${theme}`).toBeGreaterThanOrEqual(4.5);
      await expect(
        page.locator(`[data-theme-sample="${theme}"] [data-testid="progress-sample"]`),
      ).toContainText(/до Платины\s1\s080 XP/);

      // Rarity colors: the achievement icon stands out from the page.
      for (const rarity of ACHIEVEMENT_RARITIES) {
        const icon = await page
          .locator(`[data-theme-sample="${theme}"] [data-rarity="${rarity}"] svg`)
          .evaluate((el) => getComputedStyle(el).color);
        const [c] = await rgbaOf(page, [icon]);
        const ratio = contrast(c!, surface!);
        expect(ratio, `${rarity} in ${theme}: ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(3);
      }
    }
  });

  test("«Опытный турист» from Gold up", async ({ page }) => {
    const marks = page.locator('[data-theme-sample="light"] [data-experienced]');
    await expect(marks).toHaveCount(4);
    await expect(marks.first()).toHaveText("Опытный турист");
  });

  test("the league frame does not change the avatar's size", async ({ page }) => {
    const plain = await page.getByTestId("avatar-plain").boundingBox();
    expect(plain).not.toBeNull();
    for (const theme of ["light", "dark"] as const) {
      for (const code of LEAGUE_CODES) {
        const frame = page.locator(
          `[data-theme-sample="${theme}"] [data-testid="frames"] [data-league-frame="${code}"]`,
        );
        const avatar = frame.getByTestId("avatar-framed");
        const a = await avatar.boundingBox();
        const f = await frame.boundingBox();
        expect(a, `${code} avatar`).not.toBeNull();
        expect(a!.width).toBeCloseTo(plain!.width, 1);
        expect(a!.height).toBeCloseTo(plain!.height, 1);
        // The frame takes no room of its own: its box is the avatar's box.
        expect(f!.width).toBeCloseTo(plain!.width, 1);
        expect(f!.height).toBeCloseTo(plain!.height, 1);
        // The ring is drawn in the league's color.
        const ring = await frame
          .locator("[data-league-ring]")
          .evaluate((el) => getComputedStyle(el).borderTopColor);
        const token = await frame.evaluate(
          (el, c) => getComputedStyle(el).getPropertyValue(`--league-${c}`).trim(),
          code,
        );
        const [border, color] = await rgbaOf(page, [ring, token]);
        expect(border, `${code} ring`).toEqual(color);
      }
    }
    // The league is said in text, for screen readers and touch screens without a tooltip.
    await expect(
      page.locator(
        '[data-theme-sample="light"] [data-testid="frames"] [data-league-frame="gold"] .sr-only',
      ),
    ).toHaveText("Лига «Золото»");
    // A bigger avatar takes the frame's size: 64 px in a 40 px frame is 40 px.
    for (const avatar of await page
      .locator('[data-theme-sample="light"] [data-testid="frames-small"]')
      .getByTestId("avatar-small")
      .all()) {
      const box = await avatar.boundingBox();
      expect(box!.width).toBeCloseTo(40, 1);
      expect(box!.height).toBeCloseTo(40, 1);
    }
  });

  test("24 achievement icons; a locked one is a silhouette with its condition", async ({
    page,
  }) => {
    const grid = page.getByTestId("achievements");
    const badges = grid.locator("[data-achievement]");
    await expect(badges).toHaveCount(24);
    const shapes = await badges.evaluateAll((els) =>
      els.map((el) => {
        const svg = el.querySelector("svg")!;
        const box = svg.getBoundingClientRect();
        return {
          code: el.getAttribute("data-achievement"),
          drawn: svg.querySelectorAll("path, circle, rect, line, polyline, ellipse").length,
          w: box.width,
          markup: svg.innerHTML,
        };
      }),
    );
    for (const s of shapes) {
      expect(s.drawn, `${s.code} draws something`).toBeGreaterThan(0);
      expect(s.w, `${s.code} has a size`).toBeGreaterThan(0);
    }
    expect(new Set(shapes.map((s) => s.markup)).size, "24 different icons").toBe(24);

    const locked = page.getByTestId("achievement-locked").locator("[data-achievement]");
    await expect(locked).toHaveAttribute("data-locked", "true");
    await expect(locked).toHaveAttribute("title", "одобренная заявка на пик Ленина (7134)");
    await expect(locked).toHaveAccessibleName(
      "Не получено — Пик Ленина: одобренная заявка на пик Ленина (7134)",
    );
    const open_ = page.getByTestId("achievement-unlocked").locator("[data-achievement]");
    await expect(open_).not.toHaveAttribute("data-locked", "true");
    // The silhouette: the icon in the muted color, not the rarity's.
    const [lockedColor, openColor, muted] = await page.evaluate(() => {
      const icon = (id: string) =>
        getComputedStyle(document.querySelector(`[data-testid="${id}"] [data-achievement] svg`)!)
          .color;
      return [
        icon("achievement-locked"),
        icon("achievement-unlocked"),
        getComputedStyle(document.documentElement).getPropertyValue("--muted-foreground").trim(),
      ];
    });
    const [l, o, m] = await rgbaOf(page, [lockedColor!, openColor!, muted!]);
    expect(l).toEqual(m);
    expect(o).not.toEqual(m);

    // A code without an icon of its own gets the generic medal, not one of the 24.
    const medal = await page
      .getByTestId("achievement-unknown")
      .locator("svg")
      .first()
      .evaluate((el) => el.innerHTML);
    expect(medal).toContain("circle");
    expect(shapes.map((s) => s.markup)).not.toContain(medal);
  });

  test("progress to the next league", async ({ page }) => {
    const mid = page.getByTestId("progress-1420");
    await expect(mid).toContainText(/до Платины\s1\s080 XP/);
    const bar = mid.getByRole("progressbar");
    await expect(bar).toHaveAttribute("aria-valuenow", "28");
    const start = page.getByTestId("progress-0");
    await expect(start).toContainText(/до Серебра\s300 XP/);
    await expect(start.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "0");
    const almost = page.getByTestId("progress-4999");
    await expect(almost).toContainText(/до Алмаза\s1 XP/);
    // Full only in the last league.
    await expect(almost.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "99");
    const top = page.getByTestId("progress-12000");
    await expect(top.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "100");
    await expect(top).toContainText("Высшая лига");
  });
});

import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  BATTLE_CITY_CODES,
  BATTLE_MAP,
  BATTLE_REGION_NAMES,
  type BattleRegionCode,
} from "../src/lib/battleMap";
import { open } from "./support/helpers";

// The map of «Батл областей» (docs/battle-map.md): KyrgyzstanMap on its dev-only
// showcase page, /dev/battle-map (and /en/…, /ky/…). Nine regions on a 360 px
// phone, each a button named in the page's language; the keyboard; the
// outlines against a dark theme's tokens; the width on a computer; the
// OpenStreetMap attribution the licence asks for.

type Lang = "ru" | "en" | "ky";
const PATHS: Record<Lang, string> = {
  ru: "/dev/battle-map",
  en: "/en/dev/battle-map",
  ky: "/ky/dev/battle-map",
};
const CODES = BATTLE_MAP.regions.map((r) => r.code);
const isCity = (code: BattleRegionCode) => (BATTLE_CITY_CODES as readonly string[]).includes(code);
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const map = (page: Page) => page.getByTestId("kyrgyzstan-map");
const region = (page: Page, code: BattleRegionCode, lang: Lang) =>
  map(page).getByRole("button", {
    name: new RegExp(`^${escape(BATTLE_REGION_NAMES[code][lang])}`),
  });
const selected = (page: Page) => page.getByTestId("battle-map-selected");

/**
 * The point to tap: an oblast's label point (inside it, clear of the cities),
 * a city's middle. In page pixels, through the SVG's own transform.
 */
async function tapPoint(page: Page, code: BattleRegionCode, button: Locator) {
  if (isCity(code)) {
    const box = (await button.boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  }
  const [lx, ly] = BATTLE_MAP.regions.find((r) => r.code === code)!.label;
  return map(page)
    .locator("svg")
    .first()
    .evaluate(
      (svg: SVGSVGElement, [x, y]) => {
        const p = new DOMPoint(x, y).matrixTransform(svg.getScreenCTM()!);
        return { x: p.x, y: p.y };
      },
      [lx, ly] as [number, number],
    );
}

/** Which region the page puts on top at a point (what a tap there would hit). */
const regionAt = (page: Page, { x, y }: { x: number; y: number }) =>
  page.evaluate(
    ([px, py]) =>
      (document.elementFromPoint(px, py)?.closest("[data-region]") as HTMLElement | null)?.dataset[
        "region"
      ] ?? null,
    [x, y],
  );

test.describe("360 × 740 phone", () => {
  test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });

  for (const lang of ["ru", "en", "ky"] as const) {
    test(`all nine regions are seen and tapped, named in ${lang}`, async ({ page }) => {
      await open(page, PATHS[lang]);
      await expect(map(page)).toBeVisible();
      await expect(map(page).getByRole("button")).toHaveCount(9);
      // The map fits the phone: no sideways scrolling.
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        360,
      );

      for (const code of CODES) {
        const button = region(page, code, lang);
        await expect(button, code).toBeVisible();
        await button.scrollIntoViewIfNeeded();
        const box = (await button.boundingBox())!;
        expect(box.x, code).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width, code).toBeLessThanOrEqual(360);
        // Bishkek and Osh are small on the real map: here they are a tap target.
        if (isCity(code)) {
          expect(box.width, code).toBeGreaterThanOrEqual(24);
          expect(box.height, code).toBeGreaterThanOrEqual(24);
        }
        const point = await tapPoint(page, code, button);
        expect(await regionAt(page, point), code).toBe(code);
        await page.touchscreen.tap(point.x, point.y);
        await expect(selected(page), code).toHaveText(code);
        await expect(button, code).toHaveAttribute("aria-pressed", "true");
      }

      // The names are the page's language, not another one.
      for (const other of ["ru", "en", "ky"] as const) {
        if (other === lang || BATTLE_REGION_NAMES.naryn[other] === BATTLE_REGION_NAMES.naryn[lang])
          continue;
        await expect(region(page, "naryn", other)).toHaveCount(0);
      }
      // A label is read with the name.
      await expect(region(page, "naryn", lang)).toHaveAccessibleName(
        new RegExp(`^${escape(BATTLE_REGION_NAMES.naryn[lang])}.*640`),
      );
    });
  }

  test("the keyboard: Tab goes region to region, Enter and Space choose", async ({ page }) => {
    await open(page, PATHS.ru);
    const first = region(page, CODES[0]!, "ru");
    await first.focus();
    await expect(first).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(selected(page)).toHaveText(CODES[0]!);
    await page.keyboard.press("Tab");
    await expect(region(page, CODES[1]!, "ru")).toBeFocused();
    await page.keyboard.press(" ");
    await expect(selected(page)).toHaveText(CODES[1]!);
    await expect(region(page, CODES[0]!, "ru")).toHaveAttribute("aria-pressed", "false");
  });

  test("the outlines are seen in the light theme and against a dark theme's tokens", async ({
    page,
  }) => {
    await open(page, PATHS.ru);

    /** Contrast of each region's outline with the page and with its own fill. */
    const contrasts = () =>
      map(page).evaluate((root) => {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 1;
        const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
        const rgb = (color: string) => {
          ctx.clearRect(0, 0, 1, 1);
          ctx.fillStyle = "#000";
          ctx.fillStyle = color;
          ctx.fillRect(0, 0, 1, 1);
          return [...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)];
        };
        const lum = (c: number[]) => {
          const [r, g, b] = c.map((v) => {
            const s = v / 255;
            return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
          });
          return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
        };
        const ratio = (a: string, b: string) => {
          const [x, y] = [lum(rgb(a)), lum(rgb(b))].sort((m, n) => n - m);
          return (x! + 0.05) / (y! + 0.05);
        };
        const page = getComputedStyle(document.body).backgroundColor;
        return [...root.querySelectorAll<SVGPathElement>("[data-region] > path")].map((shape) => {
          const code = shape.closest<HTMLElement>("[data-region]")!.dataset["region"]!;
          const fill = getComputedStyle(shape).fill;
          // The border: a dark line and a light one over it (or one line).
          const lines = [
            ...root.querySelectorAll<SVGPathElement>(`[data-outline="${code}"] > path`),
          ].map((l) => getComputedStyle(l));
          const best = (against: string) =>
            Math.max(
              0,
              ...lines.map((l) => (parseFloat(l.strokeWidth) > 0 ? ratio(l.stroke, against) : 0)),
            );
          return { region: code, lines: lines.length, withPage: best(page), withFill: best(fill) };
        });
      });

    const check = (rows: Awaited<ReturnType<typeof contrasts>>) => {
      expect(rows).toHaveLength(9);
      for (const r of rows) {
        expect(r.lines, r.region).toBeGreaterThan(0);
        // WCAG 1.4.11: a border that tells shapes apart, at least 3:1.
        expect(r.withPage, r.region).toBeGreaterThanOrEqual(3);
        expect(r.withFill, r.region).toBeGreaterThanOrEqual(3);
      }
    };

    check(await contrasts());

    // The site has one light theme (docs/app-shell.md); the map takes its
    // colours from the theme's tokens only, so a dark set of them must keep
    // the outlines seen. A phone in dark mode keeps the site light.
    await page.emulateMedia({ colorScheme: "dark" });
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
    check(await contrasts());
  });
});

test("1280 px: the map is no wider than its container; the OpenStreetMap attribution", async ({
  page,
}) => {
  await open(page, PATHS.ru);
  const widths = await map(page).evaluate((el) => ({
    map: el.getBoundingClientRect().width,
    parent: el.parentElement!.getBoundingClientRect().width,
    svg: el.querySelector("svg")!.getBoundingClientRect().width,
  }));
  expect(widths.map).toBeLessThanOrEqual(widths.parent);
  expect(widths.svg).toBeLessThanOrEqual(widths.parent);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1280);

  const link = map(page).getByRole("link", { name: /OpenStreetMap/ });
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute("href", "https://www.openstreetmap.org/copyright");
  await expect(map(page)).toContainText("ODbL");

  // The English page credits the source in English.
  await open(page, PATHS.en);
  await expect(map(page)).toContainText("OpenStreetMap contributors");
});

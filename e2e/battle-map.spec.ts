import { expect, test, type Locator, type Page } from "@playwright/test";
import en from "../src/i18n/en";
import ky from "../src/i18n/ky";
import ru from "../src/i18n/ru";
import {
  BATTLE_CITY_CODES,
  BATTLE_MAP,
  BATTLE_REGION_NAMES,
  type BattleRegionCode,
} from "../src/lib/battleMap";
import { open, sql } from "./support/helpers";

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

/** The map's own name for screen readers. */
const MAP_NAMES: Record<Lang, string> = {
  ru: "Карта областей Кыргызстана",
  en: "Map of Kyrgyzstan's regions",
  ky: "Кыргызстандын облустарынын картасы",
};
/** The showcase has the map chosen from first, then the same map as a picture. */
const map = (page: Page) => page.getByTestId("kyrgyzstan-map").first();
const staticMap = (page: Page) => page.getByTestId("kyrgyzstan-map").nth(1);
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

type Win = Window & { __ratio: (a: string, b: string) => number; __lum: (c: string) => number };

/** WCAG contrast of two CSS colours, in the page (colours are read through a canvas). */
async function installContrast(page: Page) {
  await page.evaluate(() => {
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
    const lum = (color: string) => {
      const [r, g, b] = rgb(color).map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const w = window as unknown as Win;
    w.__lum = lum;
    w.__ratio = (a, b) => {
      const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
      return (x! + 0.05) / (y! + 0.05);
    };
  });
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
      await expect(map(page).getByRole("group", { name: MAP_NAMES[lang] })).toBeVisible();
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

      // The licence's attribution, on the phone too, in the page's language.
      const link = map(page).getByRole("link", { name: "OpenStreetMap" });
      await link.scrollIntoViewIfNeeded();
      await expect(link).toBeVisible();
      const linkBox = (await link.boundingBox())!;
      expect(linkBox.x + linkBox.width).toBeLessThanOrEqual(360);
      await expect(map(page)).toContainText(
        {
          ru: "© участники OpenStreetMap, ODbL",
          en: "© OpenStreetMap contributors, ODbL",
          ky: "© OpenStreetMap катышуучулары, ODbL",
        }[lang],
      );

      // Without onSelect the map is a picture, and its regions are text for screen readers.
      await expect(staticMap(page).getByRole("button")).toHaveCount(0);
      await expect(staticMap(page).getByRole("img", { name: MAP_NAMES[lang] })).toBeVisible();
      await expect(staticMap(page).getByRole("listitem")).toHaveCount(9);
      await expect(staticMap(page).getByRole("listitem").filter({ hasText: "640" })).toHaveText(
        new RegExp(`^${escape(BATTLE_REGION_NAMES.naryn[lang])}.*640$`),
      );
    });
  }

  test("the keyboard: Tab goes through all nine and back, Enter and Space choose, the focus is seen", async ({
    page,
  }) => {
    await open(page, PATHS.ru);
    await installContrast(page);
    const first = region(page, CODES[0]!, "ru");
    await first.focus();
    await expect(first).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(selected(page)).toHaveText(CODES[0]!);
    for (const code of CODES.slice(1)) {
      await page.keyboard.press("Tab");
      await expect(region(page, code, "ru"), code).toBeFocused();
    }
    // The last one is a city: chosen with Space.
    const last = CODES[CODES.length - 1]!;
    await page.keyboard.press(" ");
    await expect(selected(page)).toHaveText(last);
    await expect(region(page, CODES[0]!, "ru")).toHaveAttribute("aria-pressed", "false");
    for (const code of [...CODES].reverse().slice(1)) {
      await page.keyboard.press("Shift+Tab");
      await expect(region(page, code, "ru"), code).toBeFocused();
    }

    // The keyboard's focus ring: at least 3:1 against the page (WCAG 1.4.11).
    const ring = await map(page).evaluate((root, code) => {
      const line = root.querySelector<SVGPathElement>(`[data-focus-ring="${code}"] path`);
      if (!line) return null;
      const w = window as unknown as Win;
      const style = getComputedStyle(line);
      // Opaque: a see-through ring does not keep its colour's contrast.
      if (parseFloat(style.strokeOpacity) < 1 || parseFloat(style.opacity) < 1) return 0;
      return w.__ratio(style.stroke, getComputedStyle(document.body).backgroundColor);
    }, CODES[0]!);
    expect(ring).not.toBeNull();
    expect(ring!).toBeGreaterThanOrEqual(3);

    // The chosen region's border is drawn again, wider, over its neighbours.
    const widths = await map(page).evaluate(
      (root, code) =>
        [
          ...root.querySelectorAll<SVGPathElement>(`[data-outline="${code}"] > path:first-child`),
        ].map((p) => parseFloat(getComputedStyle(p).strokeWidth)),
      last,
    );
    expect(widths).toHaveLength(2);
    expect(Math.max(...widths)).toBeGreaterThanOrEqual(2 * Math.min(...widths));
  });

  test("the outlines are seen in the light theme and against a dark theme's tokens", async ({
    page,
  }) => {
    await open(page, PATHS.ru);

    await installContrast(page);

    /**
     * Each region's border: its dark line against the page (the country's edge),
     * the better of its two lines against its own fill (dark on light fills,
     * light on dark ones).
     */
    const contrasts = () =>
      map(page).evaluate((root) => {
        const w = window as unknown as Win;
        const page = getComputedStyle(document.body).backgroundColor;
        return {
          pageLum: w.__lum(page),
          rows: [...root.querySelectorAll<SVGPathElement>("[data-region] > path")].map((shape) => {
            const code = shape.closest<HTMLElement>("[data-region]")!.dataset["region"]!;
            const fill = getComputedStyle(shape).fill;
            const [casing, core] = [
              ...root.querySelectorAll<SVGPathElement>(`[data-outline="${code}"] > path`),
            ].map((l) => getComputedStyle(l));
            const seen = (l: CSSStyleDeclaration | undefined, against: string) =>
              l && parseFloat(l.strokeWidth) > 0 ? w.__ratio(l.stroke, against) : 0;
            return {
              region: code,
              casingWithPage: seen(casing, page),
              withFill: Math.max(seen(casing, fill), seen(core, fill)),
              casingWider:
                !!casing && !!core && parseFloat(casing.strokeWidth) > parseFloat(core.strokeWidth),
            };
          }),
        };
      });

    const check = ({ rows }: Awaited<ReturnType<typeof contrasts>>) => {
      expect(rows).toHaveLength(9);
      for (const r of rows) {
        expect(r.casingWider, r.region).toBe(true);
        // WCAG 1.4.11: a border that tells shapes apart, at least 3:1.
        expect(r.casingWithPage, r.region).toBeGreaterThanOrEqual(3);
        expect(r.withFill, r.region).toBeGreaterThanOrEqual(3);
      }
    };

    const light = await contrasts();
    expect(light.pageLum).toBeGreaterThan(0.8);
    check(light);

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
    const dark = await contrasts();
    // The dark set is in force: the page is dark now.
    expect(dark.pageLum).toBeLessThan(0.05);
    check(dark);
  });
});

test("the regions are named as in the database: the map and the ranking say the same", () => {
  const rows = sql(`select json_object_agg(code, names order by sort) from public.battle_regions`);
  expect(BATTLE_REGION_NAMES).toEqual(JSON.parse(rows));
});

test("the short names (the leader, the podium, the feed) are spelled as the full ones", () => {
  for (const lang of ["ru", "en", "ky"] as const) {
    const short = { ru, en, ky }[lang].battle.short;
    for (const [code, names] of Object.entries(BATTLE_REGION_NAMES)) {
      const name: string = short[code as keyof typeof short];
      // «Чуй» of «Чуйская область», "Osh (region)" of "Osh Region"; a city in full.
      const root = code.endsWith("_city") ? name : name.replace(/ \(.*\)$/, "");
      expect(names[lang].startsWith(root), `${lang}: «${name}» of «${names[lang]}»`).toBe(true);
    }
  }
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

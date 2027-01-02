import { devices, expect, test, type Page } from "@playwright/test";
import { IPHONE_APP, inTelegram, open, telegramLaunch } from "./support/helpers";

// Pictures «поделиться» and the «Поделиться» window (docs/xp-share.md):
// src/lib/xpImage.ts draws them in the browser, src/components/xp/ShareSheet.tsx
// shares them. The window is checked on the dev-only page /dev/xp-share.

const { defaultBrowserType: _browser, ...IPHONE } = devices["iPhone 15"];

const INVITE = "https://tourricon.com/battle?ref=nurbek_traveller";
const NICK40 = "a".repeat(20) + "W".repeat(20); // 40 characters, the widest
const KY_LONG = "Ысык-Көл облусунун эң мыкты саякатчыларынын туу чокусуна жеткен чемпиону";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem("tourricon:install-dismissed", new Date().toISOString()),
  );
});

/* ---------------- The pictures ---------------- */

type Kind = "achievement" | "league" | "battle" | "season";
const KINDS: Kind[] = ["achievement", "league", "battle", "season"];
const FORMATS = { story: [1080, 1920], post: [1080, 1080], og: [1200, 630] } as const;

/** The options of each picture: ordinary ones, or the longest ones. */
function options(kind: Kind, format: string, long: boolean) {
  const nick = long ? NICK40 : "nurbek";
  const map = {
    viewBox: "0 0 100 60",
    regions: [
      { code: "chui", d: "M5 5h40v20h-40z" },
      { code: "issyk_kul", d: "M50 5h45v25h-45z" },
      { code: "naryn", d: "M30 30h40v25h-40z" },
    ],
  };
  switch (kind) {
    case "achievement":
      return {
        format,
        lang: long ? "ky" : "ru",
        code: "regions_all",
        name: long ? KY_LONG : "Весь Кыргызстан",
        shareText: long ? `${KY_LONG}. ${KY_LONG}!` : "Я побывал во всех областях Кыргызстана!",
        rarity: "legendary",
        nick,
        league: "gold",
        inviteUrl: INVITE,
      };
    case "league":
      return {
        format,
        lang: long ? "ky" : "ru",
        league: "legend",
        leagueName: long ? KY_LONG : "Легенда Тянь-Шаня",
        total: 12450,
        nextThreshold: long ? null : 20000,
        nick,
        inviteUrl: INVITE,
      };
    case "battle":
      return {
        format,
        lang: long ? "ky" : "ru",
        regionCode: "issyk_kul",
        regionName: long ? KY_LONG : "Иссык-Кульская область",
        place: 7,
        seasonName: long ? KY_LONG : "Зима 2026",
        nick,
        inviteUrl: INVITE,
        map,
      };
    case "season":
      return {
        format,
        lang: long ? "ky" : "ru",
        seasonName: long ? KY_LONG : "Зима 2026",
        places: [
          { regionName: long ? KY_LONG : "Иссык-Кульская область", points: 12840 },
          { regionName: "Нарынская область", points: 9310 },
          { regionName: "Чуйская область", points: 7200 },
        ],
        map,
      };
  }
}

const DRAW: Record<Kind, string> = {
  achievement: "drawAchievementImage",
  league: "drawLeagueImage",
  battle: "drawBattleImage",
  season: "drawSeasonResultImage",
};

/** Draws every picture in every format in the page: type, size, the first bytes. */
async function drawAll(page: Page) {
  const jobs = KINDS.flatMap((kind) =>
    Object.keys(FORMATS).map((format) => ({
      kind,
      format,
      fn: DRAW[kind],
      o: options(kind, format, false),
    })),
  );
  return page.evaluate(async (jobs) => {
    /* eslint-disable @typescript-eslint/no-explicit-any */
    const m: any = await import("/src/lib/xpImage.ts" as string);
    const out = [];
    for (const j of jobs) {
      const blob: Blob = await m[j.fn](j.o);
      const head = Array.from(new Uint8Array(await blob.slice(0, 8).arrayBuffer()));
      const bmp = await createImageBitmap(blob);
      out.push({
        kind: j.kind,
        format: j.format,
        type: blob.type,
        head,
        w: bmp.width,
        h: bmp.height,
      });
    }
    return out;
  }, jobs);
}

test("every picture in every format is a PNG of its size", async ({ page }) => {
  await open(page, "/");
  const sizes = await page.evaluate(async () => {
    const m: any = await import("/src/lib/xpImage.ts" as string);
    return m.XP_IMAGE_SIZES;
  });
  expect(sizes).toEqual({
    story: { width: 1080, height: 1920 },
    post: { width: 1080, height: 1080 },
    og: { width: 1200, height: 630 },
  });
  const all = await drawAll(page);
  expect(all).toHaveLength(12);
  for (const r of all) {
    const [w, h] = FORMATS[r.format as keyof typeof FORMATS];
    expect(r.type, `${r.kind} ${r.format}`).toBe("image/png");
    expect(r.head, `${r.kind} ${r.format}`).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    expect([r.w, r.h], `${r.kind} ${r.format}`).toEqual([w, h]);
  }
});

type Box = { x: number; y: number; w: number; h: number };
type Checked = {
  kind: string;
  format: string;
  width: number;
  height: number;
  safe: Box;
  items: {
    role: string;
    type: string;
    box: Box;
    lines?: string[];
    measured?: number[];
    value?: string;
  }[];
  qrPixels: { dark: number; light: number } | null;
  logoInk: number;
};

/** Lays out a picture, measures its text again and reads the pixels of the QR and the logo. */
async function check(page: Page, kind: Kind, format: string, long: boolean): Promise<Checked> {
  return page.evaluate(
    async ({ kind, fn, o }) => {
      const m: any = await import("/src/lib/xpImage.ts" as string);
      const layout = await m.layoutXpImage(kind, o);
      const ctx = document.createElement("canvas").getContext("2d")!;
      const items = layout.items.map((it: any) => {
        if (it.type !== "text") return it;
        ctx.font = it.font;
        return { ...it, measured: it.lines.map((l: string) => ctx.measureText(l).width) };
      });
      const blob: Blob = await m[fn](o);
      const bmp = await createImageBitmap(blob);
      const c = document.createElement("canvas");
      c.width = bmp.width;
      c.height = bmp.height;
      const g = c.getContext("2d")!;
      g.drawImage(bmp, 0, 0);
      const count = (b: { x: number; y: number; w: number; h: number }) => {
        const px = g.getImageData(
          Math.round(b.x),
          Math.round(b.y),
          Math.round(b.w),
          Math.round(b.h),
        ).data;
        let dark = 0;
        let light = 0;
        for (let i = 0; i < px.length; i += 4) {
          const v = (px[i]! + px[i + 1]! + px[i + 2]!) / 3;
          if (v < 60) dark++;
          else if (v > 200) light++;
        }
        return { dark: dark / (px.length / 4), light: light / (px.length / 4) };
      };
      const qr = items.find((i: any) => i.type === "qr");
      const logo = items.find((i: any) => i.role === "logo");
      // The logo is ink on the background: some pixels differ from the corner's.
      let logoInk = 0;
      if (logo) {
        const b = logo.box;
        const px = g.getImageData(
          Math.round(b.x),
          Math.round(b.y),
          Math.round(b.w),
          Math.round(b.h),
        ).data;
        const [r0, g0, b0] = [px[0]!, px[1]!, px[2]!];
        let ink = 0;
        for (let i = 0; i < px.length; i += 4)
          if (Math.abs(px[i]! - r0) + Math.abs(px[i + 1]! - g0) + Math.abs(px[i + 2]! - b0) > 90)
            ink++;
        logoInk = ink / (px.length / 4);
      }
      return {
        kind,
        format: o.format,
        width: layout.width,
        height: layout.height,
        safe: layout.safe,
        items,
        qrPixels: qr ? count(qr.box) : null,
        logoInk,
      };
    },
    { kind, fn: DRAW[kind], o: options(kind, format, long) },
  );
}

const inside = (b: Box, s: Box) =>
  b.x >= s.x - 0.5 &&
  b.y >= s.y - 0.5 &&
  b.x + b.w <= s.x + s.w + 0.5 &&
  b.y + b.h <= s.y + s.h + 0.5;
const overlap = (a: Box, b: Box) =>
  a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5;

function expectFits(r: Checked) {
  const where = `${r.kind} ${r.format}`;
  const [w, h] = FORMATS[r.format as keyof typeof FORMATS];
  expect([r.width, r.height], where).toEqual([w, h]);
  // The safe area keeps a margin on every side.
  expect(r.safe.x, where).toBeGreaterThanOrEqual(40);
  expect(r.safe.y, where).toBeGreaterThanOrEqual(40);
  expect(r.safe.x + r.safe.w, where).toBeLessThanOrEqual(w - 40);
  expect(r.safe.y + r.safe.h, where).toBeLessThanOrEqual(h - 40);
  for (const it of r.items) {
    expect(inside(it.box, r.safe), `${where}: ${it.role} ${JSON.stringify(it.box)}`).toBe(true);
    if (it.type === "text") {
      expect(it.lines!.length, `${where}: ${it.role}`).toBeGreaterThan(0);
      for (const [i, width] of it.measured!.entries())
        expect(width, `${where}: ${it.role} «${it.lines![i]}»`).toBeLessThanOrEqual(it.box.w + 0.5);
    }
  }
  // Nothing covers anything else.
  for (const [i, a] of r.items.entries())
    for (const b of r.items.slice(i + 1))
      expect(overlap(a.box, b.box), `${where}: ${a.role} over ${b.role}`).toBe(false);

  // On every picture: the logo, tourricon.com/battle and the QR of the invitation.
  expect(
    r.items.some((i) => i.role === "logo"),
    where,
  ).toBe(true);
  expect(r.logoInk, `${where}: logo`).toBeGreaterThan(0.02);
  const url = r.items.find((i) => i.role === "url");
  expect(url?.lines?.join(" "), where).toBe("tourricon.com/battle");
  const qr = r.items.find((i) => i.type === "qr");
  expect(qr?.value, where).toBe(r.kind === "season" ? "https://tourricon.com/battle" : INVITE);
  expect(qr!.box.w, where).toBeGreaterThanOrEqual(120);
  expect(qr!.box.w, where).toBe(qr!.box.h);
  expect(r.qrPixels!.dark, `${where}: QR dark`).toBeGreaterThan(0.2);
  expect(r.qrPixels!.light, `${where}: QR light`).toBeGreaterThan(0.2);
}

test("text stays inside the margins: ordinary and the longest nick and Kyrgyz names", async ({
  page,
}) => {
  await open(page, "/");
  for (const kind of KINDS)
    for (const format of Object.keys(FORMATS))
      for (const long of [false, true]) {
        const r = await check(page, kind, format, long);
        expectFits(r);
        const nick = r.items.find((i) => i.role === "nick");
        if (kind === "season") expect(nick, `${kind} ${format}`).toBeUndefined();
        else {
          // The whole nick, even 40 characters, on one line.
          expect(nick?.lines, `${kind} ${format}`).toHaveLength(1);
          expect(nick!.lines![0], `${kind} ${format}`).toContain(long ? NICK40 : "nurbek");
        }
      }
});

test("«…» only when the text is too long even at the smallest size", async ({ page }) => {
  await open(page, "/");
  const fits =
    "мыкты сыйлык кошулду дагы бир мыкты Саякатчы эң сыйлык кошулду сыйлык жайлоо жайлоо";
  const huge = Array.from({ length: 40 }, () => KY_LONG).join(" ");
  const result = await page.evaluate(
    async ({ fits, huge, formats }) => {
      const m: any = await import("/src/lib/xpImage.ts" as string);
      const out = [];
      for (const format of formats)
        for (const name of [fits, huge]) {
          const layout = await m.layoutXpImage("achievement", {
            format,
            lang: "ky",
            code: "x",
            name,
            shareText: "12 840 XP",
            rarity: "rare",
            nick: "nurbek",
            league: "gold",
            inviteUrl: "https://tourricon.com/battle?ref=nurbek",
          });
          const item = layout.items.find((i: any) => i.role === "name");
          const text = layout.items.find((i: any) => i.role === "text");
          out.push({ format, long: name === huge, lines: item.lines, text: text?.lines });
        }
      return out;
    },
    { fits, huge, formats: Object.keys(FORMATS) },
  );
  for (const r of result) {
    if (r.long) {
      expect(r.lines.at(-1), r.format).toMatch(/…$/);
      expect(
        r.lines.filter((l: string) => l === "…"),
        r.format,
      ).toHaveLength(0);
    } else {
      expect(r.lines.join(" "), r.format).toBe(fits);
    }
    // A number with a non-breaking space is never split across lines.
    expect(r.text, r.format).toEqual(["12 840 XP"]);
  }
});

/* ---------------- The «Поделиться» window ---------------- */

/** Without the Web Share API (a computer's browser); the clipboard and analytics are recorded. */
async function withoutWebShare(page: Page) {
  await page.addInitScript(() => {
    const w = window as any;
    delete (Navigator.prototype as any).share;
    delete (Navigator.prototype as any).canShare;
    w.__copied = [];
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async (t: string) => void w.__copied.push(t) },
    });
    w.__events = [];
    w.posthog = { capture: (event: string, props: unknown) => w.__events.push([event, props]) };
  });
}

const events = (page: Page) =>
  page.evaluate(() => (window as any).__events.filter(([e]: [string]) => e === "xp_share"));

test("without Web Share: «Скачать», «Копировать ссылку», Telegram and WhatsApp", async ({
  page,
}) => {
  await withoutWebShare(page);
  await open(page, "/dev/xp-share");
  await page.getByRole("button", { name: "Достижение" }).click();

  const sheet = page.getByRole("dialog", { name: "Поделиться достижением" });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Поделиться", exact: true })).toHaveCount(0);
  await expect(sheet.getByRole("button", { name: "Скачать" })).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Копировать ссылку" })).toBeVisible();
  // The picture is ready: its preview is shown.
  await expect(sheet.getByRole("img", { name: "Картинка для публикации" })).toBeVisible();
  expect(await page.evaluate(() => (window as any).__xpFilesCalls)).toBe(1);

  const url = "https://tourricon.com/u/nurbek/a/regions_all?ref=nurbek";
  const text = "Я побывал во всех областях Кыргызстана!";
  const tg = sheet.getByRole("link", { name: "Telegram" });
  const wa = sheet.getByRole("link", { name: "WhatsApp" });
  const tgHref = new URL((await tg.getAttribute("href"))!);
  expect(tgHref.origin + tgHref.pathname).toBe("https://t.me/share/url");
  expect(tgHref.searchParams.get("url")).toBe(url);
  expect(tgHref.searchParams.get("text")).toBe(text);
  const waHref = new URL((await wa.getAttribute("href"))!);
  expect(waHref.origin + waHref.pathname).toBe("https://wa.me/");
  expect(waHref.searchParams.get("text")).toContain(text);
  expect(waHref.searchParams.get("text")).toContain(url);
  await expect(tg).toHaveAttribute("target", "_blank");
  await expect(tg).toHaveAttribute("rel", /noopener/);

  await sheet.getByRole("button", { name: "Копировать ссылку" }).click();
  await expect(sheet.getByRole("button", { name: "Ссылка скопирована" })).toBeVisible();
  expect(await page.evaluate(() => (window as any).__copied)).toEqual([url]);

  const download = page.waitForEvent("download");
  await sheet.getByRole("button", { name: "Скачать" }).click();
  expect((await download).suggestedFilename()).toMatch(
    /^tourricon-achievement-regions_all.*\.png$/,
  );

  // Links open elsewhere: the page itself stays.
  await page.context().route(/^https:\/\/(t\.me|wa\.me)\//, (r) => r.fulfill({ body: "ok" }));
  const popup = page.waitForEvent("popup");
  await tg.click();
  await (await popup).close();
  const popup2 = page.waitForEvent("popup");
  await wa.click();
  await (await popup2).close();

  expect(await events(page)).toEqual([
    ["xp_share", { type: "achievement", channel: "copy" }],
    ["xp_share", { type: "achievement", channel: "download" }],
    ["xp_share", { type: "achievement", channel: "telegram" }],
    ["xp_share", { type: "achievement", channel: "whatsapp" }],
  ]);
});

test("with Web Share: «Поделиться» sends the picture, the text and the link", async ({ page }) => {
  await withoutWebShare(page);
  await page.addInitScript(() => {
    const w = window as any;
    w.__shared = [];
    (Navigator.prototype as any).canShare = (d: { files?: File[] }) =>
      !!d && Array.isArray(d.files) && d.files.every((f) => f.type === "image/png");
    (Navigator.prototype as any).share = async (d: {
      files?: File[];
      text?: string;
      url?: string;
      title?: string;
    }) => {
      w.__shared.push({
        title: d.title,
        text: d.text,
        url: d.url,
        files: (d.files ?? []).map((f) => ({ name: f.name, type: f.type, size: f.size })),
      });
    };
  });
  await open(page, "/dev/xp-share");
  await page.getByRole("button", { name: "Лига" }).click();
  const sheet = page.getByRole("dialog", { name: "Поделиться лигой" });
  await expect(sheet.getByRole("img", { name: "Картинка для публикации" })).toBeVisible();
  await sheet.getByRole("button", { name: "Поделиться", exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).__shared.length)).toBe(1);
  const [shared] = await page.evaluate(() => (window as any).__shared);
  expect(shared.files).toHaveLength(1);
  expect(shared.files[0].type).toBe("image/png");
  expect(shared.files[0].name).toMatch(/^tourricon-league-legend.*\.png$/);
  expect(shared.files[0].size).toBeGreaterThan(10_000);
  expect(`${shared.text} ${shared.url ?? ""}`).toContain("Я теперь Легенда Тянь-Шаня");
  expect(`${shared.text} ${shared.url ?? ""}`).toContain("https://tourricon.com/battle?ref=nurbek");
  expect(await events(page)).toEqual([["xp_share", { type: "league", channel: "share" }]]);
});

test("a cancelled share sends nothing; a failed one points to the other ways", async ({ page }) => {
  await withoutWebShare(page);
  await page.addInitScript(() => {
    const w = window as any;
    w.__shareError = "AbortError";
    (Navigator.prototype as any).canShare = () => true;
    (Navigator.prototype as any).share = async () => {
      throw new DOMException("no", w.__shareError);
    };
  });
  await open(page, "/dev/xp-share");
  await page.getByRole("button", { name: "Достижение" }).click();
  const sheet = page.getByRole("dialog", { name: "Поделиться достижением" });
  await expect(sheet.getByRole("img", { name: "Картинка для публикации" })).toBeVisible();
  const shareButton = sheet.getByRole("button", { name: "Поделиться", exact: true });
  await shareButton.click();
  await expect(sheet.getByRole("alert")).toHaveCount(0);
  await page.evaluate(() => ((window as any).__shareError = "NotAllowedError"));
  await shareButton.click();
  await expect(sheet.getByRole("alert")).toHaveText(
    "Не получилось поделиться — скачайте картинку или скопируйте ссылку",
  );
  expect(await events(page)).toEqual([]);
});

test("without a picture: no «Скачать», the link is still shared", async ({ page }) => {
  await withoutWebShare(page);
  await open(page, "/dev/xp-share");
  await page.getByRole("button", { name: "Только ссылка" }).click();
  const sheet = page.getByRole("dialog", { name: "Позови друзей в батл" });
  await expect(sheet.getByRole("button", { name: "Копировать ссылку" })).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Скачать" })).toHaveCount(0);
  await expect(sheet.getByRole("link", { name: "Telegram" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
});

test("inside an app: no «Скачать», which would do nothing there", async ({ browser }) => {
  const app = await browser.newContext(IPHONE_APP);
  const page = await app.newPage();
  await open(page, "/dev/xp-share");
  await page.getByRole("button", { name: "Достижение" }).click();
  const sheet = page.getByRole("dialog", { name: "Поделиться достижением" });
  await expect(sheet.getByRole("img", { name: "Картинка для публикации" })).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Копировать ссылку" })).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Скачать" })).toHaveCount(0);
  await app.close();
});

test("in Telegram: no «Скачать», and a failed share does not send the person to it", async ({
  page,
}) => {
  await inTelegram(page);
  await page.addInitScript(() => {
    (Navigator.prototype as any).canShare = () => false;
    (Navigator.prototype as any).share = async () => {
      throw new DOMException("no", "NotAllowedError");
    };
  });
  await open(page, telegramLaunch("/dev/xp-share"));
  await page.getByRole("button", { name: "Достижение" }).click();
  const sheet = page.getByRole("dialog", { name: "Поделиться достижением" });
  await expect(sheet.getByRole("img", { name: "Картинка для публикации" })).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Скачать" })).toHaveCount(0);
  await sheet.getByRole("button", { name: "Поделиться", exact: true }).click();
  await expect(sheet.getByRole("alert")).toHaveText("Не получилось поделиться — скопируйте ссылку");
});

test.describe("on iPhone 15", () => {
  test.use(IPHONE);

  test("the bottom drawer: the picture, «Поделиться» with the file, nothing off the screen", async ({
    page,
  }) => {
    await withoutWebShare(page);
    await page.addInitScript(() => {
      const w = window as any;
      w.__shared = [];
      (Navigator.prototype as any).canShare = (d: { files?: File[] }) => !!d?.files?.length;
      (Navigator.prototype as any).share = async (d: { files?: File[]; text?: string }) =>
        void w.__shared.push({ text: d.text, files: (d.files ?? []).map((f) => f.type) });
    });
    await open(page, "/dev/xp-share");
    await page.getByRole("button", { name: "Батл" }).click();
    const sheet = page.getByRole("dialog", { name: "Поделиться местом в батле" });
    await expect(sheet.getByRole("img", { name: "Картинка для публикации" })).toBeVisible();
    for (const name of ["Поделиться", "Скачать", "Копировать ссылку"])
      await expect(sheet.getByRole("button", { name, exact: true })).toBeInViewport();
    await expect(sheet.getByRole("link", { name: "Telegram" })).toBeInViewport();
    await expect(sheet.getByRole("link", { name: "WhatsApp" })).toBeInViewport();
    const box = (await sheet.boundingBox())!;
    const width = await page.evaluate(() => window.innerWidth);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width + 1);

    await sheet.getByRole("button", { name: "Поделиться", exact: true }).tap();
    await expect.poll(() => page.evaluate(() => (window as any).__shared.length)).toBe(1);
    const [shared] = await page.evaluate(() => (window as any).__shared);
    expect(shared.files).toEqual(["image/png"]);
    expect(shared.text).toContain("Я за Иссык-Кульскую область");
    expect(await events(page)).toEqual([["xp_share", { type: "battle", channel: "share" }]]);
  });

  test("a window mounted already open draws its picture once, as the drawer only", async ({
    page,
  }) => {
    await withoutWebShare(page);
    await open(page, "/dev/xp-share?open=league");
    const sheet = page.getByRole("dialog", { name: "Поделиться лигой" });
    await expect(sheet.getByRole("img", { name: "Картинка для публикации" })).toBeVisible();
    // The drawer's own close button, not the dialog's.
    await expect(sheet.getByRole("button", { name: "Закрыть" })).toBeVisible();
    expect(await page.evaluate(() => (window as any).__xpFilesCalls)).toBe(1);
  });
});

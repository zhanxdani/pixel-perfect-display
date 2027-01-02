import http from "node:http";
import type { AddressInfo } from "node:net";
import { devices, expect, test, type Page } from "@playwright/test";
import {
  APP_URL,
  PASSWORD,
  completeProfileSql,
  open,
  signIn,
  signOut,
  sql,
  SUPABASE_URL,
} from "./support/helpers";

// Chromium: let Playwright see (and take offline) the service worker's own requests.
process.env["PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS"] = "1";

// The logged-in phone experience (docs/app-shell.md) on two phones: the tab
// bar, layers that hide it, scroll, preferences, the installed app (manifest,
// service worker, offline screen, update toast) and the install prompt.
// The iPhone profile keeps its size and Safari user agent in either engine; in
// WebKit (--project=webkit, README.md «WebKit») the iPhone runs, Pixel 7 does not.

const PHONES = ["iPhone 15", "Pixel 7"] as const;

const tabBar = (page: Page, name = "Основная навигация") => page.getByRole("navigation", { name });
const tab = (page: Page, name: string | RegExp) => tabBar(page).getByRole("link", { name });

async function barBox(page: Page) {
  const box = await page.locator(".app-tabbar").boundingBox();
  if (!box) throw new Error("no tab bar");
  return box;
}

/**
 * Collects analytics events: the app sends them to window.posthog when it is
 * there. Kept in sessionStorage, so events of earlier pages in the tab count
 * («once per session» events go out on the first page).
 */
async function captureAnalytics(page: Page) {
  await page.addInitScript(() => {
    (window as unknown as { posthog: unknown }).posthog = {
      capture: (event: string) => {
        const list = JSON.parse(sessionStorage.getItem("__events") ?? "[]") as string[];
        sessionStorage.setItem("__events", JSON.stringify([...list, event]));
      },
    };
  });
}
const events = (page: Page) =>
  page.evaluate(() => JSON.parse(sessionStorage.getItem("__events") ?? "[]") as string[]);

/**
 * The site behind a host like the live one: Cloudflare sends /offline.html on to
 * /offline (docs/app-shell.md). With `down` the connection is dropped, as
 * without a network — in WebKit too, where Playwright's offline mode is not that.
 */
async function liveLikeHost() {
  const host = { url: "", down: false, close: () => {} };
  const server = http.createServer((req, res) => {
    if (host.down) return void req.socket.destroy();
    if (req.url === "/offline.html") return void res.writeHead(307, { location: "/offline" }).end();
    const path = req.url === "/offline" ? "/offline.html" : req.url;
    const { method, headers } = req;
    const site = http.request(new URL(path ?? "/", APP_URL), { method, headers }, (answer) => {
      res.writeHead(answer.statusCode ?? 502, answer.headers);
      answer.pipe(res);
    });
    site.on("error", () => req.socket.destroy());
    req.pipe(site);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  host.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  host.close = () => {
    server.closeAllConnections();
    server.close();
  };
  return host;
}

/** PNG width and height from the IHDR chunk. */
function pngSize(body: Buffer) {
  return { width: body.readUInt32BE(16), height: body.readUInt32BE(20) };
}

PHONES.forEach((phone, i) => {
  const { defaultBrowserType: _browser, ...device } = devices[phone];
  const id = (n: number) => `e9b${i}0000-0000-0000-0000-00000000000${n}`;
  const TRAVELLER = { id: id(1), email: `app-traveller-${i}@e2e.kg`, name: "Мира" };
  const DUAL = { id: id(2), email: `app-dual-${i}@e2e.kg`, name: "Данияр" };
  const FRESH = { id: id(3), email: `app-fresh-${i}@e2e.kg`, name: "Нуриза" };
  const ORG = id(4);
  const TOUR = id(5);
  const BOOKING = id(6);

  test.describe(phone, () => {
    test.use(device);
    // Android phones run Chromium: their profile means nothing in WebKit.
    test.skip(
      ({ browserName }) => browserName === "webkit" && phone === "Pixel 7",
      "Android: Chromium only",
    );

    test.beforeAll(() => {
      sql(`
        insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at, created_at)
        values
          ('${TRAVELLER.id}', '${TRAVELLER.email}', '${PASSWORD}', '{"name": "${TRAVELLER.name}"}', now(), now() - interval '30 days'),
          ('${DUAL.id}', '${DUAL.email}', '${PASSWORD}', '{"name": "${DUAL.name}"}', now(), now() - interval '30 days'),
          ('${FRESH.id}', '${FRESH.email}', '${PASSWORD}', '{"name": "${FRESH.name}"}', now(), now());
        insert into public.organizer_profiles (id, user_id, display_name, type, region_id, city, phone)
        values ('${ORG}', '${DUAL.id}', 'Данияр Тур ${i}', 'individual',
          'e1000000-0000-0000-0000-000000000001', 'Бишкек', '+996 555 700 80${i}');
        update public.profiles set active_mode = 'tourist' where id = '${DUAL.id}';
        insert into public.tours (id, organizer_id, slug, title, short_description, price_kgs,
          duration_hours, max_participants, format, status, published_at)
        values ('${TOUR}', '${ORG}', 'app-mode-tour-${i}', 'Тур приложения ${i}', 'Коротко.',
          4000, 8, 8, 'group', 'published', now());
        insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, desired_date, status)
        values ('${BOOKING}', '${TOUR}', '${TRAVELLER.id}', '${TRAVELLER.name}', '+996 555 111 22${i}',
          current_date + 20, 'new');
      `);
    });

    test.afterAll(() => {
      sql(`
        delete from public.booking_status_history where booking_id = '${BOOKING}';
        delete from public.bookings where id = '${BOOKING}' or tourist_id in ('${TRAVELLER.id}', '${DUAL.id}', '${FRESH.id}');
        delete from public.tours where id = '${TOUR}';
        delete from public.organizer_profiles where id = '${ORG}';
        delete from auth.users where id in ('${TRAVELLER.id}', '${DUAL.id}', '${FRESH.id}');
      `);
    });

    test("1) guests have no bar; after sign-in the traveller tabs follow navigation; /en is English", async ({
      page,
    }) => {
      await open(page, "/");
      await expect(page.locator(".app-tabbar")).toHaveCount(0);
      await open(page, "/tours");
      await expect(page.locator(".app-tabbar")).toHaveCount(0);

      await signIn(page, TRAVELLER.email);
      await open(page, "/");
      await expect(tab(page, "Главная")).toHaveAttribute("aria-current", "page");
      for (const name of ["Главная", "Поиск", "Поездки", "Конкурсы", "Профиль"]) {
        await expect(tab(page, name)).toBeVisible();
      }

      await tab(page, "Поиск").click();
      await expect(page).toHaveURL(/\/tours$/);
      await expect(tab(page, "Поиск")).toHaveAttribute("aria-current", "page");
      await page.locator("main ul.grid > li a").first().click();
      await expect(page).toHaveURL(/\/tours\/[^/]+$/);
      await expect(tab(page, "Поиск")).toHaveAttribute("aria-current", "page");
      await tab(page, "Конкурсы").click();
      await expect(page).toHaveURL(/\/contests$/);
      await expect(tab(page, "Конкурсы")).toHaveAttribute("aria-current", "page");
      await expect(tabBar(page).locator('[aria-current="page"]')).toHaveCount(1);

      await open(page, "/en/contests");
      const en = tabBar(page, "Main navigation");
      for (const name of ["Home", "Explore", "Trips", "Contests", "Profile"]) {
        await expect(en.getByRole("link", { name })).toBeVisible();
      }
      await expect(en.getByRole("link", { name: "Contests" })).toHaveAttribute(
        "aria-current",
        "page",
      );
    });

    test("2) the «Организатор» card in «Профиль» → organizer: new tabs, the bar stays put, «Заявки» counts new bookings", async ({
      page,
    }) => {
      await signIn(page, DUAL.email);
      await open(page, "/account");
      const before = await barBox(page);

      // The two sides of the account (ProfileHub): the other one is a button.
      await page
        .getByTestId("profile-hub")
        .getByRole("button", { name: /^Организатор/ })
        .click();
      await expect(tab(page, "Сводка")).toBeVisible();
      await expect(page).toHaveURL(/\/account$/);
      await expect(tab(page, /^Профиль/)).toHaveAttribute("aria-current", "page");
      await expect(tab(page, "Туры")).toBeVisible();
      await expect(tab(page, /^Заявки/)).toHaveAccessibleName("Заявки, новых: 1");
      await expect(tab(page, /^Заявки/).locator(".app-tab-badge")).toHaveText("1");
      expect(await barBox(page)).toEqual(before);
      expect(sql(`select active_mode from public.profiles where id = '${DUAL.id}'`)).toBe(
        "organizer",
      );
    });

    test("3) the bar stays while a long catalog scrolls; the last card clears it", async ({
      page,
    }) => {
      await signIn(page, TRAVELLER.email);
      await open(page, "/tours");
      const cards = page.locator("main ul.grid > li");
      expect(await cards.count()).toBeGreaterThan(3);
      const top = await barBox(page);
      for (const y of [400, 1200, 100000]) {
        await page.evaluate((y) => window.scrollTo({ top: y, behavior: "instant" }), y);
        await expect(tabBar(page)).toBeVisible();
        expect(await barBox(page)).toEqual(top);
      }
      // Scrolled to the very end, the last card ends above the bar.
      const last = (await cards.last().boundingBox())!;
      expect(last.y + last.height).toBeLessThanOrEqual(top.y);
      // And scrolling to it stops above the bar too (scroll-padding-bottom).
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
      await cards.last().evaluate((el) => el.scrollIntoView({ block: "end", behavior: "instant" }));
      const shown = (await cards.last().boundingBox())!;
      expect(shown.y + shown.height).toBeLessThanOrEqual(top.y);
    });

    test("4) tour page: the booking button sits above the bar; the booking sheet hides the bar", async ({
      page,
    }) => {
      await signIn(page, DUAL.email); // a traveller without an open booking on this tour
      await open(page, "/tours/chon-kemin-horse");
      const bookingBar = page.locator("[data-booking-bar]");
      await expect(bookingBar).toBeVisible();
      const bar = await barBox(page);
      const booking = (await bookingBar.boundingBox())!;
      expect(booking.y + booking.height).toBeLessThanOrEqual(bar.y);

      await bookingBar.getByRole("button", { name: "Оставить заявку" }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await expect(page.locator(".app-tabbar")).toHaveAttribute("data-hidden", "true");
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(tabBar(page)).toBeVisible();
      await expect(page.locator(".app-tabbar")).toHaveAttribute("data-hidden", "false");
    });

    test("5) no bar on /login, in the tour wizard, in /admin", async ({ page }) => {
      await open(page, "/login");
      await expect(page.locator(".app-tabbar")).toHaveCount(0);
      // WebKit empties a field filled before the page comes alive (signIn does the same).
      const email = page.getByLabel("Email");
      const password = page.getByLabel("Пароль", { exact: true });
      await expect(async () => {
        await email.fill(DUAL.email);
        await password.fill(PASSWORD);
        await page.waitForTimeout(150);
        await expect(email).toHaveValue(DUAL.email, { timeout: 1000 });
        await expect(password).toHaveValue(PASSWORD, { timeout: 1000 });
      }).toPass({ timeout: 15_000 });
      await page.locator("form button[type=submit]").click();
      await expect(page).not.toHaveURL(/\/login/);
      await expect(page.locator(".app-tabbar")).toHaveCount(1);

      // A new tour needs a complete profile (else «Расскажите о себе», which has the bar).
      completeProfileSql(DUAL.email, `app_dual_${i}`);
      await open(page, "/organizer/tours/new");
      await expect(page.getByRole("heading", { level: 1, name: "Новый тур" })).toBeVisible();
      await expect(page.locator(".app-tabbar")).toHaveCount(0);
      expect(await page.evaluate(() => getComputedStyle(document.body).paddingBottom)).toBe("0px");

      await signOut(page);
      await signIn(page, "admin@e2e.kg");
      await open(page, "/admin");
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(page.locator(".app-tabbar")).toHaveCount(0);
    });

    test("6) the active tab scrolls to the top; each tab keeps its scroll", async ({ page }) => {
      await signIn(page, TRAVELLER.email);
      await open(page, "/tours");
      await page.evaluate(() => window.scrollTo({ top: 700, behavior: "instant" }));
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(700);

      await tab(page, "Конкурсы").click();
      await expect(page).toHaveURL(/\/contests$/);
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
      await tab(page, "Поиск").click();
      await expect(page).toHaveURL(/\/tours$/);
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(700);

      await tab(page, "Поиск").click();
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    });

    test("7) reduced transparency and reduced motion: an opaque bar, no animations", async ({
      page,
      browserName,
    }) => {
      test.skip(browserName !== "chromium", "the media features are set through CDP");
      await signIn(page, TRAVELLER.email);
      const cdp = await page.context().newCDPSession(page);
      await cdp.send("Emulation.setEmulatedMedia", {
        features: [
          { name: "prefers-reduced-transparency", value: "reduce" },
          { name: "prefers-reduced-motion", value: "reduce" },
        ],
      });
      await open(page, "/tours");
      const style = await page.locator(".app-tabbar").evaluate((el) => {
        const cs = getComputedStyle(el);
        const pill = getComputedStyle(el.querySelector(".app-tabbar-indicator")!);
        return {
          background: cs.backgroundColor,
          backdrop: cs.backdropFilter,
          transition: cs.transitionDuration,
          pill: pill.transitionDuration,
        };
      });
      expect(style.backdrop).toBe("none");
      // #FAFAF7, no alpha
      expect(style.background).toMatch(/^(oklch\(0\.984 0\.005 95\)|rgb\(250, 250, 247\))$/);
      expect(style.transition.split(", ").every((d) => d === "0s")).toBe(true);
      expect(style.pill.split(", ").every((d) => d === "0s")).toBe(true);

      await tab(page, "Конкурсы").click();
      await expect(page).toHaveURL(/\/contests$/);
      expect(
        await page.evaluate(() => document.getElementById("main")!.getAnimations().length),
      ).toBe(0);
      await cdp.send("Emulation.setEmulatedMedia", { features: [] });
    });

    test("8) the manifest is installable; the service worker never caches Supabase", async ({
      page,
      context,
      browserName,
    }) => {
      test.skip(
        browserName !== "chromium",
        "installability and the worker's requests come from CDP",
      );
      const res = await page.request.get("/manifest.webmanifest");
      expect(res.ok()).toBe(true);
      const manifest = (await res.json()) as {
        name: string;
        short_name: string;
        start_url: string;
        scope: string;
        display: string;
        background_color: string;
        theme_color: string;
        lang: string;
        icons: { src: string; sizes: string; type: string; purpose: string }[];
      };
      expect(manifest).toMatchObject({
        name: "Tourricon",
        short_name: "Tourricon",
        start_url: "/?source=pwa",
        scope: "/",
        display: "standalone",
        background_color: "#FAFAF7",
        theme_color: "#FAFAF7",
        lang: "ru",
      });
      const wanted = ["192x192 any", "512x512 any", "512x512 maskable"];
      expect(manifest.icons.map((x) => `${x.sizes} ${x.purpose}`).sort()).toEqual(wanted.sort());
      for (const icon of [
        ...manifest.icons,
        { src: "/icons/apple-touch-icon.png", sizes: "180x180" },
      ]) {
        const r = await page.request.get(icon.src);
        expect(r.headers()["content-type"]).toContain("image/png");
        const { width, height } = pngSize(await r.body());
        expect(`${width}x${height}`).toBe(icon.sizes);
      }

      // The service worker is on in production builds; here it is switched on by hand.
      await page.addInitScript(() => localStorage.setItem("tourricon:sw", "on"));
      const supabaseRequests: string[] = [];
      page.on("request", (r) => {
        if (r.url().startsWith(SUPABASE_URL)) supabaseRequests.push(r.url());
      });
      await open(page, "/");
      await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, {
        timeout: 15000,
      });

      const cdp = await context.newCDPSession(page);
      const { installabilityErrors } = (await cdp.send("Page.getInstallabilityErrors")) as {
        installabilityErrors: { errorId: string }[];
      };
      // Playwright's contexts are incognito-like; everything else must be fine.
      expect(
        installabilityErrors.map((e) => e.errorId).filter((e) => e !== "in-incognito"),
      ).toEqual([]);

      await signIn(page, TRAVELLER.email);
      await open(page, "/tours");
      await open(page, "/account/bookings");
      expect(supabaseRequests.length).toBeGreaterThan(0);

      const cached = await page.evaluate(async () => {
        const urls: string[] = [];
        for (const name of await caches.keys()) {
          for (const req of await (await caches.open(name)).keys()) urls.push(req.url);
        }
        return urls;
      });
      expect(cached.length).toBeGreaterThan(0);
      for (const url of cached) {
        const u = new URL(url);
        expect(u.origin, url).toBe(new URL(page.url()).origin);
        expect(u.pathname, url).not.toMatch(/^\/(auth|rest|storage|functions)\//);
      }
      expect(cached.some((u) => u.endsWith("/offline.html"))).toBe(true);
      // No page HTML either: pages carry personal data.
      expect(cached.some((u) => /\/(tours|account)/.test(new URL(u).pathname))).toBe(false);
    });

    test("offline: the «Нет соединения» screen with a retry button", async ({
      page,
      context,
      browserName,
    }) => {
      // Playwright's offline mode in WebKit fails a navigation before the service
      // worker sees it («WebKit encountered an internal error»), even with a worker
      // that answers every navigation itself.
      test.skip(
        browserName !== "chromium",
        "Playwright's offline mode bypasses the worker in WebKit",
      );
      await page.addInitScript(() => localStorage.setItem("tourricon:sw", "on"));
      await open(page, "/");
      await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, {
        timeout: 15000,
      });
      await context.setOffline(true);
      await page.goto("/tours").catch(() => undefined);
      const heading = page.getByRole("heading", { name: "Нет соединения" });
      await expect(heading).toBeVisible();
      await expect(page.getByRole("button", { name: "Повторить" })).toBeVisible();
      // Back online: the screen loads the page by itself. (Not «Повторить» while
      // still offline: Playwright's offline mode does not hold for a reload made
      // through the service worker.) Playwright turns the page online before the
      // worker, so the reload on `online` can still fail in the worker: the
      // screen then tries again by itself (the next test makes that certain).
      await context.setOffline(false);
      await expect(heading).toHaveCount(0);
      await expect(page).toHaveURL(/\/tours$/);
      await expect(page.getByRole("heading", { level: 1 })).toContainText("Туры");
    });

    test("offline: back «online» before the network works — the screen keeps trying", async ({
      page,
      context,
      browserName,
    }) => {
      test.skip(
        browserName !== "chromium",
        "Playwright's offline mode bypasses the worker in WebKit",
      );
      await page.addInitScript(() => localStorage.setItem("tourricon:sw", "on"));
      await open(page, "/");
      await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, {
        timeout: 15000,
      });
      await context.setOffline(true);
      await page.goto("/tours").catch(() => undefined);
      const heading = page.getByRole("heading", { name: "Нет соединения" });
      await expect(heading).toBeVisible();
      // The browser says «online», but the first page request still fails (as when
      // Wi-Fi is joined before DNS works): the reload on `online` brings the screen
      // back, now with navigator.onLine true and no `online` event to come.
      let failed = 0;
      await context.route(
        (url) => url.pathname === "/tours",
        (route) => {
          failed += 1;
          return route.abort("internetdisconnected");
        },
        { times: 1 },
      );
      await context.setOffline(false);
      await expect.poll(() => failed).toBe(1);
      await expect(heading).toHaveCount(0);
      await expect(page).toHaveURL(/\/tours$/);
      await expect(page.getByRole("heading", { level: 1 })).toContainText("Туры");
    });

    test("offline on the live site, where the host redirects offline.html: the screen still comes", async ({
      page,
    }) => {
      const host = await liveLikeHost();
      try {
        await page.addInitScript(() => localStorage.setItem("tourricon:sw", "on"));
        // Past the proxy first: a dev server that has just started reloads its
        // pages itself, and the proxy does not carry that (Vite's web socket).
        await open(page, "/about");
        await open(page, `${host.url}/about`);
        await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, {
          timeout: 15000,
        });
        host.down = true;
        // In the language of the address, else in the one the person chose.
        const offline = async (path: string, title: string) => {
          await page.goto(`${host.url}${path}`).catch(() => undefined);
          await expect(page.getByRole("heading", { name: title })).toBeVisible();
        };
        await offline("/ky/tours", "Байланыш жок");
        await offline("/en/tours", "No connection");
        await page.evaluate(() => (document.cookie = "tourricon_lang=ky; Path=/"));
        await offline("/organizer/tours", "Байланыш жок");
        await page.evaluate(() => (document.cookie = "tourricon_lang=; Path=/; Max-Age=0"));
        await offline("/tours", "Нет соединения");
        const heading = page.getByRole("heading", { name: "Нет соединения" });
        await expect(heading).toBeVisible();
        await expect(page.getByRole("button", { name: "Повторить" })).toBeVisible();
        // The network is back: the screen brings the page by itself.
        host.down = false;
        await expect(heading).toHaveCount(0);
        await expect(page).toHaveURL(`${host.url}/tours`);
        await expect(page.getByRole("heading", { level: 1 })).toContainText("Туры");
      } finally {
        host.close();
      }
    });

    test("inside the app there is no screen of the site: the app shows its own", async ({
      browser,
    }) => {
      const host = await liveLikeHost();
      const context = await browser.newContext({
        ...device,
        userAgent: `${device.userAgent} TourriconApp/1.2.0 NativeTabs/1`,
      });
      try {
        const page = await context.newPage();
        await page.addInitScript(() => localStorage.setItem("tourricon:sw", "on"));
        await open(page, `${host.url}/about`);
        await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, {
          timeout: 15000,
        });
        host.down = true;
        // The page fails for the web view, as without a worker: the app learns it.
        await expect(page.goto(`${host.url}/tours`)).rejects.toThrow();
        await expect(page.getByRole("heading", { name: "Нет соединения" })).toHaveCount(0);
      } finally {
        await context.close();
        host.close();
      }
    });

    test("installed app: the bar 8px from the edge, no install prompt, app_opened_standalone", async ({
      page,
    }) => {
      await captureAnalytics(page);
      // iOS home-screen apps report navigator.standalone.
      await page.addInitScript(() =>
        Object.defineProperty(navigator, "standalone", { get: () => true, configurable: true }),
      );
      await signIn(page, FRESH.email);
      await open(page, "/?source=pwa");
      await expect(page.locator("html")).toHaveClass(/is-standalone/);
      const box = await barBox(page);
      const viewport = page.viewportSize()!;
      expect(Math.round(viewport.height - box.y - box.height)).toBe(8);
      expect(await page.evaluate(() => getComputedStyle(document.body).paddingBottom)).toBe("84px");
      await expect(page.getByRole("region", { name: /Установите Tourricon/ })).toHaveCount(0);
      expect(await events(page)).toContain("app_opened_standalone");
    });

    test("«Доступно обновление» when the server has a newer build", async ({ page }) => {
      await signIn(page, TRAVELLER.email);
      await open(page, "/");
      // This page «is» build A; the server now sends build B.
      await page.evaluate(() => {
        const link = document.createElement("link");
        link.rel = "modulepreload";
        link.href = "/assets/index-AAAA1111.js";
        document.head.prepend(link);
      });
      await page.route(
        (url) => url.pathname === "/",
        (route) =>
          route.request().resourceType() === "fetch"
            ? route.fulfill({
                contentType: "text/html",
                body: '<html><head><link rel="modulepreload" href="/assets/index-BBBB2222.js"></head></html>',
              })
            : route.continue(),
      );
      await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
      // A Sonner toast at the top of the screen (src/components/app-shell/UpdateToast.tsx).
      const toast = page.locator("[data-sonner-toast]").filter({ hasText: "Доступно обновление" });
      await expect(toast).toBeVisible();
      const box = (await toast.boundingBox())!;
      expect(box.y + box.height).toBeLessThanOrEqual((await barBox(page)).y);
      await Promise.all([
        page.waitForEvent("load"),
        toast.getByRole("button", { name: "Обновить" }).click(),
      ]);
      await expect(toast).toHaveCount(0);
    });

    if (phone === "iPhone 15") {
      test("install prompt (iPhone Safari): three steps; «Не сейчас» hides it for 14 days", async ({
        page,
      }) => {
        await captureAnalytics(page);
        await signIn(page, FRESH.email); // a new account: offered right after signing up
        await open(page, "/");
        const card = page.getByRole("region", { name: /Установите Tourricon на телефон/ });
        await expect(card).toBeVisible();
        await expect(card.getByText("Нажмите «Поделиться»")).toBeVisible();
        await expect(card.getByText("Выберите «На экран „Домой“»")).toBeVisible();
        await expect(card.getByText("Нажмите «Добавить»")).toBeVisible();
        const box = (await card.boundingBox())!;
        expect(box.y + box.height).toBeLessThanOrEqual((await barBox(page)).y);
        expect(await events(page)).toContain("pwa_prompt_shown");

        await card.getByRole("button", { name: "Не сейчас" }).click();
        await expect(card).toHaveCount(0);
        const dismissed = await page.evaluate(() =>
          localStorage.getItem("tourricon:install-dismissed"),
        );
        expect(Date.parse(dismissed!)).toBeGreaterThan(Date.now() - 60_000);
        await page.reload();
        await page.waitForLoadState("networkidle");
        await expect(tabBar(page)).toBeVisible();
        await expect(card).toHaveCount(0);
      });

      test("install prompt: an older account sees it on the 3rd visit, not before", async ({
        browser,
      }) => {
        // A visit is a browser session: new pages in one context share localStorage, not sessionStorage.
        const context = await browser.newContext({ ...device, baseURL: APP_URL });
        const page = await context.newPage();
        await signIn(page, TRAVELLER.email);
        const card = page.getByRole("region", { name: /Установите Tourricon/ });
        await expect(tabBar(page)).toBeVisible();
        await expect(card).toHaveCount(0); // 1st visit
        for (const visit of [2, 3]) {
          const next = await context.newPage();
          await open(next, "/");
          const nextCard = next.getByRole("region", { name: /Установите Tourricon/ });
          if (visit === 2) await expect(nextCard).toHaveCount(0);
          else await expect(nextCard).toBeVisible();
          await next.close();
        }
        await context.close();
      });
    } else {
      test("install prompt (Android Chrome): «Установить» opens the browser's prompt", async ({
        page,
      }) => {
        await captureAnalytics(page);
        await signIn(page, FRESH.email);
        await open(page, "/");
        const card = page.getByRole("region", { name: /Установите Tourricon на телефон/ });
        // Chrome offers installing: the page keeps the event for its own button.
        await expect(card).toHaveCount(0);
        await page.evaluate(() => {
          const e = new Event("beforeinstallprompt", { cancelable: true });
          Object.assign(e, {
            prompt: async () => {
              (window as unknown as { __prompted: boolean }).__prompted = true;
            },
            userChoice: Promise.resolve({ outcome: "accepted" }),
          });
          window.dispatchEvent(e);
        });
        await expect(card).toBeVisible();
        await card.getByRole("button", { name: "Установить" }).click();
        await expect(card).toHaveCount(0);
        expect(
          await page.evaluate(() => (window as unknown as { __prompted?: boolean }).__prompted),
        ).toBe(true);
        const sent = await events(page);
        expect(sent).toContain("pwa_prompt_shown");
        expect(sent).toContain("pwa_prompt_accepted");

        await page.evaluate(() => window.dispatchEvent(new Event("appinstalled")));
        expect(await events(page)).toContain("pwa_installed");
      });
    }
  });
});

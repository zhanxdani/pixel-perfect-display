import { devices, expect, test, type BrowserContext, type Page } from "@playwright/test";
import {
  APP_URL,
  chromiumOnly,
  completeProfileSql,
  mockPushBrowser,
  open,
  pushReceived,
  runPush,
  sendBooking,
  signIn,
  sql,
  type MockPushBrowser,
} from "./support/helpers";

/*
 * Browser notifications in the interface (docs/push.md): «Уведомления на этом
 * устройстве» on the profile page, the offer after the first booking, the
 * service worker's notification and its click; on iPhone outside the home
 * screen — how to add the site there.
 *
 * Chromium from Playwright has no push service of its own (subscribe needs
 * Google's), so PushManager answers with a «browser» of the push service
 * stand-in (support/push-service-mock.mjs): the rest — the permission, the
 * service worker, the database, push-notify, the encryption — is real.
 */

const { defaultBrowserType: _browser, ...IPHONE } = devices["iPhone 15"];
const stamp = Date.now();
const user = (n: number) => ({
  email: `push-ui-${n}-${stamp}@e2e.kg`,
  username: `pushui${n}${stamp % 1e6}`,
});

function makeUser(n: number) {
  const { email, username } = user(n);
  sql(`insert into auth.users (email, encrypted_password, raw_user_meta_data, email_confirmed_at)
       values ('${email}', 'password123', '{"name": "Пуш ${n}"}', now())`);
  completeProfileSql(email, username);
  return email;
}
const uid = (email: string) => sql(`select id from auth.users where email = '${email}'`);
const subscribed = (email: string) =>
  sql(`select count(*) from public.push_subscriptions where user_id = '${uid(email)}'`);

/**
 * The service worker on (development: localStorage), notifications allowed,
 * and PushManager answering with the stand-in's «browser».
 */
async function withPush(context: BrowserContext, page: Page, browser: MockPushBrowser) {
  await context.grantPermissions(["notifications"], { origin: APP_URL });
  await page.addInitScript((m) => {
    localStorage.setItem("tourricon:sw", "on");
    const sub = () => ({
      endpoint: m.endpoint,
      expirationTime: null,
      options: { userVisibleOnly: true },
      getKey: () => null,
      toJSON: () => ({
        endpoint: m.endpoint,
        expirationTime: null,
        keys: { p256dh: m.p256dh, auth: m.auth },
      }),
      unsubscribe: async () => {
        localStorage.removeItem("e2e:push-subscribed");
        return true;
      },
    });
    PushManager.prototype.subscribe = async function () {
      localStorage.setItem("e2e:push-subscribed", "1");
      return sub() as unknown as PushSubscription;
    };
    PushManager.prototype.getSubscription = async function () {
      return (localStorage.getItem("e2e:push-subscribed")
        ? sub()
        : null) as unknown as PushSubscription;
    };
  }, browser);
}

test.describe.configure({ mode: "serial" });

test.beforeAll(() => {
  sql(`update public.site_flags set audience = 'all' where key = 'web_push'`);
  // The stand-in's address is not a push service of the list (docs/push.md, «База»).
  sql(`update public.push_settings set allowed_hosts = array_append(allowed_hosts, '127.0.0.1')
       where not '127.0.0.1' = any (allowed_hosts)`);
});

test.afterAll(() => {
  sql(`update public.site_flags set audience = 'off', percent = null where key = 'web_push'`);
  sql(`update public.push_settings set allowed_hosts = array_remove(allowed_hosts, '127.0.0.1')`);
  sql(`delete from auth.users where email like 'push-ui-%-${stamp}@e2e.kg'`);
});

test("1) the profile: switch on in this browser, the categories, «Проверить», the notification and its click", async ({
  context,
  page,
}) => {
  chromiumOnly(page, "grants the notifications permission and delivers a push through CDP");
  const email = makeUser(1);
  const browser = await mockPushBrowser();
  await withPush(context, page, browser);
  await signIn(page, email);
  await open(page, "/account/profile#push");

  const section = page.locator("#push");
  await expect(
    section.getByRole("heading", { name: "Уведомления на этом устройстве" }),
  ).toBeVisible();
  const device = section.getByTestId("push-this-device");
  await expect(device).toHaveAttribute("aria-checked", "false");
  await device.click();
  await expect(page.getByText("Уведомления включены").first()).toBeVisible();
  await expect(device).toHaveAttribute("aria-checked", "true");
  expect(
    sql(`select lang || '|' || (user_agent like '%Chrome%')::text from public.push_subscriptions
              where endpoint = '${browser.endpoint}' and user_id = '${uid(email)}'`),
  ).toBe("ru|true");

  // The categories belong to the account.
  await section.getByTestId("push-chat").click();
  await expect(section.getByTestId("push-chat")).toHaveAttribute("aria-checked", "false");
  expect(
    sql(`select push_bookings::text || push_chat::text || push_trips::text from public.profiles
              where id = '${uid(email)}'`),
  ).toBe("truefalsetrue");

  // «Проверить»: push-notify sends it to this «browser».
  await section.getByRole("button", { name: "Проверить" }).click();
  await expect(page.getByText("Отправили проверочное уведомление")).toBeVisible();
  await expect
    .poll(async () => (await runPush(), (await pushReceived(browser)).length))
    .toBeGreaterThan(0);
  const [got] = await pushReceived(browser);
  expect(got!.payload).toMatchObject({ title: "Уведомления включены", path: "/account/settings" });

  // The service worker shows what came and opens its page on a click.
  const cdp = await context.newCDPSession(page);
  const registrations: { registrationId: string; scopeURL: string }[] = [];
  cdp.on("ServiceWorker.workerRegistrationUpdated", (e) => registrations.push(...e.registrations));
  await cdp.send("ServiceWorker.enable");
  await expect.poll(() => registrations.length).toBeGreaterThan(0);
  await cdp.send("ServiceWorker.deliverPushMessage", {
    origin: new URL(APP_URL).origin,
    registrationId: registrations[0]!.registrationId,
    data: JSON.stringify(got!.payload),
  });
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const reg = await navigator.serviceWorker.getRegistration("/");
        const [n] = (await reg?.getNotifications()) ?? [];
        return n ? { title: n.title, body: n.body, data: n.data as unknown } : null;
      }),
    )
    .toEqual({
      title: got!.payload!.title,
      body: got!.payload!.body,
      data: { path: "/account/settings" },
    });

  const [worker] = context.serviceWorkers();
  await worker!.evaluate(async () => {
    const sw = self as unknown as ServiceWorkerGlobalScope;
    const [notification] = await sw.registration.getNotifications();
    sw.dispatchEvent(new NotificationEvent("notificationclick", { notification: notification! }));
  });
  await expect(page).toHaveURL(/\/account\/settings$/);
  await expect(page.getByRole("link", { name: /Уведомления на этом устройстве/ })).toContainText(
    "Включены",
  );

  // Switching off: the row is gone, the browser unsubscribed.
  await open(page, "/account/profile#push");
  await page.locator("#push").getByTestId("push-this-device").click();
  await expect(page.getByText("Уведомления на этом устройстве выключены")).toBeVisible();
  expect(subscribed(email)).toBe("0");
});

test("2) the offer: once, after the first booking; signing out forgets this browser", async ({
  context,
  page,
}) => {
  chromiumOnly(page, "grants the notifications permission");
  const email = makeUser(2);
  const browser = await mockPushBrowser();
  await withPush(context, page, browser);
  await signIn(page, email);

  // Entering the site offers nothing.
  await open(page, "/tours");
  await expect(page.getByTestId("push-offer")).toHaveCount(0);

  const tours = sql(`select string_agg(slug, ',' order by created_at) from (
      select slug, created_at from public.tours where status = 'published' and not is_demo
      order by created_at limit 2) t`).split(",");
  await open(page, `/tours/${tours[0]}`);
  await sendBooking(page, { name: "Пуш Два", phone: "+996555000002" });
  const offer = page.getByTestId("push-offer");
  await expect(offer.getByText("Сообщить, когда организатор ответит?")).toBeVisible();
  await offer.getByRole("button", { name: "Включить уведомления" }).click();
  await expect(offer.getByText("Уведомления включены")).toBeVisible();
  expect(subscribed(email)).toBe("1");

  // The next booking: not again.
  await page.keyboard.press("Escape");
  await open(page, `/tours/${tours[1]}`);
  await sendBooking(page, { name: "Пуш Два", phone: "+996555000002" });
  await expect(page.getByTestId("push-offer")).toHaveCount(0);

  // «Выйти»: this browser no longer notifies the account.
  await page.keyboard.press("Escape");
  await open(page, "/account/settings");
  await page.getByRole("button", { name: "Выйти" }).click();
  await expect.poll(() => subscribed(email)).toBe("0");
});

test.describe("iPhone, Safari, not on the home screen", () => {
  test.use(IPHONE);

  test("3) the profile says how to add the site to the home screen, and has no switch", async ({
    page,
  }) => {
    const email = makeUser(3);
    await signIn(page, email);
    await open(page, "/account/profile#push");
    const section = page.locator("#push");
    await expect(section.getByText(/добавлен на экран «Домой»/)).toBeVisible();
    await expect(section.getByTestId("push-ios-steps")).toBeVisible();
    await expect(section.getByTestId("push-this-device")).toHaveCount(0);
  });
});

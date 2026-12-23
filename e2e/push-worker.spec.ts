import { expect, test } from "@playwright/test";
import {
  APP_URL,
  chromiumOnly,
  mockPushBrowser,
  newTraveller,
  open,
  signIn,
  sql,
  withMockPush,
} from "./support/helpers";

/*
 * The service worker of browser notifications (public/sw.js, docs/push.md,
 * «Сервис-воркер»): a push delivered through CDP is shown with the page only in
 * its data, another site's address becomes the home page, a click opens the
 * page. The rest of the interface: push-subscribe.spec.ts.
 *
 * The full Chromium: the headless shell Playwright runs by default shows no
 * notifications at all (`npx playwright install chromium` installs both).
 */
test.use({ channel: "chromium" });

const stamp = Date.now();

test.afterAll(() => {
  sql(`delete from auth.users where email = 'push-sw-${stamp}@e2e.kg'`);
});

test("shows what came, only the page in its data, and opens that page on a click", async ({
  context,
  page,
}) => {
  chromiumOnly(page, "delivers a push through CDP");
  const email = newTraveller(`push-sw-${stamp}@e2e.kg`, `pushsw${stamp % 1e6}`, "Пуш");
  await withMockPush(context, page, await mockPushBrowser());
  await signIn(page, email);
  await open(page, "/account/profile");

  const cdp = await context.newCDPSession(page);
  const registrations: { registrationId: string; scopeURL: string }[] = [];
  cdp.on("ServiceWorker.workerRegistrationUpdated", (e) => registrations.push(...e.registrations));
  await cdp.send("ServiceWorker.enable");
  await expect.poll(() => registrations.length).toBeGreaterThan(0);
  // Chromium drops a notification whose list is read while it is still being
  // shown: it is stored already, not on the screen yet, and counts as closed.
  // So the list is read only after the worker's showNotification has finished.
  const [worker] = context.serviceWorkers();
  await worker!.evaluate(() => {
    const sw = self as unknown as ServiceWorkerGlobalScope & { shownTags: string[] };
    const show = sw.registration.showNotification.bind(sw.registration);
    sw.shownTags = [];
    sw.registration.showNotification = async (title, options) => {
      await show(title, options);
      sw.shownTags.push(options?.tag ?? "");
    };
  });
  const deliver = async (payload: Record<string, unknown> & { tag: string }) => {
    await cdp.send("ServiceWorker.deliverPushMessage", {
      origin: new URL(APP_URL).origin,
      registrationId: registrations[0]!.registrationId,
      data: JSON.stringify(payload),
    });
    await expect
      .poll(() => worker!.evaluate(() => (self as unknown as { shownTags: string[] }).shownTags))
      .toContain(payload.tag);
  };
  const shown = () =>
    page.evaluate(async () => {
      const reg = await navigator.serviceWorker.getRegistration("/");
      return ((await reg?.getNotifications()) ?? []).map((n) => ({
        title: n.title,
        body: n.body,
        tag: n.tag,
        data: n.data as unknown,
      }));
    });

  // Another site's address in the payload: the home page instead.
  await deliver({ title: "Чужой", body: "x", path: "//evil.example/", tag: "x" });
  await expect
    .poll(shown)
    .toContainEqual({ title: "Чужой", body: "x", tag: "x", data: { path: "/" } });

  await deliver({
    title: "Заявка подтверждена",
    body: "Алтын Тоо подтвердил вашу заявку.",
    path: "/account/settings",
    tag: "booking_accepted:1",
    secret: "not kept",
  });
  await expect.poll(shown).toContainEqual({
    title: "Заявка подтверждена",
    body: "Алтын Тоо подтвердил вашу заявку.",
    tag: "booking_accepted:1",
    data: { path: "/account/settings" },
  });

  await worker!.evaluate(async () => {
    const sw = self as unknown as ServiceWorkerGlobalScope;
    const notification = (await sw.registration.getNotifications()).find(
      (n) => n.tag === "booking_accepted:1",
    );
    sw.dispatchEvent(new NotificationEvent("notificationclick", { notification: notification! }));
  });
  await expect(page).toHaveURL(/\/account\/settings$/);
});

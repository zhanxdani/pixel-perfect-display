import { expect, test } from "@playwright/test";
import { createDraftTour, open, signIn, signOut, sql } from "./support/helpers";

// «Погода и сезон» (docs/weather.md), behind the flag weather_widget: an admin
// gives a place its coordinates in «Справочники» → «Локации» (the filter «Без
// координат»); the tour page shows the forecast for a departure within 9 days
// (the stand-in of MET in support/transitpay-mock.mjs: day d from today is
// +d…+(11 + d)°, rain), else the weather now at the place; the 12 months of
// the best season; the credit «Погода: MET Norway». A tour whose places have
// no coordinates shows the season only. The organizer ticks «Лучший сезон» in
// the editor. /api/weather/loc/<unknown> is 404.

test.describe.configure({ mode: "serial" });

const HIKE = { id: "e5000000-0000-0000-0000-000000000001", slug: "ala-archa-hike" };
const BURANA = { id: "e5000000-0000-0000-0000-000000000007", slug: "burana-day" };
const ALA_ARCHA = "e2000000-0000-0000-0000-000000000001";
const BURANA_PLACE = "e2000000-0000-0000-0000-000000000005";

/** yyyy-MM-dd, `n` days after today in Bishkek. */
const day = (n: number) => sql(`select ((now() at time zone 'Asia/Bishkek')::date + ${n})::text`);
/** The month (1–12) in Bishkek now. */
const thisMonth = () => Number(sql(`select extract(month from now() at time zone 'Asia/Bishkek')`));

const setFlag = (audience: "off" | "all") =>
  sql(`update public.site_flags set audience = '${audience}' where key = 'weather_widget'`);
const setPoint = () =>
  sql(
    `update public.locations set lat = 42.56, lng = 74.48, altitude = 2150 where id = '${ALA_ARCHA}'`,
  );
let departure: string | null = null;
const setDeparture = (inDays: number) => {
  if (departure) sql(`delete from public.tour_departures where id = '${departure}'`);
  departure = sql(`insert into public.tour_departures (tour_id, starts_on, seats)
    values ('${HIKE.id}', '${day(inDays)}', 5) returning id`);
};

test.beforeAll(() => {
  setFlag("all");
  sql(`update public.locations set lat = null, lng = null, altitude = null
       where id in ('${ALA_ARCHA}', '${BURANA_PLACE}')`);
});

test.afterAll(() => {
  setFlag("off");
  if (departure) sql(`delete from public.tour_departures where id = '${departure}'`);
  sql(
    `update public.locations set lat = null, lng = null, altitude = null where id = '${ALA_ARCHA}'`,
  );
  sql(`update public.tours set season_months = null where id in ('${HIKE.id}', '${BURANA.id}')`);
});

test("the admin gives a place its coordinates; «Без координат» finds the rest", async ({
  page,
}) => {
  await signIn(page, "admin@e2e.kg");
  await open(page, "/admin/references?tab=locations");
  const row = page.getByRole("row").filter({ hasText: "Ала-Арча" });
  await expect(row.getByTestId("location-point")).toHaveText("нет");

  await page.getByLabel("Без координат").check();
  await expect(page).toHaveURL(/nopoint=/);
  await expect(row).toBeVisible();

  await row.getByRole("button", { name: "Изменить" }).click();
  const dialog = page.getByRole("dialog");
  // Out of range: the form says so and saves nothing.
  await dialog.getByLabel("Широта").fill("95");
  await dialog.getByLabel("Долгота").fill("74.48");
  await dialog.getByRole("button", { name: "Сохранить" }).click();
  await expect(dialog).toContainText("Проверьте координаты");
  expect(sql(`select lat is null from public.locations where id = '${ALA_ARCHA}'`)).toBe("t");

  // «42.56, 74.48» copied from a map goes into both fields.
  await dialog.getByLabel("Широта").fill("42.56, 74.48");
  await expect(dialog.getByLabel("Широта")).toHaveValue("42.56");
  await expect(dialog.getByLabel("Долгота")).toHaveValue("74.48");
  await expect(dialog).toContainText("Широта и долгота вставлены");
  await dialog.getByLabel("Высота, м").fill("2150");
  await dialog.getByRole("button", { name: "Сохранить" }).click();
  await expect(dialog).toBeHidden();
  expect(
    sql(
      `select concat_ws(' ', lat, lng, altitude) from public.locations where id = '${ALA_ARCHA}'`,
    ),
  ).toBe("42.56000 74.48000 2150");
  expect(
    sql(`select count(*) from public.admin_audit_log
         where action = 'location.update' and entity_id = '${ALA_ARCHA}'`),
  ).not.toBe("0");

  // With coordinates it leaves the filter; without it, it shows them.
  await expect(page.getByRole("row").filter({ hasText: "Ала-Арча" })).toHaveCount(0);
  await page.getByLabel("Без координат").uncheck();
  await expect(row.getByTestId("location-point")).toHaveText("42.56, 74.48 · 2150 м");
  await signOut(page);
});

test("a departure within 9 days: the forecast for its date, the season, the credit", async ({
  page,
}) => {
  setPoint();
  setDeparture(4);
  await open(page, `/tours/${HIKE.slug}`);
  const widget = page.getByTestId("tour-weather");
  await expect(widget).toBeVisible();
  const date = new Intl.DateTimeFormat("ru-RU", {
    day: "numeric",
    month: "long",
    timeZone: "Asia/Bishkek",
  }).format(new Date(`${day(4)}T12:00:00+06:00`));
  await expect(widget.getByTestId("tour-weather-heading")).toHaveText(`Погода на ${date}`);
  await expect(widget.getByTestId("tour-weather-value")).toHaveText("+4…+15° · дождь");
  await expect(widget.getByTestId("tour-weather-later")).toHaveCount(0);
  await expect(widget.getByTestId("tour-weather-credit")).toHaveText("Погода: MET Norway");

  // «Походы»: June to September by default, this month marked.
  await expect(widget).toContainText("Лучший сезон для такого тура");
  const strip = widget.getByTestId("tour-season");
  await expect(strip.locator("li")).toHaveCount(12);
  await expect(strip.locator('li[data-season="true"]')).toHaveCount(4);
  for (const m of [6, 7, 8, 9])
    await expect(strip.locator(`li[data-month="${m}"]`)).toHaveAttribute("data-season", "true");
  await expect(strip.locator('li[aria-current="date"]')).toHaveAttribute(
    "data-month",
    String(thisMonth()),
  );
});

test("a departure further away: the weather now and when the forecast comes", async ({ page }) => {
  setPoint();
  setDeparture(20);
  await open(page, `/tours/${HIKE.slug}`);
  const widget = page.getByTestId("tour-weather");
  await expect(widget.getByTestId("tour-weather-heading")).toHaveText("Сейчас в Ала-Арча");
  await expect(widget.getByTestId("tour-weather-value")).toHaveText("+7° · переменная облачность");
  await expect(widget.getByTestId("tour-weather-later")).toHaveText(
    "Прогноз появится за 9 дней до выезда",
  );
  await expect(widget.getByTestId("tour-weather-credit")).toBeVisible();
});

test("in English: the forecast and the months", async ({ page }) => {
  setPoint();
  setDeparture(4);
  await open(page, `/en/tours/${HIKE.slug}`);
  const widget = page.getByTestId("tour-weather");
  await expect(widget.getByRole("heading", { name: "Weather and season" })).toBeVisible();
  await expect(widget.getByTestId("tour-weather-heading")).toHaveText(/^Weather on /);
  await expect(widget.getByTestId("tour-weather-value")).toHaveText("+4…+15° · rain");
  await expect(widget).toContainText("Best season for this kind of tour");
  await expect(widget.getByTestId("tour-season")).toContainText("Jun");
});

test("a tour without coordinates: the season only, the organizer's own months", async ({
  page,
}) => {
  sql(`update public.tours set season_months = '{4,5,9,10}' where id = '${BURANA.id}'`);
  await open(page, `/tours/${BURANA.slug}`);
  const widget = page.getByTestId("tour-weather");
  await expect(widget).toBeVisible();
  await expect(widget).toContainText("Лучший сезон");
  await expect(widget).not.toContainText("для такого тура");
  await expect(widget.getByTestId("tour-weather-now")).toHaveCount(0);
  await expect(widget.getByTestId("tour-weather-credit")).toHaveCount(0);
  const strip = widget.getByTestId("tour-season");
  await expect(strip.locator('li[data-season="true"]')).toHaveCount(4);
  for (const m of [4, 5, 9, 10])
    await expect(strip.locator(`li[data-month="${m}"]`)).toHaveAttribute("data-season", "true");
});

test("/api/weather/loc: the days of a place, 404 for an unknown one", async ({ request }) => {
  setPoint();
  const ok = await request.get(`/api/weather/loc/${ALA_ARCHA}`);
  expect(ok.status()).toBe(200);
  const body = (await ok.json()) as {
    temp: number;
    kind: string;
    days: { date: string; min: number; max: number; kind: string }[];
  };
  expect(body.temp).toBe(7);
  expect(body.kind).toBe("partly");
  expect(body.days).toHaveLength(9);
  expect(body.days[0]!.date).toBe(day(0));
  expect(body.days.find((d) => d.date === day(4))).toEqual({
    date: day(4),
    min: 4,
    max: 15,
    kind: "rain",
  });

  for (const path of [
    "/api/weather/loc/00000000-0000-4000-8000-000000000000",
    "/api/weather/loc/atlantis",
    `/api/weather/loc/${BURANA_PLACE}`, // a place without coordinates
  ])
    expect((await request.get(path)).status(), path).toBe(404);
  // The ram's places keep their own address.
  expect((await request.get("/api/weather/sonkul")).status()).toBe(200);
});

test("the flag off: no widget", async ({ page }) => {
  setFlag("off");
  try {
    await open(page, `/tours/${HIKE.slug}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByTestId("tour-weather")).toHaveCount(0);
  } finally {
    setFlag("all");
  }
});

test("the organizer ticks «Лучший сезон» in the editor", async ({ page }) => {
  // «Расскажите о себе» first otherwise: a complete profile, the nickname kept if set.
  sql(`update public.profiles set first_name = coalesce(first_name, 'Айбек'),
         last_name = coalesce(last_name, 'Тестов'), username = coalesce(username, 'weather_altyn'),
         avatar_url = coalesce(avatar_url, '/demo/kyrgyzstan.jpg')
       where id = (select id from auth.users where email = 'altyn@e2e.kg')`);
  await signIn(page, "altyn@e2e.kg");
  await open(page, "/organizer/tours/new");
  const id = await createDraftTour(page, {
    title: "Сезонный тур на Сон-Куль",
    price: "9000",
    onMain: async () => {
      const picker = page.getByTestId("season-picker");
      // No kind yet: the country's main season is the default.
      await expect(picker).toContainText("сезон по виду тура: май–сен");
      await picker.getByRole("button", { name: "июль" }).click();
      await picker.getByRole("button", { name: "август" }).click();
      await picker.getByRole("button", { name: "июнь" }).click();
      await expect(picker.getByRole("button", { name: "июль" })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await expect(picker).toContainText("Выбрано месяцев: 3 · июн–авг");
    },
  });
  try {
    await expect
      .poll(() => sql(`select season_months from public.tours where id = '${id}'`), {
        timeout: 10_000,
      })
      .toBe("{6,7,8}");

    // Cleared: the tour saves itself and keeps no season of its own.
    await open(page, `/organizer/tours/${id}/edit?step=main`);
    const picker = page.getByTestId("season-picker");
    await expect(picker.getByRole("button", { name: "август" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await picker.getByRole("button", { name: "Сбросить" }).click();
    await expect
      .poll(() => sql(`select season_months is null from public.tours where id = '${id}'`), {
        timeout: 10_000,
      })
      .toBe("t");
  } finally {
    sql(`delete from public.tours where id = '${id}'`);
  }
});

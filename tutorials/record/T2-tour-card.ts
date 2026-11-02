/*
 * T2 — «Как посмотреть подробности тура» (tutorials/README.md). A guest on a
 * phone: the catalog card (swipe its photos, tap it), the gallery and the
 * lightbox, the facts and the price, the day-by-day program and the lists,
 * the reviews, the organizer and the similar tours.
 *
 * Steps (captions.ts, T2):
 *   1 card      — «Нажмите на карточку тура»
 *   2 gallery   — «Галерея»
 *   3 facts     — «Главное — сразу видно»  (zoom on the facts block)
 *   4 program   — «Программа по дням»
 *   5 reviews   — «Отзывы и организатор»
 */
import { APP_URL, Recorder } from "./lib.ts";

const SLUG = process.env["TUTORIALS_TOUR_SLUG"] ?? "issyk-kul-circle-5-days";

export async function recordT2() {
  const rec = new Recorder("T2-TourCard");
  await rec.start(["/tours", `/tours/${SLUG}`]);
  const page = rec.page;

  // ---- 1. The catalog card.
  await page.goto(`${APP_URL}/tours`, { waitUntil: "networkidle" });
  await rec.wait(900);
  await rec.step(1, "card");
  const card = page.locator(`a[href="/tours/${SLUG}"]`).first();
  await card.waitFor({ state: "attached" });
  await rec.scrollTo(card, 900);
  await rec.wait(700);
  // The card's photos swipe without leaving the list.
  // The visible slide moves on each swipe: the n-th swipe starts on the n-th photo.
  await rec.swipe(card.locator("img").nth(0), "left", "card photos");
  await rec.wait(400);
  await rec.swipe(card.locator("img").nth(1), "left", "card photos");
  await rec.wait(600);
  await rec.tap(card.getByRole("heading").first(), "card", { after: 1400 });
  await page.waitForURL(`**/tours/${SLUG}`);
  await page.waitForLoadState("networkidle");
  await rec.wait(900);

  // ---- 2. The gallery and the lightbox.
  await rec.step(2, "gallery");
  const firstPhoto = page.getByRole("button", { name: "Фото 1" }).first();
  await rec.swipe(firstPhoto, "left", "gallery");
  await rec.wait(400);
  await rec.tap(page.getByRole("button", { name: "Фото 2" }).first(), "open lightbox", { after: 1100 });
  const dialog = page.getByRole("dialog");
  await rec.tap(dialog.getByRole("button", { name: "Вперёд" }), "next photo", { after: 1000 });
  await rec.tap(dialog.getByRole("button", { name: "Вперёд" }), "next photo", { after: 1000 });
  await rec.tap(dialog.getByRole("button", { name: "Закрыть" }), "close lightbox", { after: 900 });

  // ---- 3. The facts and the price.
  const facts = page.locator("dl").first();
  await rec.step(3, "facts");
  await rec.scrollTo(facts, 700);
  await rec.wait(300);
  await rec.focus("facts", facts);
  await rec.wait(2600);

  // ---- 4. The program and the lists.
  const program = page.getByRole("heading", { name: "Программа", exact: true });
  await rec.step(4, "program");
  await rec.scrollTo(program, 800);
  await rec.wait(900);
  await rec.scroll(420, 1100);
  await rec.wait(500);
  await rec.scroll(420, 1100);
  await rec.wait(400);
  const included = page.getByRole("heading", { name: "Включено", exact: true });
  await rec.scrollTo(included, 800);
  await rec.wait(1600);

  // ---- 5. The reviews, the organizer, the similar tours.
  const reviews = page.getByRole("heading", { name: "Отзывы", exact: true });
  await rec.step(5, "reviews");
  await rec.scrollTo(reviews, 900);
  await rec.wait(1800);
  await rec.scroll(380, 1000);
  await rec.wait(900);
  const similar = page.getByRole("heading", { name: "Похожие туры", exact: true });
  if (await similar.count()) {
    await rec.scrollTo(similar, 900);
    await rec.wait(1600);
  } else {
    await rec.scroll(400, 1000);
    await rec.wait(1200);
  }

  return rec.finish();
}

#!/usr/bin/env node
// Lesson 9 — «Язык сайта и валюта цен» (docs/tutorials-videos-plan.md, «Промпт 9»).
// A guest with a phone in the catalogue: the globe in the header changes the
// language of the site and the currency the prices are shown in.
//
//   node scripts/tutorials/language-currency.mjs   →   tutorial-videos/09-language-currency/
import { tutorial } from "./lib.mjs";

await tutorial({
  number: 9,
  slug: "language-currency",
  audience: "tourist",
  title: {
    ru: "Язык сайта и валюта цен",
    en: "Site language and price currency",
    ky: "Сайттын тили жана баалардын валютасы",
  },
  description: {
    ru: "Нажмите на глобус в шапке сайта: в блоке «Язык» выберите русский, английский или кыргызский, в блоке «Валюта» — в чём показывать цены. Цены в валюте примерные, по курсу Нацбанка КР; оплата — в сомах.",
    en: "Tap the globe in the header: under “Language” choose Russian, English or Kyrgyz, and under “Currency” choose what prices are shown in. Prices in a currency are approximate, at the National Bank of the Kyrgyz Republic's rate; you pay in som.",
    ky: "Сайттын башындагы глобусту басыңыз: «Тил» бөлүгүнөн орус, англис же кыргыз тилин, «Валюта» бөлүгүнөн баалар кайсы валютада көрсөтүлөрүн тандаңыз. Валютадагы баалар болжолдуу, КР Улуттук банкынын курсу боюнча; төлөм — сом менен.",
  },
  user: null,
  start: "/tours",
  async record(t) {
    const globe = t.page.getByTestId("lang-currency");
    const menu = t.page.getByRole("menu");

    t.scene("Каталог. Глобус «RU · сом» → «Язык» → English: сайт по-английски");
    await t.pause(400);
    await t.caption("Сайт есть на русском,\nанглийском и кыргызском");
    await t.pause(800);
    await t.tap(globe, { pause: 1300 });
    await t.tap(menu.locator('a[hreflang="en"]'), { pause: 1100 });
    await t.scrollBy(260, { pause: 1000 });

    t.scene("Глобус → «Русский»: сайт снова по-русски");
    await t.caption("Вернуть русский — там же,\nв меню с глобусом");
    await t.tap(globe, { pause: 1100 });
    await t.tap(menu.locator('a[hreflang="ru"]'), { pause: 1100 });

    t.scene("Глобус → «Валюта» → «Доллар США»: цены «≈ … $»");
    await t.caption("В том же меню — валюта цен");
    await t.tap(globe, { pause: 1300 });
    await t.tap(t.page.getByTestId("currency-USD"), { pause: 700 });
    await t.caption("Цены примерные, по курсу\nНацбанка. Платите в сомах");
    // The prices of the first cards — above the caption, not under it.
    await t.scrollBy(230, { pause: 1400 });
    await t.poster();
    await t.scrollBy(420, { pause: 1500 });
  },
});

# Превью ссылки в мессенджерах

Когда ссылку `tourricon.com` отправляют в Instagram, Telegram, WhatsApp или Facebook, мессенджер показывает карточку: картинку, заголовок и описание. Их берут из тегов Open Graph (`og:image`, `og:title`, `og:description`) и Twitter card на главной. Админ меняет их в **Админ-панель → «Превью ссылки»** (`/admin/share`), чтобы ставить туда новый оффер.

![Раздел «Превью ссылки»](images/share-preview-admin.png)

## Что можно менять

- **Картинка.** Любое фото или баннер JPG, PNG или WebP до 15 МБ. Админка в браузере обрезает его по центру до 1200×630 и сохраняет как JPEG (WebP показывают не все мессенджеры) в `site-media/share/{uuid}.jpg`. У каждой загрузки свой адрес, поэтому мессенджер не может взять старую картинку по старому адресу. «Вернуть картинку сайта» — снова фото гор (`src/assets/hero-kyrgyzstan.jpg`).
- **Заголовок** (до 100 символов) и **описание** (до 300) для `/`, `/en` и `/ky`. Пустое поле — текст сайта: `seo.pages.home` в словаре языка.
- **Описание картинки** (`og:image:alt`) для незрячих.

Меняется только превью. `<title>` и `meta description` главной — то, что показывает Google, — остаются текстами сайта, поэтому оффер не сбивает поиск.

Пока ничего не сохранено (или миграция ещё не применена), главная отдаёт превью сайта, как раньше.

## Почему мессенджер показывает старое превью

Мессенджеры запоминают превью ссылки на дни. Сохранение в админке меняет HTML главной сразу (кэш сервера — до минуты, `src/lib/serverCache.ts`), но уже отправленные ссылки и кэш мессенджеров это не трогает.

- **Свежая ссылка.** Админка показывает адрес вида `https://tourricon.com/?p=tp9ud1`. Это та же главная (canonical остаётся `tourricon.com/`), но мессенджер её ещё не видел и прочитает превью заново. Параметр меняется при каждом сохранении (время сохранения в base36). Работает для Telegram и WhatsApp.
- **Instagram и Facebook** читают превью через сервер Meta и держатся за `og:url` главной: откройте [Sharing Debugger](https://developers.facebook.com/tools/debug/?q=https%3A%2F%2Ftourricon.com%2F) и нажмите «Scrape Again».
- **Telegram:** отправьте ссылку боту [@WebpageBot](https://t.me/WebpageBot), он обновит превью для всех.
- **WhatsApp** кэш сбросить нельзя, только свежая ссылка.

## База

Миграция `supabase/migrations/20261129160000_cc_share_preview.sql`:

- `share_preview` — одна строка (`id = true`): `image_url`, `image_alt_ru/en/ky`, `title_ru/en/ky`, `description_ru/en/ky`, `updated_at`. Читают все (head главной рендерит анонимный сервер), пишет только `admin_save_share_preview(p_data jsonb)`.
- `admin_save_share_preview` — только админ (`assert_admin`). Пустые тексты становятся `null`. Картинка — `null` или файл `site-media/share/…`; другой адрес — ошибка `invalid_data`. Каждое сохранение пишется в журнал как `share_preview.update` со старой и новой версией. Возвращает сохранённую строку.

Миграции применяются вручную (`docs/deploy.md`, «База»). До этого раздел админки показывает ошибку загрузки, а сайт работает с превью по умолчанию.

## Код

- `src/lib/sharePreview.ts` — чтение для загрузчика главной (`loadSharePreview`: кэш сервера, 1,5 с на ответ, в браузере ничего не читает), теги для `staticHead` (`shareHeadOptions`), форма админки, обрезка и загрузка картинки, свежая ссылка.
- `src/lib/seo.ts` — `seo({ share })`: свои `og:title`/`og:description`/`twitter:*` при неизменных `<title>` и `description`.
- `src/routes/index.tsx`, `en.index.tsx`, `ky.index.tsx` — загрузчик читает превью вместе с главной.
- `src/components/admin/SharePreviewEditor.tsx`, `src/routes/admin.share.tsx` — редактор с карточкой «как в чате».

## Тесты

- `supabase/tests/cc_share_preview_test.sql` — права, сохранение, журнал, проверки.
- `e2e/share-preview.spec.ts` — админ загружает картинку и пишет оффер, HTML главной на ru/en отдаёт новые `og:*`, `<title>` прежний; не-админ не может сохранить.

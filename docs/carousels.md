# Карусели: слой данных

Всё, что нужно интерфейсу каруселей: карточка тура одной формы, лента главной страницы, похожие туры, размеры изображений и аналитика. Интерфейс строит Lovable. Здесь описано, что вызывать и что придёт в ответ.

| Что            | Где                                                                                                                                                                      |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Миграция       | `drizzle/migrations/0000_cc_carousels_data_layer.sql` — защищённая cc-миграция (копия Lovable исходной `supabase/migrations/20261005120000_cc_carousels_data_layer.sql`) |
| SQL-тесты      | `supabase/tests/cc_carousels_test.sql`                                                                                                                                   |
| E2E            | `e2e/carousels.spec.ts`                                                                                                                                                  |
| Типы           | `src/types/carousels.ts`                                                                                                                                                 |
| Данные (хуки)  | `src/lib/carousels.ts`, `useCatalogTours()` в `src/lib/tours.ts`                                                                                                         |
| «Смотреть все» | `src/lib/catalog.ts`                                                                                                                                                     |
| Изображения    | `src/lib/images.ts`                                                                                                                                                      |
| Аналитика      | `src/lib/analytics.ts`                                                                                                                                                   |

Lovable теперь хранит новые миграции в `drizzle/migrations` (drizzle-kit), и `cc_` в имени копии сохранилось. Её функции не менять.

## Карточка тура — одна форма везде

Форма — тип `public.tour_card`. Собирает её только функция `get_tour_cards()`. Каталог, лента главной и похожие туры получают одни и те же поля.

**Поля карточки** (`TourCardData` в `src/types/carousels.ts`):

| Поле                                       | Тип                         | Что это                                                                            |
| ------------------------------------------ | --------------------------- | ---------------------------------------------------------------------------------- |
| `id`, `slug`, `title`                      | text/uuid                   |                                                                                    |
| `region_name`                              | text \| null                | регион, в котором больше всего локаций тура (при равенстве — по алфавиту)          |
| `duration_hours`                           | int \| null                 |                                                                                    |
| `max_participants`                         | int \| null                 |                                                                                    |
| `format`                                   | `"group"` \| `"individual"` |                                                                                    |
| `price_kgs`                                | int                         |                                                                                    |
| `average_rating`                           | number                      | `0`, пока нет отзывов                                                              |
| `total_reviews`                            | int                         |                                                                                    |
| `is_promoted`                              | boolean                     | `true` только пока продвижение действует: `is_promoted` и `promoted_until > now()` |
| `organizer_display_name`, `organizer_slug` | text                        |                                                                                    |
| `organizer_logo_url`                       | text \| null                |                                                                                    |
| `organizer_average_rating`                 | number                      |                                                                                    |
| `photos`                                   | text[]                      | сначала обложка, затем по `sort_order`, не больше 5; может быть пустым             |

`get_tour_cards()` и `get_similar_tours()` возвращают ещё несколько полей для поиска и фильтров каталога (`TourCardRow`): `short_description`, `published_at`, `organizer_id`, `region_ids`, `location_names`, `category_ids`. В ленте главной их нет.

**Кто попадает в карточки** — то же, что видит гость по правилу RLS `tours public read`: статус `published`, `deleted_at is null`, аккаунт организатора не заблокирован. Черновики, скрытые и удалённые туры не попадают никогда, в том числе собственные черновики организатора. Контактов (телефон, WhatsApp, Telegram, email) в карточке нет.

**Почему функция, а не представление.** Представление пришлось бы делать `security_invoker`: представление с правами владельца обходит RLS, и линтер Supabase помечает его как ошибку. Но у `security_invoker`-представления RLS таблиц `tour_media`, `tour_locations` и `tour_categories` перепроверяет видимость тура для каждой присоединённой строки. На 2000 турах каталог через такое представление работал около 480 мс против 250 мс у прежнего запроса.

Поэтому `get_tour_cards` — функция `security definer`:

- правила видимости в ней записаны явно и совпадают с RLS;
- фото, локации и категории собираются агрегатами сразу для всех туров;
- результат по-прежнему можно фильтровать, сортировать и листать через PostgREST, как таблицу.

Тот же каталог на 2000 турах через неё — около 45 мс.

### `get_tour_cards(p_ids uuid[] default null) → setof tour_card`

Все публичные туры или только туры с указанными id (непубличные всё равно отсеиваются).

```ts
// Каталог (так работает useCatalogTours):
supabase.rpc("get_tour_cards").order("published_at", { ascending: false, nullsFirst: false });
// Выбранные туры:
supabase.rpc("get_tour_cards", { p_ids: [id1, id2] });
```

Каталог уже переведён: `useCatalogTours()` вызывает `get_tour_cards` и возвращает `CatalogTour`. Это `TourCardRow` плюс прежние поля карточки `cover_url`, `organizer` и `promoted`, поэтому текущая `TourCatalogCard` работает без изменений.

## Лента главной: `get_home_feed() → jsonb`

Один вызов отдаёт всё, что нужно главной. Работает для гостей.

```ts
import { useHomeFeed } from "@/lib/carousels";
const feed = useHomeFeed(); // feed.data: HomeFeed
```

Форма ответа (`HomeFeed`):

```jsonc
{
  "sections": [
    {
      "key": "recommended", // HomeSectionKey
      "title": "Рекомендуем", // готовый заголовок
      "see_all_query": "promoted=1&sort=rating", // → /tours?promoted=1&sort=rating
      "items": [
        {
          "id": "e5000000-0000-0000-0000-000000000007",
          "slug": "burana-day",
          "title": "Башня Бурана за один день",
          "region_name": "Чуйская область",
          "duration_hours": 8,
          "max_participants": 20,
          "format": "group",
          "price_kgs": 2500,
          "average_rating": 4.0,
          "total_reviews": 1,
          "is_promoted": true,
          "organizer_display_name": "Ала-Тоо Трек",
          "organizer_slug": "ala-too-trek",
          "organizer_logo_url": null,
          "organizer_average_rating": 4.5,
          "photos": ["/demo/kyrgyzstan.jpg"],
        },
      ],
    },
  ],
  "destinations": [
    {
      "location_slug": "karakol",
      "name": "Каракол",
      "region_name": "Иссык-Кульская область",
      "tours_count": 3,
      "cover_url": "/demo/kyrgyzstan.jpg",
    },
  ],
  "reviews": [
    {
      "id": "f1795bcb-1cc6-44e7-b4a5-2f3bc5d98d7f",
      "rating": 4,
      "text": "Интересная поездка к Буране, гид много рассказывал об истории. Немного долго ехали, но в целом всё понравилось.",
      "created_at": "2026-10-03T13:19:50.067409+00:00",
      "tourist_name": "Нурбек",
      "tourist_avatar_url": "/demo/kyrgyzstan.jpg",
      "tour_title": "Башня Бурана за один день",
      "tour_slug": "burana-day",
    },
  ],
}
```

### Секции

Порядок секций постоянный, в каждой не больше 12 карточек. Секция, в которой меньше 3 туров, в ответ не попадает. Исключение — «Рекомендуем»: её нет, только если активных продвижений нет совсем.

| `key`          | Заголовок           | Какие туры                                      | Порядок                       | `see_all_query`                |
| -------------- | ------------------- | ----------------------------------------------- | ----------------------------- | ------------------------------ |
| `recommended`  | Рекомендуем         | активное продвижение (`is_promoted`)            | по рейтингу                   | `promoted=1&sort=rating`       |
| `top_rated`    | Лучшие туры         | `total_reviews >= 3`                            | по рейтингу                   | `min_reviews=3&sort=rating`    |
| `one_day`      | Однодневные поездки | `duration_hours <= 24`                          | по рейтингу                   | `max_hours=24&sort=rating`     |
| `near_bishkek` | Рядом с Бишкеком    | локации в регионах «Бишкек» и «Чуйская область» | по рейтингу                   | `region=<id>,<id>&sort=rating` |
| `horse`        | Конные туры         | категория «Конные туры»                         | по рейтингу                   | `category=<id>&sort=rating`    |
| `new`          | Новые на Tourricon  | все                                             | `published_at`, новые первыми | `sort=new`                     |

- **Порядок «по рейтингу»:** `average_rating` по убыванию, затем `total_reviews`, затем новизна.
- **Регионы и категория ищутся по названию.** Справочники заводятся в админке, поэтому их id заранее неизвестны: регионы — по `name_ru`, начинающемуся на «Бишкек» и «Чуй», категория — на «Конн…» (запасной вариант — по slug). Если регион или категорию переименуют, секция пропадёт. Тогда нужно поправить условие в функции новой cc-миграцией.

### Направления (`destinations`)

- До 8 локаций, где больше всего публичных туров (при равенстве — по алфавиту).
- `cover_url` — обложка тура с самым высоким рейтингом в этой локации среди туров с фото. Если фото нет ни у одного, `null`.
- Ссылки в каталог по локации пока нет. Подойдёт поиск: `/tours?q=<name>` — поиск каталога ищет и по названиям локаций.

### Отзывы (`reviews`)

- 10 самых новых опубликованных отзывов с оценкой не ниже 4 и текстом не короче 80 символов, не больше 2 на один тур.
- Только отзывы на публичные туры и от незаблокированных авторов.
- `tourist_name` — только имя, как на странице тура; `null`, если автор удалил аккаунт.
- Контактов в отзывах нет: ни телефонов, ни email, ни мессенджеров.

**Почему `security definer`:** чтобы показать имя и аватар автора, а таблица `profiles` гостям недоступна. Правила видимости в функции записаны явно и совпадают с RLS.

## Похожие туры: `get_similar_tours(p_tour_id uuid, p_limit int default 8) → setof tour_card`

Для страницы тура:

- **Какие туры:** публичные, с общим регионом или общей категорией с этим туром.
- **Порядок:** сначала те, у кого больше общих регионов и категорий, затем по рейтингу.
- **Ограничения:** сам тур в результат не попадает никогда. Для непубличного тура (черновика, скрытого) результат пустой. `p_limit` — от 1 до 24.

```ts
import { useSimilarTours } from "@/lib/carousels";
const similar = useSimilarTours(tour.id); // TourCardRow[]
```

Для загрузчиков маршрутов (route loaders) есть обычные функции: `fetchHomeFeed()` и `fetchSimilarTours(id, limit)`.

## Ссылки «Смотреть все» и параметры каталога

Сейчас `/tours` понимает только `q` (поиск), `region` (один id) и `sort` (`new`, `price_asc`, `price_desc`). Для ссылок «Смотреть все» нужны новые параметры в том же стиле:

| Параметр      | Значение                                                    |
| ------------- | ----------------------------------------------------------- |
| `region`      | id региона или нескольких через запятую: `region=<id>,<id>` |
| `category`    | id категории                                                |
| `max_hours`   | длительность не больше, часов (`24` — однодневные)          |
| `min_reviews` | минимальное число отзывов                                   |
| `promoted`    | `1` — только с активным продвижением                        |
| `sort`        | добавлено `rating`                                          |

Разбор и фильтрация уже написаны в `src/lib/catalog.ts`:

- `parseCatalogSearch(raw)` — для `validateSearch` маршрута `/tours`: неизвестные и неверные значения отбрасываются;
- `filterCatalogTours(tours, search)` — фильтры и сортировка, повторяющие правила секций;
- `catalogSearchFromQuery(see_all_query)` — превращает `see_all_query` в объект параметров.

**Что сделать в `/tours` (Lovable):**

1. заменить `validateSearch` на `parseCatalogSearch`;
2. заменить фильтрацию в `useMemo` на `filterCatalogTours`;
3. добавить пункт «По рейтингу» в сортировку;
4. при желании добавить фильтры категории и длительности.

Пока этого нет, ссылки «Смотреть все» открывают каталог без новых фильтров. А `near_bishkek`, где в `region` два id, показывает «ничего не найдено».

## Изображения: `src/lib/images.ts`

```ts
import { CARD_IMAGE_WIDTHS, GALLERY_IMAGE_WIDTHS, getImageUrl, getSrcSet } from "@/lib/images";

// Карточка: 400/800
<img
  src={getImageUrl(photo, { width: 400 })}
  srcSet={getSrcSet(photo, CARD_IMAGE_WIDTHS)}
  sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw"
  loading="lazy"
  alt=""
/>
// Галерея: до 1600 — getSrcSet(photo, GALLERY_IMAGE_WIDTHS)
```

- **`getImageUrl(url, { width, quality = 75 })`** возвращает ссылку на нужный размер или исходную ссылку, если её нельзя изменить.
- **`getSrcSet(url, widths)`** возвращает строку `srcset` или `undefined`, если размер изменить нельзя. Тогда достаточно `src`.

| Откуда фото                                       | Что делает                                                                                                    |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Supabase Storage (`…/storage/v1/object/public/…`) | при включённых трансформациях — `…/storage/v1/render/image/public/…?width=…&quality=…`, иначе исходная ссылка |
| Unsplash (`images.unsplash.com`)                  | `w=…&q=75&auto=format`                                                                                        |
| остальное (другие сайты, `/demo/…`)               | без изменений                                                                                                 |

**Трансформации Storage выключены по умолчанию.** Они доступны не на всех тарифах Supabase, а проверить проект из этой среды не удалось. Как проверить:

1. Откройте в браузере фото тура, заменив в адресе `/object/public/` на `/render/image/public/` и добавив `?width=400`.
2. Если открылась уменьшенная картинка, задайте `VITE_SUPABASE_IMAGE_TRANSFORMS=true` (в `.env` или в настройках окружения Lovable). Сайт начнёт получать нужные размеры.
3. Если пришла ошибка, трансформации недоступны. Запасной план: функция Edge Function при загрузке создаёт WebP-варианты 400/800/1600 px, плюс разовая обработка уже загруженных фото. Её пока нет, её сделаю отдельной задачей, если понадобится.

## Аналитика: `src/lib/analytics.ts`

**PostHog в проекте пока нет.** События уходят в `window.posthog.capture`, если PostHog подключён сниппетом или пакетом `posthog-js`. Иначе их нет, а в режиме разработки они пишутся в консоль. При подключении PostHog этот файл менять не нужно.

| Функция                                            | Событие и свойства                                | Когда отправляется                              |
| -------------------------------------------------- | ------------------------------------------------- | ----------------------------------------------- |
| `trackCarouselView(section, itemsCount)`           | `carousel_view` `{ section, items_count }`        | один раз за просмотр страницы для каждой секции |
| `trackCarouselScroll(section)`                     | `carousel_scroll` `{ section }`                   | один раз за просмотр страницы для каждой секции |
| `trackCardPhotoSwipe(tourId)`                      | `card_photo_swipe` `{ tour_id }`                  | один раз за просмотр страницы для каждого тура  |
| `trackTourCardClick({ tourId, source, position })` | `tour_card_click` `{ tour_id, source, position }` | на каждый клик                                  |

- **`source`** — `"catalog"`, `"home"`, `"similar"`, `"organizer"` или `"carousel:<key>"`, например `"carousel:top_rated"`.
- **`position`** — номер карточки в списке, начиная с 1.
- **«Просмотр страницы»** длится, пока человек на той же странице (путь URL). Переход на другую страницу и возврат назад начинают новый просмотр. Смена одних параметров (фильтры каталога) — нет.
- Раньше событие `tour_card_click` в коде не отправлялось. Его нужно вызывать в карточках при клике.

## Индексы

Уже были: `tour_media (tour_id, sort_order)`, `tour_categories (category_id)`, `tour_locations (location_id)`.

Добавлены:

| Индекс                                                                                          | Для чего                      |
| ----------------------------------------------------------------------------------------------- | ----------------------------- |
| `tours_status_deleted_published_idx` — `tours (status, deleted_at, published_at desc)`          | публичные туры, новые первыми |
| `tours_public_rating_idx` — `tours (average_rating desc, total_reviews desc)`, только публичные | сортировка по рейтингу        |
| `tours_public_duration_idx` — `tours (duration_hours)`, только публичные                        | однодневные                   |
| `reviews_status_created_idx` — `reviews (status, created_at desc)`                              | свежие отзывы                 |

## Скорость

`EXPLAIN ANALYZE`, локальная копия базы со всеми миграциями. Сгенерированы туры: у каждого 5 фото, 3 локации, 2 категории и 6 отзывов. Вызовы от имени гостя:

| Публичных туров | `get_home_feed()` | `get_similar_tours()` | каталог `get_tour_cards()` |
| --------------- | ----------------- | --------------------- | -------------------------- |
| 50              | ≈ 15 мс           | ≈ 8 мс                | ≈ 6 мс                     |
| 500             | ≈ 28 мс           | ≈ 13 мс               | ≈ 14 мс                    |
| 2000            | ≈ 71 мс           | ≈ 45 мс               | ≈ 45 мс                    |

На рабочей базе замер не делался: из среды разработки к проекту Supabase нет доступа.

## Тесты

- **`supabase/tests/cc_carousels_test.sql`** — 43 проверки в транзакции с откатом:
  - в карточках и ленте нет непубличных, удалённых, скрытых туров и туров заблокированных организаторов;
  - секции, где меньше 3 туров, отсутствуют;
  - в «Рекомендуем» — только активные продвижения;
  - среди похожих нет самого тура;
  - в отзывах нет контактов;
  - гость может вызвать все три функции.

  Запуск: `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_carousels_test.sql`.

- **`e2e/carousels.spec.ts`** проверяет:
  - функции через PostgREST от имени гостя;
  - главную, каталог (обложки, «Рекомендуем», фильтр региона) и страницу тура;
  - помощники изображений, каталога и аналитики в браузере.

  Запуск — см. `e2e/README.md`.

## Чек-лист для интерфейса (Lovable)

1. **Главная:** `useHomeFeed()`. Каждая секция — карусель с заголовком `title` и ссылкой «Смотреть все» на `/tours?${see_all_query}`. Направления и отзывы — свои блоки.
2. **Страница тура:** карусель «Похожие туры» через `useSimilarTours(tour.id)`.
3. **Карточки:** фото из `photos` с `getImageUrl` и `getSrcSet`. Бейдж «Рекомендуем» по `is_promoted`.
4. **Аналитика:**
   - `trackCarouselView`, когда карусель появилась на экране;
   - `trackCarouselScroll` при первой прокрутке;
   - `trackCardPhotoSwipe` при листании фото в карточке;
   - `trackTourCardClick` при клике по карточке (`source: "carousel:<key>"`, `position` с 1).
5. **Каталог:** подключить `parseCatalogSearch` и `filterCatalogTours` (см. «Ссылки "Смотреть все"»).

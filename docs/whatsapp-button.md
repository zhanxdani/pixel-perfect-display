# «Написать в WhatsApp» и ссылки организатора

Турист пишет организатору в WhatsApp прямо со страницы тура или со страницы организатора. В поле уже стоит текст: «Здравствуйте! Пишу с Tourricon про тур «Поход в ущелье Ала-Арча» https://tourricon.com/tours/ala-archa-hike». Организатор сразу видит, откуда пришёл человек и про какой тур он спрашивает. Кнопка бесплатна для всех организаторов. На странице организатора рядом с ней есть «Поделиться» и ссылки на Instagram, TikTok, Facebook и сайт.

Это не вход через WhatsApp и не Cloud API ([whatsapp.md](whatsapp.md)). Здесь только ссылка `wa.me`: сообщение отправляет сам турист со своего телефона, мы ничего не шлём и не платим.

## Кто что видит

- **Номер в профиле** (`organizer_profiles.whatsapp`) по-прежнему скрыт: турист получает его только после подтверждённой брони (`my_booking_organizer_contacts()`).
- **Показывать кнопку всем.** Это переключатель в профиле (`organizer_profiles.whatsapp_public`), по умолчанию выключен. Пока он включён, триггер `organizer_profiles_public_whatsapp` кладёт номер в `public_whatsapp`. Номер хранится цифрами с кодом страны: `0555 123 456` становится `996555123456`. Эту колонку читают все. Если переключатель выключить, `public_whatsapp` очищается.
- **Свой номер для тура** (`tours.whatsapp`): поле «WhatsApp для этого тура» в блоке «Связь с туристами» редактора. Сохраняет его `set_tour_whatsapp()`. Это контакт организатора, поэтому модерации нет. Если поле пустое, кнопка берёт номер из профиля (`public_whatsapp`). Если пусто и там, кнопки нет.
- Модератор при правке тура этого поля не видит.

## Клики

Нажатие на кнопку на странице тура засчитывается через `track_tour(p_tour_id, 'whatsapp')`. Это тот же анонимный счётчик, что и для просмотров ([top-picks.md](top-picks.md), «Счётчик»): один посетитель засчитывается один раз в день, нажатия самого организатора не считаются. Итог копится в `tour_daily_stats.whatsapp`. Организатор видит его в «Мои туры» под каждым туром: «WhatsApp: 3 за 30 дней · всего 12». Данные отдаёт `my_tour_whatsapp_stats()`.

## Ссылки

Поля Instagram, TikTok, Facebook и «Сайт» лежат в профиле, в блоке «Ваши страницы». Там же ссылка «Ваша страница на Tourricon» с кнопкой «Скопировать», чтобы поставить её в шапку Instagram. Как поля хранятся:

| Поле        | Что можно вставить                         | Как хранится             |
| ----------- | ------------------------------------------ | ------------------------ |
| `instagram` | `@name`, `name`, ссылку на профиль         | `name`                   |
| `tiktok`    | `@name`, ссылку                            | `name`                   |
| `facebook`  | `facebook.com/…`, `fb.com/…`, имя страницы | `https://facebook.com/…` |
| `website`   | `site.kg`, `https://site.kg/…`             | `https://site.kg/…`      |

Форму проверяют одинаково и сайт (`src/lib/contactLinks.ts`), и база (ограничения `organizer_profiles_*_format`).

| Что      | Где                                                                                                                                                                                                 |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Миграция | `supabase/migrations/20261119120000_cc_whatsapp_links.sql`: колонки, триггер, `wa_digits()`, `set_tour_whatsapp()`, `my_tour_whatsapp_stats()`, `track_tour`, `get_tour_page`, `get_organizer_page` |
| Сайт     | `src/components/tours/WhatsAppButton.tsx` (кнопка), `BookingCard.tsx` (в карточке брони и иконкой в панели на телефоне), `OrganizerPageView.tsx` (`OrganizerContacts`)                              |
| Кабинет  | `OrganizerProfileForm.tsx` (переключатель, «Ваши страницы»), `TourEditor.tsx` (`ContactFields`), `organizer._cabinet.tours.index.tsx` (клики)                                                       |
| Тексты   | `tourPage.whatsapp*`, `organizerPage.whatsapp*/share*/links` в `src/i18n/{ru,en,ky}.ts`; `cabinet.organizer.form.*`, `tourEditor.whatsapp` в `ru.ts`                                                |
| E2E      | `e2e/whatsapp-button.spec.ts`                                                                                                                                                                       |

## Порядок выкладки

Сначала миграция в живой базе, потом слияние в `main`. Русская страница тура читает `tours.whatsapp` и `organizer_profiles.public_whatsapp` напрямую. Если открыть её без этих колонок, она не откроется.

# Карточка Tourricon в App Store

Всё, что вводится в App Store Connect. Тексты в рамках копируются как есть; длину каждого проверяет `node scripts/app-store-assets.mjs --what check`. Порядок шагов и то, что решает владелец, — [docs/ios-app-store.md](../../docs/ios-app-store.md).

Языка «кыргызский» у карточек App Store нет (само приложение на нём работает). Поэтому языков два: **русский** — основной, **English (U.K.)** — его видят люди, у которых App Store Кыргызстана или Казахстана не на русском, и почти все остальные страны.

## Русский

### Название

```text name ru
Tourricon — туры Кыргызстана
```

### Подзаголовок

```text subtitle ru
Горы, озёра и местные гиды
```

### Рекламный текст

Его одного можно менять без новой проверки.

```text promo ru
Выберите тур, отправьте заявку местному гиду и собирайтесь в горы: программа, билет и место встречи — в телефоне, даже там, где нет связи.
```

### Описание

```text description ru
Tourricon — туры по Кыргызстану напрямую от местных гидов и туристических компаний.

Иссык-Куль и Сон-Куль, конные и пешие маршруты, джип-туры, поездки из Бишкека на один день, юрты и ночёвки у озёр. У каждого тура — программа по дням, фото, цена, даты, отзывы путешественников и рейтинг организатора.

КАК ЭТО РАБОТАЕТ
• Найдите тур: поиск, категории, фильтры и карта областей.
• Отправьте заявку организатору прямо из приложения. Оплата — напрямую ему, без посредников.
• Ответ придёт уведомлением. Вопросы — в чате с гидом.
• После поездки оставьте отзыв и помогите другим.

В ПОХОДЕ — И БЕЗ СЕТИ
• Ближайший тур, программа, место встречи и сохранённые туры открываются без интернета.
• Билет с QR-кодом: по нему организатор отметит вас в день выезда.
• Погода на сегодня, восход и закат.
• Виджет «Следующий тур» считает дни до выезда.

ВАШИ ПУТЕШЕСТВИЯ
• Паспорт путешественника: штамп за каждое место, где вы побывали, и карта страны.
• История поездки — готовая картинка для сторис.
• Опыт и лиги за туры и отзывы.
• Тест «Какой вы путешественник?» подберёт туры под ваш характер.

ВМЕСТЕ ИНТЕРЕСНЕЕ
• Друзья: смотрите, куда они хотят и где уже были. Кто видит ваш профиль, решаете вы.
• Фотоконкурсы: присылайте снимки Кыргызстана и голосуйте за лучшие.

ГИДАМ И ТУРКОМПАНИЯМ
Кабинет организатора в телефоне: создавайте туры, отвечайте на заявки, ведите даты выездов и список участников.

Приложение — на русском, кыргызском и английском. Смотреть туры можно без регистрации.

Tourricon сделан в Кыргызстане. Вопросы и помощь: support@tourricon.com
```

Абзац, который добавляется после «Опыт и лиги…», **только если к выпуску на сайте включён батл** (`/admin/settings`, выключатель «battle»):

```text battle ru
• Батл областей: выберите свою область и приносите ей очки за туры и походы.
```

### Ключевые слова

Apple пишет, что поле вмещает 100 байт, а русская буква занимает два. Короткая строка поместится точно. Длинная — ровно под 100 знаков: вставьте сначала её, и если поле её не примет, возьмите короткую.

```text keywords-long ru
поход,отпуск,иссык-куль,сон-куль,бишкек,экскурсии,трекинг,юрта,джип,кони,каньон,отдых,природа
```

```text keywords ru
поход,экскурсии,иссык-куль,бишкек,трекинг,отдых
```

## English (U.K.)

### Name

```text name en
Tourricon: Kyrgyzstan tours
```

### Subtitle

```text subtitle en
Lakes, mountains, local guides
```

### Promotional text

```text promo en
Pick a tour, send a request to a local guide and head for the mountains: the programme, your ticket and the meeting point stay on your phone, even with no signal.
```

### Description

```text description en
Tourricon brings you tours in Kyrgyzstan straight from local guides and tour companies.

Issyk-Kul and Song-Kul, horse riding and hiking, jeep tours, day trips from Bishkek, yurts and nights by the lakes. Every tour has a day-by-day programme, photos, a price, dates, travellers' reviews and the organizer's rating.

HOW IT WORKS
• Find a tour: search, categories, filters and a map of the regions.
• Send a request to the organizer from the app. You pay them directly, with no middlemen.
• The answer arrives as a notification. Questions go to the chat with your guide.
• After the trip, leave a review and help other travellers.

ON THE TRAIL, EVEN OFFLINE
• Your next tour, its programme, the meeting point and saved tours open without internet.
• A ticket with a QR code: the organizer checks you in with it on the day.
• Today's weather, sunrise and sunset.
• The “Next tour” widget counts the days to your trip.

YOUR TRAVELS
• The traveller's passport: a stamp for every place you have been to, and a map of the country.
• The story of your trip: a picture ready to share.
• Experience and leagues for tours and reviews.
• The quiz “What kind of traveller are you?” finds tours that suit you.

BETTER TOGETHER
• Friends: see where they want to go and where they have been. You choose who sees your profile.
• Photo contests: send your pictures of Kyrgyzstan and vote for the best ones.

FOR GUIDES AND TOUR COMPANIES
The organizer's dashboard on your phone: create tours, answer requests, manage dates and the list of participants.

The app is in English, Russian and Kyrgyz. You can browse tours without an account.

Tourricon is made in Kyrgyzstan. Questions and help: support@tourricon.com
```

The line for the battle, on the same condition as in Russian:

```text battle en
• The battle of regions: choose your region and earn it points for tours and hikes.
```

### Keywords

```text keywords en
travel,hiking,trekking,horse,riding,yurt,issyk kul,song kul,bishkek,trip,nature,adventure,silk road
```

## Поля, одинаковые для всех языков

| Поле                             | Что указать                                                                                                     |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Support URL                      | `https://tourricon.com/about` (для русского), `https://tourricon.com/en/about` (для английского)                |
| Marketing URL                    | `https://tourricon.com`                                                                                         |
| Privacy Policy URL               | `https://tourricon.com/privacy` (для русского), `https://tourricon.com/en/privacy` (для английского)            |
| User Privacy Choices URL         | `https://tourricon.com/delete-account`                                                                          |
| Category                         | Primary — Travel, Secondary — Social Networking                                                                 |
| Copyright                        | `2026 ОсОО «Хайленд Хэйвен»` — тот, на кого оформлен аккаунт Apple Developer                                    |
| Content Rights                   | «Yes, it contains third-party content» → «Yes, I have the necessary rights»: туры и фото размещают организаторы |
| Price                            | Free                                                                                                            |
| Version                          | `1.1.0` (`ios/Config/Base.xcconfig`)                                                                            |
| What's New                       | у первой версии поля нет                                                                                        |
| Sign-in required (App Review)    | галочка стоит; почта и пароль проверочного аккаунта вводятся **только** там                                     |
| Contact Information (App Review) | имя, телефон и почта человека, который ответит Apple в тот же день                                              |
| Export compliance                | вопроса не будет: в `Info.plist` сказано, что своего шифрования нет                                             |
| Digital Services Act (страны ЕС) | «Yes, I'm a trader»: адрес, телефон и почта компании будут видны на карточке в ЕС                               |

## Записка проверяющему (App Review → Notes)

По-английски, до 4000 знаков. Аккаунты сюда не вписываются: для первого есть отдельные поля, второй вписывается на месте многоточий прямо в App Store Connect.

```text notes en
Tourricon is a marketplace of real-world tours in Kyrgyzstan. Travellers find a tour and send a request to its organizer (a local guide or a tour company). Everything the app offers is a service consumed outside the app; the traveller pays the organizer directly. The app sells no digital content and takes no payments, so it has no in-app purchases.

ACCOUNTS
1. Traveller: the user name and password in the sign-in fields above. Enter them on the sign-in screen (Email, Password).
2. Organizer: ... / ... It opens Profile > Organizer cabinet.
Tours, the map and tour pages work without an account. Sign-in is asked for only when a feature needs it: a request, a chat, a review.

WHAT TO TRY
- Tours > any tour > "Send a request". The request goes to our test organizer when you choose the tour "App Review test tour"; please do not send requests to other organizers, they are real companies.
- On the trail: the next trip, the weather and saved tours. It works in airplane mode after the first opening.
- Profile > Travel passport and Friends; widgets on the Home Screen.

USER-GENERATED CONTENT (1.2)
- Tours are checked by a moderator before they are published; reviews, contest entries and messages can be reported: "..." next to a review, "Report" in a chat.
- A user can block another user in Friends and when reporting a chat. Messages with forbidden words are not sent.
- Moderators check every report and can remove content, stop a user from writing and block accounts.
- Contact: Profile > Settings > Support, support@tourricon.com, +996 222 900 800.

SIGN-IN AND ACCOUNT DELETION
- Sign in with Apple, Google or email. The Terms and the Privacy Policy are linked on the sign-in screen.
- Profile > Settings > Delete account removes the account and its data in the app. The token of Sign in with Apple is revoked.

PERMISSIONS
- Camera and photos: a hike check-in (the screen "Check in a hike" opens the camera), a profile photo, photos of a tour, a contest entry.
- Location, only while the app is in use: the screen "Check in a hike" adds the place to the photo so that a moderator can confirm the hike. It is never used in the background.
- Notifications: an answer to a request, a chat message, a trip reminder. No promotion.

CONTESTS (5.3)
Photo contests are organized by Tourricon. Apple is not a sponsor and is not involved; the rules are on the contest screen.

The app is native (SwiftUI). A few secondary pages, such as the Terms, open in an in-app web view and only show tourricon.com.
```

## Ответы о данных (App Privacy)

«Do you or your third-party partners collect data from this app?» — **Yes**. Список тот же, что в файле приватности приложения (`ios/Tourricon/PrivacyInfo.xcprivacy`) и в Политике конфиденциальности; `AppStoreTests` следит за файлом. На вопрос «used to track you» ответ везде **No**.

| Что отметить                           | Что это у нас                                         | Для чего                     | Связано с человеком |
| -------------------------------------- | ----------------------------------------------------- | ---------------------------- | ------------------- |
| Contact Info → Name                    | имя в профиле и в заявке                              | App Functionality            | да                  |
| Contact Info → Email Address           | вход, письма о заявках                                | App Functionality            | да                  |
| Contact Info → Phone Number            | телефон в заявке                                      | App Functionality            | да                  |
| Location → Precise Location            | место и высота в отметке похода                       | App Functionality            | да                  |
| User Content → Emails or Text Messages | чат с организатором и друзьями                        | App Functionality            | да                  |
| User Content → Photos or Videos        | фото профиля, тура, отметки похода, работа на конкурс | App Functionality            | да                  |
| User Content → Customer Support        | жалобы и письма в поддержку                           | App Functionality            | да                  |
| User Content → Other User Content      | отзывы, туры, «о себе»                                | App Functionality            | да                  |
| Purchases → Purchase History           | заявки на туры                                        | App Functionality            | да                  |
| Identifiers → User ID                  | номер аккаунта, никнейм                               | App Functionality            | да                  |
| Identifiers → Device ID                | токен iPhone для уведомлений                          | App Functionality            | да                  |
| Usage Data → Product Interaction       | обезличенный счётчик просмотров туров                 | Analytics, App Functionality | **нет**             |

## Возраст (Age Rating)

По ответам ниже Apple сама поставила бы 13+. Но в Условиях сказано, что Tourricon — для тех, кому есть 18, поэтому в конце анкеты выбирается **Override to Higher Age Rating → 18+**.

| Вопрос                                                      | Ответ                                                         |
| ----------------------------------------------------------- | ------------------------------------------------------------- |
| Parental Controls, Age Assurance                            | No                                                            |
| Unrestricted Web Access                                     | No: внутри открывается только tourricon.com                   |
| User-Generated Content                                      | Yes: туры, отзывы, работы конкурсов                           |
| Social Media                                                | Yes: лента друзей и голоса за фото                            |
| Social Media Disabled for Users Under 13                    | No                                                            |
| Messaging and Chat                                          | Yes                                                           |
| Shared Location                                             | No: место отметки похода видит только модератор               |
| Advertising                                                 | No                                                            |
| Profanity, Horror, Alcohol/Tobacco/Drugs, Dating            | None / No                                                     |
| Medical or Treatment Information, Health or Wellness Topics | None / No (появятся статьи о первой помощи — ответить заново) |
| Mature Themes, Sexual Content, Violence, Weapons            | None                                                          |
| Gambling, Simulated Gambling, Loot Boxes                    | No / None                                                     |
| Contests                                                    | Frequent: фотоконкурсы и батл областей                        |

## Скриншоты

Папки `screenshots-ru/` и `screenshots-en/`: `6.9/` — 1320 × 2868, `6.3/` — 1206 × 2622, JPEG без прозрачности. В App Store Connect: «Previews and Screenshots» → «iPhone» → перетащить все файлы папки разом, порядок задан номерами. Как они сделаны и как переснять — [docs/ios-app-store.md](../../docs/ios-app-store.md), «Скриншоты».

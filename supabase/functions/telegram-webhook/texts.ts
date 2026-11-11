// What the bot says (docs/telegram.md), in the person's language.

export type Lang = "ru" | "en" | "ky";

export const asLang = (value: unknown): Lang => (value === "en" || value === "ky" ? value : "ru");

export const TEXTS = {
  ru: {
    linked: "Готово! Уведомления о заявках будут приходить сюда.",
    linkInvalid:
      "Ссылка устарела или уже использована. Нажмите «Подключить бота» на сайте ещё раз.",
    otherAccount: "Этот Telegram уже привязан к другому аккаунту Tourricon.",
    known: (name: string, notify: boolean) =>
      `Здравствуйте, ${name}! Бот подключён к вашему аккаунту Tourricon. Уведомления о заявках: ${notify ? "включены" : "выключены"}.\n/stop — выключить, /help — помощь.`,
    unknown: (siteUrl: string) =>
      `Это бот Tourricon: туры по Кыргызстану прямо в Telegram. Нажмите «Открыть Tourricon» — каталог, заявки и ответы организаторов будут здесь же.\nУже есть аккаунт на сайте? Тогда «Подключить бота» в профиле: ${siteUrl}/account/profile`,
    signIn: "Войти на сайт через Telegram",
    open: "Открыть Tourricon",
    stopped:
      "Уведомления выключены: о заявках, друзьях и поездках. Включить снова — в профиле на сайте, раздел «Telegram».",
    help: "/start — подключить или проверить подключение\n/stop — выключить уведомления о заявках, друзьях и поездках\nЗаявки: кнопки «Подтвердить» и «Отклонить» под сообщением о новой заявке.\nЧто присылать в Telegram, выбирается в профиле на сайте, раздел «Telegram».",
    askReason: "Напишите причину отказа одним сообщением (до 500 символов):",
    done: (status: string) => `Готово: ${status}.`,
    alreadyStatus: (status: string) => `Заявка уже ${status}.`,
    cannot: "Не удалось изменить заявку. Откройте кабинет на сайте.",
    noPending:
      "Сейчас нечего отвечать. Если хотите отклонить заявку, нажмите кнопку под её сообщением.",
    statusLine: (status: string) => `\n\n<b>${status}</b>`,
    statuses: {
      accepted: "подтверждена",
      rejected: "отклонена",
      cancelled: "отменена",
      completed: "состоялась",
      new: "новая",
    },
    statusMarks: {
      accepted: "✅ Подтверждена",
      rejected: "❌ Отклонена",
      cancelled: "↩️ Отменена",
      completed: "🏁 Состоялась",
      new: "🆕 Новая",
    },
  },
  en: {
    linked: "Done! Booking updates will arrive here.",
    linkInvalid:
      "The link has expired or was already used. Press “Connect the bot” on the site again.",
    otherAccount: "This Telegram is already linked to another Tourricon account.",
    known: (name: string, notify: boolean) =>
      `Hello, ${name}! The bot is connected to your Tourricon account. Booking updates: ${notify ? "on" : "off"}.\n/stop to turn them off, /help for help.`,
    unknown: (siteUrl: string) =>
      `This is the Tourricon bot: tours across Kyrgyzstan right in Telegram. Press “Open Tourricon” — the catalogue, your requests and the operators' answers are all here.\nAlready have an account on the site? Then press “Connect the bot” in your profile: ${siteUrl}/en/account/profile`,
    signIn: "Sign in on the site with Telegram",
    open: "Open Tourricon",
    stopped:
      "Updates are off: bookings, friends and trips. To turn them on again, open the Telegram section of your profile on the site.",
    help: "/start — connect or check the connection\n/stop — turn off updates about bookings, friends and trips\nRequests: the “Accept” and “Decline” buttons under a new request.\nWhat comes to Telegram is set in the Telegram section of your profile on the site.",
    askReason: "Write the reason in one message (up to 500 characters):",
    done: (status: string) => `Done: ${status}.`,
    alreadyStatus: (status: string) => `The request is already ${status}.`,
    cannot: "Could not change the request. Open the cabinet on the site.",
    noPending:
      "Nothing to answer right now. To decline a request, press the button under its message.",
    statusLine: (status: string) => `\n\n<b>${status}</b>`,
    statuses: {
      accepted: "accepted",
      rejected: "declined",
      cancelled: "cancelled",
      completed: "done",
      new: "new",
    },
    statusMarks: {
      accepted: "✅ Accepted",
      rejected: "❌ Declined",
      cancelled: "↩️ Cancelled",
      completed: "🏁 Done",
      new: "🆕 New",
    },
  },
  ky: {
    linked: "Даяр! Өтүнмөлөр тууралуу билдирүүлөр ушул жерге келет.",
    linkInvalid:
      "Шилтеменин мөөнөтү өттү же колдонулуп калган. Сайтта «Ботту туташтыруу» баскычын кайра басыңыз.",
    otherAccount: "Бул Telegram башка Tourricon аккаунтуна байланган.",
    known: (name: string, notify: boolean) =>
      `Саламатсызбы, ${name}! Бот Tourricon аккаунтуңузга туташтырылган. Өтүнмөлөр тууралуу билдирүүлөр: ${notify ? "күйүк" : "өчүк"}.\n/stop — өчүрүү, /help — жардам.`,
    unknown: (siteUrl: string) =>
      `Бул Tourricon боту: Кыргызстан боюнча турлар түз эле Telegram'да. «Tourricon'ду ачуу» баскычын басыңыз — каталог, өтүнмөлөр жана уюштуруучулардын жооптору ушул жерде.\nСайтта аккаунтуңуз барбы? Анда профилде «Ботту туташтыруу» басыңыз: ${siteUrl}/ky/account/profile`,
    signIn: "Сайтка Telegram аркылуу кирүү",
    open: "Tourricon'ду ачуу",
    stopped:
      "Билдирүүлөр өчүрүлдү: өтүнмөлөр, достор жана сапарлар. Кайра күйгүзүү үчүн сайттагы профилиңиздин «Telegram» бөлүмүн ачыңыз.",
    help: "/start — туташтыруу же туташууну текшерүү\n/stop — өтүнмөлөр, достор жана сапарлар тууралуу билдирүүлөрдү өчүрүү\nӨтүнмөлөр: жаңы өтүнмө билдирүүсүнүн астындагы «Ырастоо» жана «Четке кагуу» баскычтары.\nTelegramга эмне келерин сайттагы профилдин «Telegram» бөлүмүнөн тандайсыз.",
    askReason: "Четке кагуунун себебин бир билдирүү менен жазыңыз (500 белгиге чейин):",
    done: (status: string) => `Даяр: ${status}.`,
    alreadyStatus: (status: string) => `Өтүнмө мурунтан эле ${status}.`,
    cannot: "Өтүнмөнү өзгөртүү мүмкүн болбоду. Сайттагы кабинетти ачыңыз.",
    noPending:
      "Азыр жооп бере турган эч нерсе жок. Өтүнмөнү четке кагуу үчүн анын билдирүүсүнүн астындагы баскычты басыңыз.",
    statusLine: (status: string) => `\n\n<b>${status}</b>`,
    statuses: {
      accepted: "ырасталган",
      rejected: "четке кагылган",
      cancelled: "жокко чыгарылган",
      completed: "өткөн",
      new: "жаңы",
    },
    statusMarks: {
      accepted: "✅ Ырасталды",
      rejected: "❌ Четке кагылды",
      cancelled: "↩️ Жокко чыгарылды",
      completed: "🏁 Өттү",
      new: "🆕 Жаңы",
    },
  },
} as const;

/** The menu button of the chat (left of the message field): opens the Mini App. */
export const MENU_BUTTON = "Tourricon";

export const COMMANDS: Record<Lang, { command: string; description: string }[]> = {
  ru: [
    { command: "start", description: "Подключить бота к аккаунту Tourricon" },
    { command: "stop", description: "Выключить уведомления о заявках, друзьях и поездках" },
    { command: "help", description: "Помощь" },
  ],
  en: [
    { command: "start", description: "Connect the bot to your Tourricon account" },
    { command: "stop", description: "Turn off updates about bookings, friends and trips" },
    { command: "help", description: "Help" },
  ],
  ky: [
    { command: "start", description: "Ботту Tourricon аккаунтуна туташтыруу" },
    {
      command: "stop",
      description: "Өтүнмөлөр, достор жана сапарлар тууралуу билдирүүлөрдү өчүрүү",
    },
    { command: "help", description: "Жардам" },
  ],
};

export const ru = {
  brand: {
    name: "Tourricon",
    tagline: "Tourricon — туры по Кыргызстану от местных гидов",
  },
  nav: {
    tours: "Туры",
    destinations: "Направления",
    forOrganizers: "Организаторам",
    login: "Войти",
    register: "Регистрация",
    openMenu: "Открыть меню",
    closeMenu: "Закрыть меню",
    cabinet: "Мой кабинет",
    logout: "Выйти",
    userMenu: "Меню пользователя",
  },
  home: {
    title: "Туры по Кыргызстану",
    subtitle:
      "Найдите тур от местных гидов и компаний. Сравните по рейтингам и отзывам и отправьте заявку.",
    cta: "Смотреть туры",
  },
  common: {
    inDevelopment: "Страница в разработке",
    backHome: "На главную",
  },
  pages: {
    tours: {
      title: "Туры",
      description: "Каталог туров с фильтрами по региону, сезону и длительности.",
    },
    tourDetail: {
      title: "Тур",
      description: "Программа тура, цены, отзывы и заявка на бронирование.",
    },
    organizer: {
      title: "Организатор",
      description: "Профиль гида или туристической компании и её туры.",
    },
    forOrganizers: {
      title: "Организаторам",
      description: "Публикуйте туры и получайте заявки от туристов.",
    },
    about: {
      title: "О проекте",
      description: "Tourricon соединяет туристов и местных организаторов туров.",
    },
    terms: {
      title: "Пользовательское соглашение",
      description: "Условия использования платформы Tourricon.",
    },
    privacy: {
      title: "Политика конфиденциальности",
      description: "Как мы обрабатываем и защищаем ваши данные.",
    },
    login: {
      title: "Войти",
      description: "Вход для туристов и организаторов туров.",
    },
    register: {
      title: "Регистрация",
      description: "Создайте аккаунт туриста или организатора.",
    },
    notFound: {
      title: "Страница не найдена",
      description: "Возможно, ссылка устарела или страница была перемещена.",
    },
  },
  auth: {
    fields: {
      name: "Имя",
      namePlaceholder: "Как к вам обращаться",
      email: "Email",
      emailPlaceholder: "you@example.com",
      password: "Пароль",
      newPassword: "Новый пароль",
      passwordHint: "Минимум 8 символов",
      showPassword: "Показать пароль",
      hidePassword: "Скрыть пароль",
    },
    errors: {
      nameRequired: "Укажите имя",
      emailInvalid: "Введите корректный email",
      passwordShort: "Пароль должен быть не короче 8 символов",
      passwordRequired: "Введите пароль",
      termsRequired: "Нужно принять соглашение, чтобы продолжить",
      invalidCredentials: "Неверный email или пароль",
      emailNotConfirmed: "Email ещё не подтверждён. Проверьте почту или отправьте письмо повторно.",
      userExists: "Пользователь с таким email уже зарегистрирован",
      rateLimit: "Слишком много попыток. Подождите немного и попробуйте снова.",
      weakPassword: "Пароль слишком простой. Придумайте другой.",
      generic: "Что-то пошло не так. Попробуйте ещё раз.",
    },
    register: {
      title: "Создайте аккаунт",
      subtitle: "Выберите, как вы будете пользоваться Tourricon.",
      roleLegend: "Кто вы?",
      tourist: {
        title: "Я турист",
        text: "Ищу туры и хочу путешествовать",
      },
      organizer: {
        title: "Я организатор",
        text: "Провожу туры и экскурсии",
      },
      termsPrefix: "Я принимаю ",
      termsLink: "пользовательское соглашение",
      termsAnd: " и ",
      privacyLink: "политику конфиденциальности",
      submit: "Зарегистрироваться",
      haveAccount: "Уже есть аккаунт?",
      loginLink: "Войти",
    },
    checkEmail: {
      title: "Проверьте почту",
      text: "Мы отправили письмо на {email}. Перейдите по ссылке из письма, чтобы подтвердить адрес.",
      hint: "Письмо не пришло? Проверьте папку «Спам» или отправьте его ещё раз.",
      resend: "Отправить письмо ещё раз",
      resendIn: "Отправить повторно через {seconds} с",
      resent: "Письмо отправлено повторно",
      toLogin: "Перейти ко входу",
    },
    login: {
      title: "Вход в Tourricon",
      subtitle: "Для туристов и организаторов туров.",
      submit: "Войти",
      forgot: "Забыли пароль?",
      noAccount: "Нет аккаунта?",
      registerLink: "Зарегистрироваться",
    },
    forgot: {
      title: "Восстановление пароля",
      subtitle: "Укажите email, и мы пришлём ссылку для сброса пароля.",
      submit: "Отправить ссылку",
      sentTitle: "Ссылка отправлена",
      sentText:
        "Если аккаунт с адресом {email} существует, на него придёт письмо со ссылкой для сброса пароля.",
      back: "Вернуться ко входу",
    },
    reset: {
      title: "Новый пароль",
      subtitle: "Придумайте новый пароль для входа.",
      submit: "Сохранить пароль",
      done: "Пароль изменён",
      invalidTitle: "Ссылка недействительна",
      invalidText: "Ссылка для сброса пароля устарела или уже использована. Запросите новую.",
      requestNew: "Запросить новую ссылку",
    },
    banner: {
      text: "Подтвердите email, чтобы оставлять заявки",
      resend: "Отправить письмо ещё раз",
      sent: "Письмо отправлено",
    },
    guard: {
      checking: "Проверяем доступ…",
    },
  },
  cabinet: {
    account: {
      title: "Кабинет туриста",
      description: "Ваши заявки, избранные туры и отзывы.",
    },
    organizer: {
      title: "Кабинет организатора",
      description: "Туры, заявки и профиль организатора.",
    },
    admin: {
      title: "Админ-панель",
      description: "Модерация туров, пользователи и справочники.",
    },
  },
  footer: {
    forTourists: "Туристам",
    forOrganizers: "Организаторам",
    about: "О проекте",
    terms: "Пользовательское соглашение",
    privacy: "Политика конфиденциальности",
    copyright: "© 2026 Tourricon",
    links: {
      tours: "Все туры",
      destinations: "Направления",
      how: "Как это работает",
      publish: "Опубликовать тур",
      pricing: "Условия работы",
      aboutUs: "О нас",
      contacts: "Контакты",
    },
  },
} as const;

export default ru;

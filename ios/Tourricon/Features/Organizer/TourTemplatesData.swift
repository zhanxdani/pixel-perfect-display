import Foundation

// Generated from src/lib/tourTemplates.ts (tourTemplates(lang)): the six
// templates of the first step in the site's three languages. Change the
// site's file first, then bring the texts here.

enum TourTemplates {
    /// The templates in a language of the site; Russian for any other.
    static func all(_ language: String = AppConfig.language) -> [TourTemplate] {
        switch language {
        case "en": en
        case "ky": ky
        default: ru
        }
    }

    private static let ru: [TourTemplate] = [
        TourTemplate(
            id: "horse",
            emoji: "🐎",
            title: "Конный тур",
            hint: "Что взять, программа по дням",
            categorySlugs: ["horse-tours", "horse", "horseback"],
            difficulty: .medium,
            duration_hours: "72",
            format: .group,
            included: "Лошадь и снаряжение\nГид-проводник\nНочёвки в юрте\nПитание по программе\nТрансфер из Бишкека и обратно",
            not_included: "Личные расходы\nАлкоголь",
            what_to_bring: "Удобные штаны для верховой езды\nТёплая куртка и шапка\nДождевик\nСолнцезащитный крем и очки\nГоловной убор\nНалобный фонарик\nЛичная аптечка\nНаличные",
            days: [
                TourDay(title: "Дорога и знакомство с лошадьми", description: ""),
                TourDay(title: "Переход через перевал", description: ""),
                TourDay(title: "Возвращение", description: ""),
            ]
        ),
        TourTemplate(
            id: "trek",
            emoji: "🥾",
            title: "Треккинг",
            hint: "Снаряжение, сложность",
            categorySlugs: ["hiking", "trekking", "mountain-tours"],
            difficulty: .medium,
            duration_hours: "8",
            format: .group,
            included: "Гид\nТрансфер\nПерекус в пути",
            not_included: "Личные расходы",
            what_to_bring: "Треккинговая обувь\nРюкзак 20–30 л\nВода, 1,5 л\nВетровка\nГоловной убор\nСолнцезащитный крем\nПерекус",
            days: nil
        ),
        TourTemplate(
            id: "jeep",
            emoji: "🚙",
            title: "Джип-тур",
            hint: "Маршрут, остановки",
            categorySlugs: ["jeep-tours", "jeep", "auto-tours", "mountain-tours"],
            difficulty: .easy,
            duration_hours: "10",
            format: .group,
            included: "Внедорожник с водителем\nТопливо\nГид",
            not_included: "Обед\nЛичные расходы",
            what_to_bring: "Удобная одежда\nТёплая кофта\nСолнцезащитные очки\nВода\nНаличные на перекусы",
            days: nil
        ),
        TourTemplate(
            id: "city",
            emoji: "🏙",
            title: "По городу",
            hint: "Как проходит день",
            categorySlugs: ["city-tours", "city", "excursions"],
            difficulty: .easy,
            duration_hours: "4",
            format: .group,
            included: "Гид\nВходные билеты",
            not_included: "Обед\nТакси",
            what_to_bring: "Удобная обувь\nВода\nГоловной убор",
            days: nil
        ),
        TourTemplate(
            id: "ethno",
            emoji: "🪶",
            title: "Этно и культура",
            hint: "Мастер-классы, юрты",
            categorySlugs: ["nomad-life", "ethno", "culture"],
            difficulty: .easy,
            duration_hours: "8",
            format: .group,
            included: "Гид\nМастер-класс\nНациональный обед\nТрансфер",
            not_included: "Сувениры",
            what_to_bring: "Удобная одежда\nФотоаппарат\nНаличные на сувениры",
            days: nil
        ),
        TourTemplate(
            id: "winter",
            emoji: "❄️",
            title: "Зимний тур",
            hint: "Тёплые вещи, лыжи",
            categorySlugs: ["winter-tours", "winter", "ski"],
            difficulty: .medium,
            duration_hours: "8",
            format: .group,
            included: "Гид\nТрансфер\nГорячий чай",
            not_included: "Прокат снаряжения\nЛичные расходы",
            what_to_bring: "Термобельё\nТёплая куртка и штаны\nТёплые перчатки и шапка\nЗимняя обувь\nСолнцезащитные очки\nТермос",
            days: nil
        ),
    ]

    private static let en: [TourTemplate] = [
        TourTemplate(
            id: "horse",
            emoji: "🐎",
            title: "Horse riding tour",
            hint: "What to bring, day-by-day program",
            categorySlugs: ["horse-tours", "horse", "horseback"],
            difficulty: .medium,
            duration_hours: "72",
            format: .group,
            included: "Horse and riding gear\nGuide\nNights in a yurt\nMeals as per the program\nTransfer from Bishkek and back",
            not_included: "Personal expenses\nAlcohol",
            what_to_bring: "Comfortable riding trousers\nWarm jacket and hat\nRaincoat\nSunscreen and sunglasses\nSun hat\nHeadlamp\nPersonal first aid kit\nCash",
            days: [
                TourDay(title: "Drive and meeting the horses", description: ""),
                TourDay(title: "Crossing the pass", description: ""),
                TourDay(title: "Return", description: ""),
            ]
        ),
        TourTemplate(
            id: "trek",
            emoji: "🥾",
            title: "Trekking",
            hint: "Gear, difficulty",
            categorySlugs: ["hiking", "trekking", "mountain-tours"],
            difficulty: .medium,
            duration_hours: "8",
            format: .group,
            included: "Guide\nTransfer\nSnacks on the trail",
            not_included: "Personal expenses",
            what_to_bring: "Hiking boots\nBackpack, 20–30 L\nWater, 1.5 L\nWindbreaker\nSun hat\nSunscreen\nSnacks",
            days: nil
        ),
        TourTemplate(
            id: "jeep",
            emoji: "🚙",
            title: "Jeep tour",
            hint: "Route, stops",
            categorySlugs: ["jeep-tours", "jeep", "auto-tours", "mountain-tours"],
            difficulty: .easy,
            duration_hours: "10",
            format: .group,
            included: "4x4 with a driver\nFuel\nGuide",
            not_included: "Lunch\nPersonal expenses",
            what_to_bring: "Comfortable clothes\nWarm sweater\nSunglasses\nWater\nCash for snacks",
            days: nil
        ),
        TourTemplate(
            id: "city",
            emoji: "🏙",
            title: "City tour",
            hint: "How the day goes",
            categorySlugs: ["city-tours", "city", "excursions"],
            difficulty: .easy,
            duration_hours: "4",
            format: .group,
            included: "Guide\nEntrance tickets",
            not_included: "Lunch\nTaxi",
            what_to_bring: "Comfortable shoes\nWater\nSun hat",
            days: nil
        ),
        TourTemplate(
            id: "ethno",
            emoji: "🪶",
            title: "Ethno and culture",
            hint: "Workshops, yurts",
            categorySlugs: ["nomad-life", "ethno", "culture"],
            difficulty: .easy,
            duration_hours: "8",
            format: .group,
            included: "Guide\nWorkshop\nTraditional lunch\nTransfer",
            not_included: "Souvenirs",
            what_to_bring: "Comfortable clothes\nCamera\nCash for souvenirs",
            days: nil
        ),
        TourTemplate(
            id: "winter",
            emoji: "❄️",
            title: "Winter tour",
            hint: "Warm clothes, skis",
            categorySlugs: ["winter-tours", "winter", "ski"],
            difficulty: .medium,
            duration_hours: "8",
            format: .group,
            included: "Guide\nTransfer\nHot tea",
            not_included: "Gear rental\nPersonal expenses",
            what_to_bring: "Thermal underwear\nWarm jacket and trousers\nWarm gloves and hat\nWinter boots\nSunglasses\nThermos",
            days: nil
        ),
    ]

    private static let ky: [TourTemplate] = [
        TourTemplate(
            id: "horse",
            emoji: "🐎",
            title: "Ат менен тур",
            hint: "Эмне алуу керек, күн сайын программа",
            categorySlugs: ["horse-tours", "horse", "horseback"],
            difficulty: .medium,
            duration_hours: "72",
            format: .group,
            included: "Ат жана ат жабдыктары\nГид-жол көрсөтүүчү\nБоз үйдө түнөө\nПрограмма боюнча тамак\nБишкектен барып-келүү трансфери",
            not_included: "Жеке чыгымдар\nАлкоголь",
            what_to_bring: "Ат минүүгө ыңгайлуу шым\nЖылуу куртка жана баш кийим\nЖамгырдан сактоочу плащ\nКүндөн коргоочу крем жана көз айнек\nБаш кийим\nМаңдайга тагылуучу фонарь\nЖеке дары кутуча\nНакталай акча",
            days: [
                TourDay(title: "Жол жана аттар менен таанышуу", description: ""),
                TourDay(title: "Ашуудан өтүү", description: ""),
                TourDay(title: "Кайтуу", description: ""),
            ]
        ),
        TourTemplate(
            id: "trek",
            emoji: "🥾",
            title: "Треккинг",
            hint: "Жабдыктар, татаалдыгы",
            categorySlugs: ["hiking", "trekking", "mountain-tours"],
            difficulty: .medium,
            duration_hours: "8",
            format: .group,
            included: "Гид\nТрансфер\nЖолдо жеңил тамак",
            not_included: "Жеке чыгымдар",
            what_to_bring: "Треккинг бут кийими\nРюкзак 20–30 л\nСуу, 1,5 л\nШамалдан сактоочу куртка\nБаш кийим\nКүндөн коргоочу крем\nЖеңил тамак",
            days: nil
        ),
        TourTemplate(
            id: "jeep",
            emoji: "🚙",
            title: "Джип-тур",
            hint: "Маршрут, токтоочу жерлер",
            categorySlugs: ["jeep-tours", "jeep", "auto-tours", "mountain-tours"],
            difficulty: .easy,
            duration_hours: "10",
            format: .group,
            included: "Айдоочусу менен жол тандабас унаа\nКүйүүчү май\nГид",
            not_included: "Түшкү тамак\nЖеке чыгымдар",
            what_to_bring: "Ыңгайлуу кийим\nЖылуу свитер\nКүндөн коргоочу көз айнек\nСуу\nЖеңил тамакка накталай акча",
            days: nil
        ),
        TourTemplate(
            id: "city",
            emoji: "🏙",
            title: "Шаар боюнча",
            hint: "Күн кандай өтөт",
            categorySlugs: ["city-tours", "city", "excursions"],
            difficulty: .easy,
            duration_hours: "4",
            format: .group,
            included: "Гид\nКирүү билеттери",
            not_included: "Түшкү тамак\nТакси",
            what_to_bring: "Ыңгайлуу бут кийим\nСуу\nБаш кийим",
            days: nil
        ),
        TourTemplate(
            id: "ethno",
            emoji: "🪶",
            title: "Этно жана маданият",
            hint: "Мастер-класстар, боз үйлөр",
            categorySlugs: ["nomad-life", "ethno", "culture"],
            difficulty: .easy,
            duration_hours: "8",
            format: .group,
            included: "Гид\nМастер-класс\nУлуттук түшкү тамак\nТрансфер",
            not_included: "Сувенирлер",
            what_to_bring: "Ыңгайлуу кийим\nФотоаппарат\nСувенирлерге накталай акча",
            days: nil
        ),
        TourTemplate(
            id: "winter",
            emoji: "❄️",
            title: "Кышкы тур",
            hint: "Жылуу кийим, лыжа",
            categorySlugs: ["winter-tours", "winter", "ski"],
            difficulty: .medium,
            duration_hours: "8",
            format: .group,
            included: "Гид\nТрансфер\nЫсык чай",
            not_included: "Жабдыктарды ижарага алуу\nЖеке чыгымдар",
            what_to_bring: "Термо ич кийим\nЖылуу куртка жана шым\nЖылуу кол кап жана баш кийим\nКышкы бут кийим\nКүндөн коргоочу көз айнек\nТермос",
            days: nil
        ),
    ]
}

import SwiftUI

/// Sample data for the previews of the section. The tours, names and texts
/// are examples; the articles' texts are placeholders, not advice.
@MainActor
enum HikeSamples {
    static let guides: [HikeGuide] = [
        HikeGuide(
            id: "g1", slug: "layers", category: "clothing", sortOrder: 1, title: "Пример: как одеться",
            summary: "Короткое описание статьи в одно-два предложения.",
            body: [
                .paragraph("Пример абзаца. Настоящий текст владелец пишет в админке сайта."),
                .heading("Пример подзаголовка"),
                .list(["Пример пункта", "Ещё один пункт", "И ещё один"]),
            ],
            updatedAt: "2026-12-18T03:38:37.248+00:00"
        ),
        HikeGuide(
            id: "g2", slug: "backpack", category: "gear", sortOrder: 1, title: "Пример: что положить в рюкзак",
            summary: "Короткое описание статьи.", body: [.steps(["Первый шаг", "Второй шаг", "Третий шаг"])]
        ),
        HikeGuide(
            id: "g3", slug: "lost", category: "safety", sortOrder: 1, title: "Пример: статья о безопасности",
            summary: "У статей этого раздела сверху стоит кнопка вызова спасателей.",
            body: [
                .paragraph("Пример абзаца. Текст статьи о безопасности проверяет гид, спасатель или врач."),
                .steps(["Пример первого шага", "Пример второго шага"]),
                .warning("Пример предупреждения: так выглядит заметная плашка."),
            ],
            reviewedBy: "Имя проверившего"
        ),
        HikeGuide(
            id: "g4", slug: "water", category: "tips", sortOrder: 1, title: "Example: an article without a translation",
            summary: "Shown in Russian with a note when there is no translation.", body: [.paragraph("Sample paragraph.")],
            lang: "en"
        ),
    ]

    static let trips: [HikeTrip] = [
        HikeTrip(
            bookingID: "b1", status: "accepted", date: "2027-07-12", people: 2, tourSlug: "ala-archa",
            tourTitle: "Ала-Арча: ледник Ак-Сай", startPoint: "Бишкек, площадь Ала-Тоо", organizer: "Айбек (пример)",
            days: [
                .init(number: 1, title: "Подъём к водопаду", text: "Тропа вдоль реки, обед на поляне."),
                .init(number: 2, title: "Ледник и спуск", text: nil),
            ],
            bring: ["Треккинговые ботинки", "Дождевик", "Вода, 1,5 литра", "Паспорт"]
        ),
        HikeTrip(bookingID: "b2", status: "new", date: "2027-08-03", people: 1, tourSlug: "son-kul", tourTitle: "Сон-Куль верхом"),
    ]

    static let saved: [SavedTourSnapshot] = [
        SavedTourSnapshot(
            content: SavedTourContent(
                id: "t1", slug: "kol-tor", language: "ru", title: "Озеро Кёль-Тор", summary: nil, text: nil,
                regionName: "Чуйская область", places: [], durationHours: 10, difficulty: "medium", format: "group",
                priceSom: 2200, minParticipants: nil, maxParticipants: nil, minAge: nil, startPoint: nil, endPoint: nil,
                days: [], included: [], notIncluded: [], whatToBring: [], requirements: nil, organizerName: nil,
                organizerWhatsApp: nil, departures: [], allowsCustomDate: false
            ),
            savedAt: Date(), photos: []
        ),
    ]

    static func model() -> HikeModel {
        HikeModel(
            guides: guides, trips: trips,
            notes: ["b1": HikeTripNote(bookingID: "b1", ticks: [HikeChecklist.key(day: 1)], meetingMinutes: 7 * 60 + 30)],
            saved: saved,
            state: HikeGuidesState(language: "ru", version: "v", syncedAt: Date(), fullAt: Date())
        )
    }
}

extension View {
    /// What the section's screens read from the environment.
    @MainActor func hikePreviewEnvironment() -> some View {
        environment(Navigator())
            .environment(SessionStore.shared)
            .environment(SignInGate.shared)
            .environment(Reachability.shared)
    }
}

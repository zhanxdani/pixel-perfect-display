import SwiftUI

/// Sample data for the previews of the section's screens. Not a real person
/// among them.
enum ChatSamples {
    private static func message(_ id: String, mine: Bool, _ body: String, minutesAgo: Double, flags: [String]? = nil, team: Bool? = nil) -> ChatMessage {
        ChatMessage(
            id: id,
            mine: mine,
            body: body,
            created_at: ISO8601DateFormatter().string(from: Date().addingTimeInterval(-minutesAgo * 60)),
            flags: flags,
            team: team
        )
    }

    static var bookingThread: ChatThread {
        ChatThread(
            key: .booking("7e100000-0000-4000-8000-000000000001"),
            title: "Азамат, гид",
            avatar: nil,
            otherID: nil,
            role: "tourist",
            closed: nil,
            otherReadAt: ISO8601DateFormatter().string(from: Date().addingTimeInterval(-60)),
            messages: [
                message("1", mine: true, "Здравствуйте! Нужны ли свои палатки?", minutesAgo: 60 * 26),
                message("2", mine: false, "Добрый день! Палатки наши. Сбор в 07:30 у Филармонии, возьмите термос.", minutesAgo: 60 * 25),
                message("3", mine: false, "Предоплату можно перевести на карту.", minutesAgo: 30, flags: ["card"]),
                message("4", mine: true, "Хорошо, спасибо!", minutesAgo: 5),
            ]
        )
    }

    static var teamThread: ChatThread {
        ChatThread(
            key: .team,
            title: nil,
            avatar: nil,
            otherID: nil,
            role: nil,
            closed: nil,
            otherReadAt: nil,
            messages: [
                message("1", mine: true, "Не пришли очки за поход на Чункурчак.", minutesAgo: 120),
                message("2", mine: false, "Проверили: очки начислены. Спасибо, что написали!", minutesAgo: 90, team: true),
            ]
        )
    }

    static var rows: [ChatRow] {
        let now = Date()
        func at(_ hoursAgo: Double) -> String { ISO8601DateFormatter().string(from: now.addingTimeInterval(-hoursAgo * 3600)) }
        return [
            ChatRow(key: .team, title: nil, subtitle: nil, avatar: nil, preview: "Очки за поход на Чункурчак начислены", previewMine: false, lastAt: at(24 * 6), unread: 0, organizerSide: false),
            ChatRow(key: .booking("1"), title: "Азамат, гид", subtitle: "Озеро Ала-Куль", avatar: nil, preview: "Сбор в 07:30 у Филармонии, возьмите термос", previewMine: false, lastAt: at(1), unread: 2, organizerSide: false),
            ChatRow(key: .booking("2"), title: "Nomad Trails", subtitle: "Кёль-Суу", avatar: nil, preview: "Заявку подтвердили, ждём вас", previewMine: false, lastAt: at(26), unread: 0, organizerSide: false),
            ChatRow(key: .friend("aigerim"), title: "Айгерим Т.", subtitle: nil, avatar: nil, preview: "Фото с перевала отправлю вечером", previewMine: true, lastAt: at(24 * 3), unread: 0, organizerSide: false),
        ]
    }

    static var feed: [FeedItem] {
        let now = ISO8601DateFormatter().string(from: Date().addingTimeInterval(-1800))
        let person = ChatPerson(id: "1", username: "aigerim", name: "Айгерим Т.", first_name: "Айгерим", avatar_url: nil)
        let tour = FeedItem.Tour(slug: "ala-kul", title: "Озеро Ала-Куль")
        return [
            FeedItem(id: "1", kind: "trip_invite", created_at: now, read_at: nil, actor: person, tour: tour, trip: .init(code: "ABC123"), data: nil),
            FeedItem(id: "2", kind: "friend_accepted", created_at: now, read_at: nil, actor: person, tour: nil, trip: nil, data: nil),
            FeedItem(
                id: "3", kind: "xp", created_at: now, read_at: now, actor: nil, tour: nil, trip: nil,
                data: .object(["event": .string("claim_decided"), "status": .string("approved"), "xp": .number(120), "path": .string("/account/xp")])
            ),
        ]
    }
}

extension View {
    /// What the section's screens read from the environment, for a preview.
    @MainActor
    func chatsPreview() -> some View {
        environment(Navigator())
            .environment(SessionStore.shared)
            .environment(SignInGate.shared)
            .environment(Reachability.shared)
            .environment(Outbox.shared)
    }
}

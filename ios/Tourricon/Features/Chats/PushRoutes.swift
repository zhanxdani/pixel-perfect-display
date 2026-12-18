import Foundation

/// Where a tapped notification leads (docs/push.md, «Что приходит на
/// телефон»): the `route` of its payload names a screen of the app; `path` is
/// the site's page for everything the app has no screen for. A route name the
/// app does not know opens `path` too: new names will be added.
enum PushRoutes {
    static func target(payload: Data) -> RouteTarget {
        target(JSONValue.parse(payload))
    }

    static func target(_ payload: JSONValue) -> RouteTarget {
        let route = payload["route"]
        let booking = route["booking_id"].string
        switch route["name"].string {
        case "chat":
            if let booking {
                return .route(.bookingChat(id: booking, organizer: route["role"].string == "organizer"))
            }
        case "booking":
            if let booking { return .route(.booking(id: booking)) }
        case "organizer_booking":
            if let booking { return .route(.web(path: "/organizer/bookings?id=\(escaped(booking))")) }
        case "tour":
            if let slug = route["slug"].string {
                // The tour's page opens the form with that departure; the route has no place for it.
                if let departure = route["departure_id"].string {
                    return .route(.web(path: "/tours/\(escaped(slug))?departure=\(escaped(departure))"))
                }
                return .route(.tour(slug: slug))
            }
        case "battle":
            return page(payload) ?? .tab(.battle)
        case "xp":
            return page(payload) ?? .route(.web(path: "/account/xp"))
        case "settings":
            return .route(.notificationSettings)
        default:
            break
        }
        return page(payload) ?? .tab(.chats)
    }

    /// The site's page of the payload, when it is one: a path on the site, not an address elsewhere.
    private static func page(_ payload: JSONValue) -> RouteTarget? {
        guard let path = payload["path"].string, path.hasPrefix("/"), !path.hasPrefix("//") else { return nil }
        return RouteParser.parse(path: path)
    }

    /// The conversation a notification is about, to refresh it and to keep a
    /// banner off the screen that already shows it.
    static func chat(_ payload: JSONValue) -> ChatKey? {
        guard payload["route"]["name"].string == "chat",
              let booking = payload["route"]["booking_id"].string else { return nil }
        return .booking(booking)
    }

    static func escaped(_ part: String) -> String {
        var allowed = CharacterSet.urlPathAllowed
        allowed.remove(charactersIn: "/?#&=+")
        return part.addingPercentEncoding(withAllowedCharacters: allowed) ?? part
    }
}

/// Which of Apple's two push services a build's token belongs to
/// (`p_environment` of register_push_device): a build from Xcode gets a
/// sandbox token, TestFlight and the App Store a production one. A wrong
/// value makes Apple refuse the token.
enum PushEnvironment {
    static var current: String {
        #if targetEnvironment(simulator)
        return "sandbox"
        #else
        let provision = Bundle.main.url(forResource: "embedded", withExtension: "mobileprovision")
            .flatMap { try? Data(contentsOf: $0) }
            .map { String(decoding: $0, as: Unicode.ASCII.self) }
        return from(provision: provision)
        #endif
    }

    /// A build signed for development carries a profile that says so; a build
    /// from the store carries no profile at all.
    static func from(provision: String?) -> String {
        guard let provision, let key = provision.range(of: "<key>aps-environment</key>") else { return "production" }
        let rest = provision[key.upperBound...]
        guard let open = rest.range(of: "<string>"), let close = rest.range(of: "</string>"),
              open.upperBound <= close.lowerBound else { return "production" }
        return rest[open.upperBound ..< close.lowerBound] == "development" ? "sandbox" : "production"
    }
}

/// Reminders of an accepted trip, set on the phone itself (docs/push.md,
/// «Время встречи для напоминаний»): the evening before and the morning of
/// the day. The database keeps the day and no meeting time, so «за два часа»
/// is not possible yet. They ring without a network.
enum TripReminders {
    struct Planned: Equatable {
        /// "trip:<booking>:eve" or "trip:<booking>:day": setting it again replaces it.
        var id: String
        var bookingID: String
        var fire: DateComponents
        var isEve: Bool
        var tour: String
        var place: String?
    }

    static let prefix = "trip:"
    static let eveHour = 19
    static let dayHour = 7

    /// The trips are days in Bishkek, and so are the hours of the reminders.
    static var calendar: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = ChatsText.bishkek
        return calendar
    }

    static func plan(_ trips: [TripReminder], now: Date, calendar: Calendar = TripReminders.calendar) -> [Planned] {
        var planned: [Planned] = []
        for trip in trips {
            guard var day = ChatDate.day(trip.date) else { continue }
            day.timeZone = calendar.timeZone
            guard let start = calendar.date(from: day) else { continue }
            let moments: [(Bool, Date?)] = [
                (true, calendar.date(byAdding: DateComponents(day: -1, hour: eveHour), to: start)),
                (false, calendar.date(byAdding: DateComponents(hour: dayHour), to: start)),
            ]
            for (isEve, moment) in moments {
                guard let moment, moment > now else { continue }
                var fire = calendar.dateComponents([.year, .month, .day, .hour, .minute], from: moment)
                fire.timeZone = calendar.timeZone
                planned.append(Planned(
                    id: "\(prefix)\(trip.booking_id):\(isEve ? "eve" : "day")",
                    bookingID: trip.booking_id,
                    fire: fire,
                    isEve: isEve,
                    tour: trip.tour?.title ?? "",
                    place: trip.start_point.flatMap { $0.isEmpty ? nil : $0 }
                ))
            }
        }
        // The system keeps 64 pending notifications for an app; the nearest come first.
        return Array(planned.sorted { ($0.fire.date(in: calendar) ?? .distantFuture) < ($1.fire.date(in: calendar) ?? .distantFuture) }.prefix(40))
    }
}

private extension DateComponents {
    func date(in calendar: Calendar) -> Date? { calendar.date(from: self) }
}

import Foundation
import UserNotifications

/// «Как прошёл тур?» in the evening of the day after a trip. The server asks
/// for a review once somebody has marked the trip as done; when nobody has, no
/// one would ask, so the phone does. It rings without a network.
enum ReviewReminders {
    struct Planned: Equatable {
        /// "review:<booking>": setting it again replaces it.
        var id: String
        var bookingID: String
        /// The moment in Bishkek's wall time.
        var fire: DateComponents
        var tour: String
    }

    static let prefix = "review:"
    static let hour = 18
    /// The system keeps 64 pending notifications for the whole app; the other
    /// sections set up to 50 of them.
    static let limit = 5

    static func plan(
        _ trips: [ReviewTrip], reviewed: Set<String>, later: Set<String>, now: Date, calendar: Calendar = HikeDates.calendar
    ) -> [Planned] {
        trips.compactMap { trip -> (Date, Planned)? in
            guard trip.needsCompletion, !reviewed.contains(trip.id), !later.contains(trip.id), let over = trip.over,
                  let moment = calendar.date(byAdding: .hour, value: hour, to: over), moment > now else { return nil }
            var fire = calendar.dateComponents([.year, .month, .day, .hour, .minute], from: moment)
            fire.timeZone = calendar.timeZone
            return (moment, Planned(id: prefix + trip.id, bookingID: trip.id, fire: fire, tour: trip.title))
        }
        .sorted { $0.0 < $1.0 }
        .prefix(limit)
        .map(\.1)
    }
}

/// Puts the plan into the system. The «Чаты» section owns notifications: it
/// calls this when it sets its own reminders of trips, and says whether the
/// person wants them (ChatsPush.scheduleTripReminders).
@MainActor
enum ReviewReminderCenter {
    static func refresh(account: String?, wanted: Bool) async {
        guard wanted else { return clear() }
        let model = ReviewsModel.shared
        // No answer: what is set stays.
        guard await model.load(account: account, force: true) else { return }
        let planned = ReviewReminders.plan(model.trips, reviewed: Set(model.reviews.keys), later: model.later, now: Date())
        let center = UNUserNotificationCenter.current()
        let keep = Set(planned.map(\.id))
        let old = await center.pendingNotificationRequests().map(\.identifier)
            .filter { $0.hasPrefix(ReviewReminders.prefix) && !keep.contains($0) }
        center.removePendingNotificationRequests(withIdentifiers: old)
        for reminder in planned {
            // Signed out meanwhile: `clear` has run, and nobody would take this one away.
            guard PhoneOwner().person == account else { return }
            let content = UNMutableNotificationContent()
            content.title = ReviewText.string("ask.title")
            content.body = ReviewText.string("reminder.body", ["tour": reminder.tour])
            content.sound = .default
            content.threadIdentifier = "booking:\(reminder.bookingID)"
            // A tap opens the booking, and the question is at its top.
            content.userInfo = [
                "kind": "review_reminder",
                "route": ["name": "booking", "booking_id": reminder.bookingID],
                "path": "/account/bookings?id=\(reminder.bookingID)",
            ]
            let trigger = UNCalendarNotificationTrigger(dateMatching: reminder.fire, repeats: false)
            try? await center.add(UNNotificationRequest(identifier: reminder.id, content: content, trigger: trigger))
        }
    }

    static func remove(bookingID: String) {
        UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: [ReviewReminders.prefix + bookingID])
    }

    static func clear() {
        UNUserNotificationCenter.current().getPendingNotificationRequests { requests in
            let ours = requests.map(\.identifier).filter { $0.hasPrefix(ReviewReminders.prefix) }
            UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: ours)
        }
    }
}

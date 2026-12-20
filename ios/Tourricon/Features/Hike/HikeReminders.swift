import Foundation
import UserNotifications

/// The tab's own reminder: two hours before the meeting time the person
/// entered for a confirmed trip. It is set on the phone and rings without a
/// network.
///
/// The reminders by the day («накануне» and «утром») belong to the «Чаты»
/// section (TripReminders, ids «trip:…») and are not repeated here: the
/// database keeps no meeting time, so an exact one exists only on the phone
/// where the person wrote it down (docs/ios-native-plan.md, «Раздел „В походе“»).
enum HikeReminders {
    struct Planned: Equatable {
        /// "hike:<booking>:2h": setting it again replaces it.
        var id: String
        var bookingID: String
        /// The moment in Bishkek's wall time.
        var fire: DateComponents
        /// Minutes from midnight in Bishkek.
        var meetingMinutes: Int
        var tour: String
        var place: String?
    }

    static let prefix = "hike:"
    /// How long before the meeting it rings.
    static let lead: TimeInterval = 2 * 3600
    /// The system keeps 64 pending notifications for the whole app, and the
    /// «Чаты» section sets up to 40 of them.
    static let limit = 10

    /// The reminders that should be pending now: one for every confirmed trip
    /// with a meeting time whose moment is still ahead.
    static func plan(
        _ trips: [HikeTrip], notes: [String: HikeTripNote], now: Date, calendar: Calendar = HikeDates.calendar
    ) -> [Planned] {
        var planned: [(Date, Planned)] = []
        for trip in trips where trip.isConfirmed {
            guard let minutes = notes[trip.bookingID]?.meetingMinutes, (0..<24 * 60).contains(minutes),
                  let start = HikeDates.start(of: trip.date, calendar: calendar),
                  let meeting = calendar.date(byAdding: .minute, value: minutes, to: start) else { continue }
            let moment = meeting.addingTimeInterval(-lead)
            guard moment > now else { continue }
            var fire = calendar.dateComponents([.year, .month, .day, .hour, .minute], from: moment)
            fire.timeZone = calendar.timeZone
            planned.append((moment, Planned(
                id: "\(prefix)\(trip.bookingID):2h", bookingID: trip.bookingID, fire: fire, meetingMinutes: minutes,
                tour: trip.tourTitle, place: trip.startPoint
            )))
        }
        return planned.sorted { $0.0 < $1.0 }.prefix(limit).map(\.1)
    }

    /// Which pending requests to take away: the tab's own that are no longer planned.
    static func stale(pending: [String], planned: [Planned]) -> [String] {
        let keep = Set(planned.map(\.id))
        return pending.filter { $0.hasPrefix(prefix) && !keep.contains($0) }
    }
}

/// Puts the plan into the system. The permission is the «Чаты» section's: the
/// tab reads what the system allows and, while the person was never asked,
/// tells the bridge that now is a good moment (Core/Push/PushBridge.swift).
@MainActor
enum HikeReminderCenter {
    enum Permission: Equatable {
        case allowed, denied, notAsked
    }

    static func permission() async -> Permission {
        switch await UNUserNotificationCenter.current().notificationSettings().authorizationStatus {
        case .authorized, .provisional, .ephemeral: .allowed
        case .notDetermined: .notAsked
        default: .denied
        }
    }

    /// Brings the pending reminders to the plan. Returns what the system allows.
    @discardableResult
    static func apply(_ planned: [HikeReminders.Planned]) async -> Permission {
        let center = UNUserNotificationCenter.current()
        let pending = await center.pendingNotificationRequests().map(\.identifier)
        center.removePendingNotificationRequests(withIdentifiers: HikeReminders.stale(pending: pending, planned: planned))
        let permission = await permission()
        guard !planned.isEmpty else { return permission }
        if permission == .notAsked {
            // The section that owns notifications asks, once; the reminder is
            // set the next time the tab looks (it does when the app comes to the front).
            PushBridge.shared.suggestPermission(after: .booking)
            return permission
        }
        guard permission == .allowed else { return permission }
        for reminder in planned {
            let content = UNMutableNotificationContent()
            content.title = HikeText.string("reminder.title", ["tour": reminder.tour])
            let time = HikeDates.clock(reminder.meetingMinutes)
            content.body = reminder.place.map { HikeText.string("reminder.body.place", ["time": time, "place": $0]) }
                ?? HikeText.string("reminder.body", ["time": time])
            content.sound = .default
            content.threadIdentifier = "booking:\(reminder.bookingID)"
            // A tap opens the «В походе» tab: its own page of the site (AppTab.hike.rootPath).
            content.userInfo = ["kind": "hike_reminder", "path": AppTab.hike.rootPath]
            let trigger = UNCalendarNotificationTrigger(dateMatching: reminder.fire, repeats: false)
            try? await center.add(UNNotificationRequest(identifier: reminder.id, content: content, trigger: trigger))
        }
        return permission
    }

    /// Sign-out: nothing of the person stays pending.
    static func clear() async {
        let center = UNUserNotificationCenter.current()
        let ours = await center.pendingNotificationRequests().map(\.identifier).filter { $0.hasPrefix(HikeReminders.prefix) }
        center.removePendingNotificationRequests(withIdentifiers: ours)
    }
}

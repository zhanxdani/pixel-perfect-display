import ActivityKit
import Foundation
import Observation

/// The tour-day Live Activity (docs/ios-wallet.md, «Живая активность»): on the
/// day of a confirmed booking the lock screen and the Dynamic Island show the
/// countdown to the meeting and the place, then «Тур идёт».
///
/// It is started by the app from the ticket kept on the phone, so the day
/// needs no network. The app cannot touch it while it is not running: the
/// countdown is the system's own, and the change to «Тур идёт» is the content
/// going stale at the meeting time. Updates from the server (APNs) are not
/// built here — they belong to the notifications work («С2»).
@MainActor
@Observable
final class TourDayActivity {
    static let shared = TourDayActivity()

    private static let enabledKey = "wallet.liveActivity.enabled"

    /// The person's own switch; on until they turn it off.
    private(set) var isEnabled: Bool

    func setEnabled(_ on: Bool) {
        guard on != isEnabled else { return }
        isEnabled = on
        UserDefaults.standard.set(on, forKey: Self.enabledKey)
        Task { await sync(with: WalletTickets.shared.tickets) }
    }

    /// The booking whose activity is on the screen now.
    private(set) var runningBookingID: String?

    init() {
        isEnabled = UserDefaults.standard.object(forKey: Self.enabledKey) as? Bool ?? true
    }

    /// The phone allows Live Activities for the app (Settings → Tourricon).
    var isAllowedBySystem: Bool { ActivityAuthorizationInfo().areActivitiesEnabled }

    /// Brings the activity in step with the tickets: starts one for today's
    /// confirmed booking, moves it on, ends what is over or no longer wanted.
    /// Nothing starts without a ticket for today.
    func sync(with tickets: [WalletTicket], now: Date = .now) async {
        let wanted = isEnabled && isAllowedBySystem ? WalletTicket.ofToday(tickets, at: now) : nil
        var kept = false
        for activity in Activity<TourActivityAttributes>.activities {
            guard let ticket = wanted, activity.attributes.bookingID == ticket.booking_id,
                  activity.activityState == .active || activity.activityState == .stale,
                  Self.same(activity.attributes, Self.attributes(of: ticket)), !kept else {
                // Over, cancelled, switched off, changed, or a second one.
                await activity.end(nil, dismissalPolicy: .immediate)
                continue
            }
            kept = true
            let content = Self.content(of: ticket, at: now)
            if activity.content.state != content.state || activity.activityState == .stale {
                await activity.update(content)
            }
        }
        if let ticket = wanted, !kept {
            _ = try? Activity<TourActivityAttributes>.request(attributes: Self.attributes(of: ticket), content: Self.content(of: ticket, at: now), pushType: nil)
        }
        runningBookingID = Activity<TourActivityAttributes>.activities
            .first { $0.activityState == .active || $0.activityState == .stale }?.attributes.bookingID
    }

    /// Ends every activity (the person signed out).
    func endAll() async {
        for activity in Activity<TourActivityAttributes>.activities {
            await activity.end(nil, dismissalPolicy: .immediate)
        }
        runningBookingID = nil
    }

    // MARK: From a ticket to an activity

    /// The activity on the screen still says what the ticket says. Moments are
    /// compared to the second: they went through the system and back.
    static func same(_ a: TourActivityAttributes, _ b: TourActivityAttributes) -> Bool {
        func close(_ x: Date?, _ y: Date?) -> Bool {
            switch (x, y) {
            case (nil, nil): true
            case (let x?, let y?): abs(x.timeIntervalSince(y)) < 1
            default: false
            }
        }
        return a.bookingID == b.bookingID && a.title == b.title && a.place == b.place
            && close(a.meetingAt, b.meetingAt) && close(a.endsAt, b.endsAt) && a.words == b.words
    }

    static func attributes(of ticket: WalletTicket) -> TourActivityAttributes {
        TourActivityAttributes(
            bookingID: ticket.booking_id,
            title: ticket.tour.title,
            place: ticket.meeting.place,
            meetingAt: ticket.meeting.starts_at,
            endsAt: ticket.ends_at,
            words: .init(
                meetingIn: WalletText.string("wallet.activity.meetingIn"),
                onTour: WalletText.string("wallet.activity.onTour"),
                today: WalletText.string("wallet.activity.today"),
                meetingAt: ticket.meeting.time.map { WalletText.string("wallet.activity.meetingAt", ["time": $0]) },
                until: ticket.endTimeText.map { WalletText.string("wallet.activity.until", ["time": $0]) }
            )
        )
    }

    /// The state at `now`. Before the meeting the content goes stale at the
    /// meeting time: that is how «Тур идёт» appears while the app sleeps.
    static func content(of ticket: WalletTicket, at now: Date) -> ActivityContent<TourActivityAttributes.ContentState> {
        let phase = ticket.phase(at: now) ?? .today
        return ActivityContent(
            state: .init(phase: phase),
            staleDate: phase == .waiting ? ticket.meeting.starts_at : nil,
            relevanceScore: 100
        )
    }
}

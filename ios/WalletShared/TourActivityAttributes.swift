import ActivityKit
import Foundation

/// The tour-day Live Activity (docs/ios-wallet.md): what the app hands to the
/// system when it starts one, and what the widget extension draws from. This
/// file is the only one both targets compile.
///
/// Everything is known when the activity starts, from the ticket kept on the
/// phone: nothing comes over the network on the day. The words are put in by
/// the app (Wallet.strings), so the extension carries no texts of its own.
struct TourActivityAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        enum Phase: String, Codable, Hashable {
            /// Before the meeting: the countdown and the place.
            case waiting
            /// «Тур идёт».
            case onTour
            /// The organizer gave no hour: «Сегодня тур» and the place.
            case today
        }

        var phase: Phase
    }

    /// The words the extension shows, in the app's language.
    struct Words: Codable, Hashable {
        /// «Сбор через»
        var meetingIn: String
        /// «Тур идёт»
        var onTour: String
        /// «Сегодня тур»
        var today: String
        /// «Сбор в 07:30», or nil when the organizer gave no hour.
        var meetingAt: String?
        /// «до 17:30», or nil when the end is not known.
        var until: String?
    }

    var bookingID: String
    var title: String
    /// The meeting point as the organizer wrote it.
    var place: String?
    /// The moment people gather; nil when the organizer gave no hour.
    var meetingAt: Date?
    /// The moment the tour ends; nil when it is not known.
    var endsAt: Date?
    var words: Words

    /// The phase to draw: the state the app set, moved on by the clock. The
    /// app cannot update the activity while it is not running, so it marks the
    /// content stale at the meeting time and the system redraws it then.
    func phase(_ state: ContentState, isStale: Bool) -> ContentState.Phase {
        state.phase == .waiting && isStale ? .onTour : state.phase
    }

    /// The booking's page: a tap on the activity opens it in the app.
    var link: URL? { URL(string: "https://tourricon.com/account/bookings?id=\(bookingID)") }
}

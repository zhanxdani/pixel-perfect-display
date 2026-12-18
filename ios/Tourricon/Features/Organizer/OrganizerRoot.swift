import Observation
import SwiftUI

/// The organizer's cabinet (docs/ios-native-plan.md, step 5). It is opened
/// from «Профиль» through a route; there is no organizer tab.
///
/// The app's own screens: the overview, the bookings, «Мои туры», from a tour
/// its departures, their participants and its statistics, the tour's form,
/// the reviews, the reply templates and the organizer's profile. Messages are
/// still the site's page.
struct OrganizerRoot: View {
    let part: OrganizerRoute

    var body: some View {
        switch part {
        case .dashboard:
            OrganizerGate { organizer in OrganizerHomeScreen(organizer: organizer) }
        case .bookings:
            OrganizerGate { organizer in OrganizerBookingsScreen(organizer: organizer) }
        case .tours:
            OrganizerGate { organizer in OrganizerToursScreen(organizer: organizer) }
        case .tour(let id):
            OrganizerGate { organizer in TourEditorScreen(organizer: organizer, tourID: id) }
        case .reviews:
            OrganizerGate { organizer in OrganizerReviewsScreen(organizer: organizer) }
        case .profile:
            OrganizerGate { organizer in
                OrganizerProfileScreen(
                    organizer: organizer,
                    userID: SessionStore.shared.user?.id.uuidString.lowercased() ?? ""
                )
            }
        case .messages:
            WebScreen(path: part.path)
        }
    }
}

/// The site's pages the cabinet still opens.
enum OrganizerPaths {
    static let newTour = "/organizer/tours/new"
    static let onboarding = "/organizer/onboarding"

    static func edit(tourID: String) -> String { "/organizer/tours/\(tourID)/edit" }
    /// The chat of a booking on the organizer's side (docs/booking-chat.md).
    static func chat(bookingID: String) -> String { "/organizer/bookings?chat=\(bookingID)" }
}

/// What the tour's form is opened for.
enum EditorTarget: Hashable {
    case new
    case tour(String)

    var tourID: String? {
        if case .tour(let id) = self { return id }
        return nil
    }
}

// MARK: - Who is here

/// What every screen of the cabinet needs to know first: the organizer's
/// profile and the site's switches. One for the app, read again when another
/// person signs in.
@MainActor
@Observable
final class OrganizerCabinet {
    static let shared = OrganizerCabinet()

    enum State: Equatable {
        case loading
        case ready(OrganizerProfile)
        /// Signed in, but not an organizer yet.
        case notOrganizer
        case failed(String)
    }

    private(set) var state: State = .loading
    private(set) var flags: [String: SiteFlagValue] = [:]
    private(set) var isStaff = false
    @ObservationIgnored private var loadedFor: String?

    func isOn(_ flag: String) -> Bool {
        FlagRules.isOn(flags[flag], isStaff: isStaff, language: AppConfig.language)
    }

    func load(userID: String?, force: Bool = false) async {
        guard let userID else {
            loadedFor = nil
            state = .loading
            return
        }
        if !force, loadedFor == userID, case .ready = state { return }
        if loadedFor != userID { state = .loading }
        do {
            let profile = try await rpc(GetMyOrganizerProfile()).first
            // The switches never stop the cabinet: without them the parts
            // behind a switch stay closed.
            async let staff = OrganizerReads.isStaff(userID: userID)
            let flags = try? await rpc(OrganizerSiteFlags())
            self.flags = flags ?? [:]
            self.isStaff = await staff
            loadedFor = userID
            state = profile.map(State.ready) ?? .notOrganizer
        } catch {
            if case .ready = state, loadedFor == userID { return }
            state = .failed(OrgText.error(error, .tour))
        }
    }
}

/// Lets a screen of the cabinet in only for an organizer: a guest is asked to
/// sign in, a traveller is offered to become an organizer (the site's own
/// form), and a failure can be tried again.
struct OrganizerGate<Content: View>: View {
    @ViewBuilder var content: (OrganizerProfile) -> Content

    @Environment(Navigator.self) private var navigator
    private var session: SessionStore { SessionStore.shared }
    private var cabinet: OrganizerCabinet { OrganizerCabinet.shared }

    private var userID: String? { session.user?.id.uuidString.lowercased() }

    var body: some View {
        Group {
            if !session.isReady {
                LoadingState()
            } else if !session.isSignedIn {
                EmptyState(
                    title: "gate.guest.title",
                    message: "gate.guest.text",
                    symbol: "briefcase",
                    table: OrgText.table,
                    actionTitle: "gate.guest.signIn",
                    action: { SignInGate.shared.signIn() }
                )
            } else {
                switch cabinet.state {
                case .loading:
                    LoadingState()
                case .ready(let organizer):
                    content(organizer)
                case .notOrganizer:
                    EmptyState(
                        title: "gate.become.title",
                        message: "gate.become.text",
                        symbol: "briefcase",
                        table: OrgText.table,
                        actionTitle: "gate.become.action",
                        action: { navigator.open(.web(path: OrganizerPaths.onboarding)) }
                    )
                case .failed(let text):
                    OrganizerFailure(text: text) { Task { await cabinet.load(userID: userID, force: true) } }
                }
            }
        }
        .background(Theme.background)
        .task(id: userID) {
            // Photos that waited for a network through a restart go from here on.
            TourPhotoShelf.shared.register()
            await cabinet.load(userID: userID)
        }
    }
}

/// «Не удалось загрузить» with the reason already in the person's language.
struct OrganizerFailure: View {
    let text: String
    var retry: () -> Void

    var body: some View {
        VStack(spacing: Theme.Space.l) {
            Image(systemName: "exclamationmark.triangle")
                .font(.system(size: 40))
                .foregroundStyle(Color.accentColor)
                .accessibilityHidden(true)
            Text("state.failed.title", tableName: OrgText.table)
                .font(.title2.weight(.semibold))
                .multilineTextAlignment(.center)
            Text(verbatim: text)
                .font(.body)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
            Button(action: retry) { Text("state.retry") }
                .capsuleButton(.primary)
        }
        .padding(32)
        .frame(maxWidth: 420)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

/// A line under the navigation bar: what just happened or what went wrong.
/// It reads itself to VoiceOver when it appears.
struct OrganizerNotice: Equatable, Error {
    enum Kind { case done, problem }
    var kind: Kind
    var text: String

    static func done(_ text: String) -> OrganizerNotice { OrganizerNotice(kind: .done, text: text) }
    static func problem(_ text: String) -> OrganizerNotice { OrganizerNotice(kind: .problem, text: text) }
}

struct OrganizerNoticeBar: View {
    @Binding var notice: OrganizerNotice?

    var body: some View {
        if let notice {
            HStack(alignment: .firstTextBaseline, spacing: Theme.Space.s) {
                Image(systemName: notice.kind == .done ? "checkmark.circle.fill" : "exclamationmark.circle.fill")
                    .foregroundStyle(notice.kind == .done ? Color.green : Color.red)
                    .accessibilityHidden(true)
                Text(verbatim: notice.text).font(.callout)
                Spacer(minLength: 0)
                Button {
                    self.notice = nil
                } label: {
                    Image(systemName: "xmark").font(.footnote.weight(.semibold))
                        .frame(width: 44, height: 44)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .foregroundStyle(.secondary)
                .accessibilityLabel(Text("notice.close", tableName: OrgText.table))
            }
            .padding(.leading, Theme.Space.l)
            .glass(in: RoundedRectangle(cornerRadius: Theme.Radius.control, style: .continuous))
            .onAppear { UIAccessibility.post(notification: .announcement, argument: notice.text) }
            .onChange(of: notice) { _, new in
                UIAccessibility.post(notification: .announcement, argument: new.text)
            }
        }
    }
}

/// «Нет сети»: the screen shows what it has, and changes wait for the network.
struct OrganizerOfflineLine: View {
    var text: String = OrgText.s("offline.line")

    var body: some View {
        Label {
            Text(verbatim: text).font(.footnote)
        } icon: {
            Image(systemName: "wifi.slash")
        }
        .foregroundStyle(.secondary)
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, Theme.Space.xs)
    }
}

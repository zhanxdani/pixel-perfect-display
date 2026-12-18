import Observation
import SwiftUI

/// The bookings on the organizer's tours and what is known around them.
@MainActor
@Observable
final class OrganizerBookingsModel {
    enum State: Equatable {
        case loading, ready
        case failed(String)
    }

    private(set) var state: State = .loading
    private(set) var bookings: [OrganizerBooking] = []
    /// The departures of the bookings that are on one, by the departure's id.
    private(set) var departures: [String: OrganizerDeparture] = [:]
    /// Unread chat messages by booking.
    private(set) var unread: [String: Int] = [:]
    /// The bookings an action is running for.
    private(set) var busy: Set<String> = []
    private(set) var isOffline = false

    let organizerID: String

    init(organizerID: String, sample: [OrganizerBooking]? = nil, departures: [String: OrganizerDeparture] = [:]) {
        self.organizerID = organizerID
        if let sample {
            bookings = BookingRules.sorted(sample)
            self.departures = departures
            state = .ready
            isSample = true
        }
    }

    @ObservationIgnored private var isSample = false

    func count(_ filter: BookingFilter) -> Int {
        BookingRules.filtered(bookings, by: filter).count
    }

    func load() async {
        guard !isSample else { return }
        do {
            let fresh = try await OrganizerReads.bookings(organizerID: organizerID)
            bookings = BookingRules.sorted(fresh)
            isOffline = false
            state = .ready
        } catch {
            isOffline = RpcFailure.isOffline(error)
            // What is on the screen stays: a failed refresh does not empty it.
            if state != .ready { state = .failed(OrgText.error(error, .booking)) }
            return
        }
        unread = (try? await rpc(MyChatUnread()))?.by_booking ?? [:]
        await loadDepartures()
    }

    /// «Свободно 4 места» needs the departure of a booking that waits for an
    /// answer or is confirmed.
    private func loadDepartures() async {
        let tourIDs = bookings
            .filter { $0.departure_id != nil && ($0.status == .new || $0.status == .accepted) }
            .compactMap { $0.tour?.id }
        guard !tourIDs.isEmpty else { return }
        let byTour = await OrganizerReads.departures(tourIDs: tourIDs)
        var byID: [String: OrganizerDeparture] = [:]
        for entry in byTour.values {
            for departure in entry.departures { byID[departure.id] = departure }
        }
        departures = byID
    }

    /// Changes a booking's status. Answers the text of a failure, or nil.
    func change(_ booking: OrganizerBooking, to status: BookingStatus, reason: String? = nil) async -> String? {
        guard !isSample else { return nil }
        busy.insert(booking.id)
        defer { busy.remove(booking.id) }
        do {
            _ = try await rpc(
                ChangeBookingStatus(booking_id: booking.id, new_status: status.rawValue, reason: reason)
            )
        } catch {
            return OrgText.error(error, .booking)
        }
        OrganizerNotifications.kick()
        await load()
        return nil
    }
}

/// «Заявки»: new ones first, an answer in one tap.
struct OrganizerBookingsScreen: View {
    let organizer: OrganizerProfile

    @Environment(Navigator.self) private var navigator
    @Environment(\.openURL) private var openURL
    @State private var model: OrganizerBookingsModel
    @State private var filter: BookingFilter = .new
    @State private var notice: OrganizerNotice?
    @State private var reasonFor: ReasonRequest?
    @State private var details: OrganizerBooking?

    struct ReasonRequest: Identifiable {
        let booking: OrganizerBooking
        let status: BookingStatus
        var id: String { booking.id + status.rawValue }
    }

    init(organizer: OrganizerProfile, model: OrganizerBookingsModel? = nil) {
        self.organizer = organizer
        _model = State(initialValue: model ?? OrganizerBookingsModel(organizerID: organizer.id))
    }

    var body: some View {
        Group {
            switch model.state {
            case .loading:
                LoadingState()
            case .failed(let text):
                OrganizerFailure(text: text) { Task { await model.load() } }
            case .ready:
                list
            }
        }
        .background(Theme.background)
        .navigationTitle(Text("bookings.title", tableName: OrgText.table))
        .task { await model.load() }
        .refreshable { await model.load() }
        .sheet(item: $reasonFor) { request in
            ReasonSheet(
                title: OrgText.s(request.status == .rejected ? "reason.reject.title" : "reason.cancel.title"),
                text: OrgText.s("reason.text.tourist"),
                reasons: OrganizerReasons.list(request.status == .rejected ? "reason.reject" : "reason.cancel"),
                submitTitle: OrgText.s("reason.submit")
            ) { reason in
                let failure = await model.change(request.booking, to: request.status, reason: reason)
                if failure == nil {
                    notice = .done(OrgText.s(request.status == .rejected ? "bookings.done.rejected" : "bookings.done.cancelled"))
                }
                return failure
            }
        }
        .sheet(item: $details) { booking in
            BookingDetailsSheet(booking: booking, organizerName: organizer.display_name)
        }
    }

    private var shown: [OrganizerBooking] {
        BookingRules.filtered(model.bookings, by: filter)
    }

    private var list: some View {
        ScrollView {
            LazyVStack(spacing: Theme.Space.l) {
                Picker(selection: $filter) {
                    Text(verbatim: OrgText.f("bookings.filter.new", String(model.count(.new)))).tag(BookingFilter.new)
                    Text("bookings.filter.accepted", tableName: OrgText.table).tag(BookingFilter.accepted)
                    Text("bookings.filter.all", tableName: OrgText.table).tag(BookingFilter.all)
                } label: {
                    Text("bookings.filter.label", tableName: OrgText.table)
                }
                .pickerStyle(.segmented)

                if model.isOffline { OrganizerOfflineLine() }
                OrganizerNoticeBar(notice: $notice)

                if model.bookings.isEmpty {
                    EmptyState(
                        title: "bookings.empty.title",
                        message: "bookings.empty.text",
                        symbol: "ticket",
                        table: OrgText.table
                    )
                    .frame(minHeight: 320)
                } else if shown.isEmpty {
                    EmptyState(title: "bookings.empty.filtered", symbol: "line.3.horizontal.decrease", table: OrgText.table)
                        .frame(minHeight: 320)
                } else {
                    ForEach(shown) { booking in
                        BookingCard(
                            booking: booking,
                            departure: booking.departure_id.flatMap { model.departures[$0] },
                            unread: model.unread[booking.id] ?? 0,
                            busy: model.busy.contains(booking.id),
                            open: { details = booking },
                            act: { act($0, on: booking) },
                            write: { write(to: booking) }
                        )
                    }
                }
            }
            .padding(Theme.Space.l)
        }
    }

    private func act(_ status: BookingStatus, on booking: OrganizerBooking) {
        switch status {
        case .rejected, .cancelled:
            reasonFor = ReasonRequest(booking: booking, status: status)
        default:
            Task {
                if let failure = await model.change(booking, to: status) {
                    notice = .problem(failure)
                } else {
                    notice = .done(OrgText.s(status == .accepted ? "bookings.done.accepted" : "bookings.done.completed"))
                }
            }
        }
    }

    /// The chat of the booking when the traveller has an account, WhatsApp
    /// otherwise (docs/booking-chat.md, docs/whatsapp-button.md).
    private func write(to booking: OrganizerBooking) {
        if booking.hasAccount {
            navigator.open(.web(path: OrganizerPaths.chat(bookingID: booking.id)))
        } else if let link = BookingContact.whatsApp(booking, organizerName: organizer.display_name) {
            openURL(link)
        }
    }
}

/// The ready reasons, one per line in Organizer.strings.
enum OrganizerReasons {
    static func list(_ key: String) -> [String] {
        OrgText.s(key).split(separator: "\n").map(String.init)
    }
}

enum BookingContact {
    static func whatsApp(_ booking: OrganizerBooking, organizerName: String) -> URL? {
        // The greeting is in the traveller's language, not the phone's.
        let text = WhatsAppRules.greeting(
            language: booking.language,
            name: booking.contact_name,
            organizer: organizerName,
            tour: booking.tour?.title ?? "",
            date: OrgText.day(booking.desired_date, weekday: false)
        )
        return WhatsAppRules.link(phone: booking.contact_phone, text: text)
    }

    static func call(_ phone: String) -> URL? {
        PhoneRules.digits(phone).flatMap { URL(string: "tel:+\($0)") }
    }
}

// MARK: - A booking's card

struct BookingCard: View {
    let booking: OrganizerBooking
    let departure: OrganizerDeparture?
    let unread: Int
    let busy: Bool
    let open: () -> Void
    let act: (BookingStatus) -> Void
    let write: () -> Void

    private var actions: [BookingStatus] {
        BookingRules.allowedActions(status: booking.status, desiredDate: booking.desired_date, today: OrgText.today())
    }

    private var canWrite: Bool {
        booking.hasAccount || PhoneRules.digits(booking.contact_phone) != nil
    }

    var body: some View {
        GlassCard {
            VStack(alignment: .leading, spacing: Theme.Space.m) {
                Button(action: open) { summary }
                    .buttonStyle(.plain)
                    .accessibilityHint(Text("bookings.card.hint", tableName: OrgText.table))

                if let comment = booking.comment, !comment.isEmpty {
                    Text(verbatim: comment)
                        .font(.callout)
                        .padding(Theme.Space.m)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(
                            Color.primary.opacity(0.05),
                            in: RoundedRectangle(cornerRadius: Theme.Radius.control, style: .continuous)
                        )
                        .accessibilityLabel(Text(verbatim: OrgText.f("bookings.comment.a11y", comment)))
                }

                if let reason = booking.cancel_reason, !reason.isEmpty,
                   booking.status == .rejected || booking.status == .cancelled {
                    Text(verbatim: OrgText.f("bookings.reason", reason))
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                }

                if busy {
                    ProgressView().frame(maxWidth: .infinity, minHeight: 44)
                } else {
                    buttons
                }
            }
        }
    }

    private var summary: some View {
        VStack(alignment: .leading, spacing: Theme.Space.xs) {
            HStack(alignment: .firstTextBaseline) {
                Text(verbatim: booking.contact_name).font(.headline)
                Text(verbatim: OrgText.f("people.short", String(booking.participants_count)))
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                Spacer(minLength: Theme.Space.s)
                if booking.status != .new { StatusPill(text: OrgText.bookingStatus(booking.status), tone: tone) }
            }
            Text(verbatim: booking.tour?.title ?? OrgText.s("bookings.tour.gone"))
                .font(.subheadline)
                .foregroundStyle(.primary)
                .multilineTextAlignment(.leading)
            Text(verbatim: dateLine)
                .font(.footnote)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.leading)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(Rectangle())
    }

    /// «Выезд сб, 20 декабря · свободно 4 места» or «Дата: сб, 20 декабря».
    private var dateLine: String {
        let day = OrgText.day(booking.desired_date)
        guard booking.departure_id != nil else { return OrgText.f("bookings.date.custom", day) }
        var line = OrgText.f("bookings.date.departure", day)
        if let departure, !departure.past {
            line += " · " + (departure.isFull ? OrgText.s("departures.full") : OrgText.plural("seats.free", departure.free))
        }
        return line
    }

    private var tone: StatusPill.Tone {
        switch booking.status {
        case .accepted, .completed: .good
        case .rejected, .cancelled: .bad
        case .new: .accent
        case .other: .neutral
        }
    }

    @ViewBuilder private var buttons: some View {
        // Side by side while the words fit; one under another at large text sizes.
        ViewThatFits(in: .horizontal) {
            HStack(spacing: Theme.Space.s) { buttonRow(fullWidth: false) }
            VStack(spacing: Theme.Space.s) { buttonRow(fullWidth: true) }
        }
    }

    @ViewBuilder private func buttonRow(fullWidth: Bool) -> some View {
        if actions.contains(.accepted) {
            Button { act(.accepted) } label: { Text("bookings.action.accept", tableName: OrgText.table) }
                .capsuleButton(.primary, fullWidth: fullWidth)
        }
        if actions.contains(.completed) {
            Button { act(.completed) } label: { Text("bookings.action.complete", tableName: OrgText.table) }
                .capsuleButton(.primary, fullWidth: fullWidth)
        }
        if actions.contains(.rejected) {
            Button { act(.rejected) } label: { Text("bookings.action.reject", tableName: OrgText.table) }
                .capsuleButton(.secondary, fullWidth: fullWidth)
        }
        if canWrite {
            Button(action: write) {
                HStack(spacing: Theme.Space.xs) {
                    Text(booking.hasAccount ? "bookings.action.write" : "bookings.action.whatsapp", tableName: OrgText.table)
                    if unread > 0 { StatusPill(text: unread > 9 ? "9+" : String(unread), tone: .accent) }
                }
            }
            .capsuleButton(.secondary, fullWidth: fullWidth)
            .accessibilityValue(unread > 0 ? Text(verbatim: OrgText.plural("chat.unread", unread)) : Text(verbatim: ""))
        }
        if actions.contains(.cancelled) {
            Button(role: .destructive) { act(.cancelled) } label: {
                Text("bookings.action.cancel", tableName: OrgText.table)
            }
            .capsuleButton(.secondary, fullWidth: fullWidth)
        }
    }
}

// MARK: - A booking in full

/// Everything about one booking: the contacts, the comment, the history.
struct BookingDetailsSheet: View {
    let booking: OrganizerBooking
    let organizerName: String
    var sampleHistory: [BookingHistoryEntry]?

    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    @State private var history: [BookingHistoryEntry] = []

    init(booking: OrganizerBooking, organizerName: String, sampleHistory: [BookingHistoryEntry]? = nil) {
        self.booking = booking
        self.organizerName = organizerName
        self.sampleHistory = sampleHistory
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: Theme.Space.l) {
                    GlassCard {
                        VStack(alignment: .leading, spacing: Theme.Space.s) {
                            StatusPill(text: OrgText.bookingStatus(booking.status))
                            Text(verbatim: booking.tour?.title ?? OrgText.s("bookings.tour.gone")).font(.headline)
                            line("bookings.details.date", OrgText.day(booking.desired_date))
                            line("bookings.details.people", OrgText.plural("people", booking.participants_count))
                            if let price = booking.tour?.price_kgs {
                                line(
                                    "bookings.details.total",
                                    OrgText.price(price * Double(booking.participants_count))
                                )
                            }
                            line("bookings.details.received", OrgText.dateTime(booking.created_at))
                        }
                    }

                    VStack(alignment: .leading, spacing: Theme.Space.s) {
                        SectionHeader("bookings.details.tourist", table: OrgText.table)
                        GlassCard {
                            VStack(alignment: .leading, spacing: Theme.Space.m) {
                                Text(verbatim: booking.contact_name).font(.headline)
                                if booking.language != "ru" {
                                    Text(verbatim: OrgText.f("bookings.language.hint", OrgText.languageName(booking.language)))
                                        .font(.footnote)
                                        .foregroundStyle(.secondary)
                                }
                                if let call = BookingContact.call(booking.contact_phone) {
                                    Button { openURL(call) } label: {
                                        Label {
                                            Text(verbatim: booking.contact_phone)
                                        } icon: {
                                            Image(systemName: "phone.fill")
                                        }
                                    }
                                    .capsuleButton(.secondary)
                                    .accessibilityLabel(
                                        Text(verbatim: OrgText.f("participants.call.a11y", booking.contact_name))
                                    )
                                    if let link = BookingContact.whatsApp(booking, organizerName: organizerName) {
                                        Button { openURL(link) } label: {
                                            Text("bookings.action.whatsappFull", tableName: OrgText.table)
                                        }
                                        .capsuleButton(.secondary)
                                    }
                                } else {
                                    Text("participants.noPhone", tableName: OrgText.table)
                                        .font(.footnote)
                                        .foregroundStyle(.secondary)
                                }
                                if let email = booking.contact_email, !email.isEmpty {
                                    Text(verbatim: email).font(.callout).textSelection(.enabled)
                                }
                            }
                        }
                    }

                    if let comment = booking.comment, !comment.isEmpty {
                        VStack(alignment: .leading, spacing: Theme.Space.s) {
                            SectionHeader("bookings.details.comment", table: OrgText.table)
                            GlassCard { Text(verbatim: comment).font(.body).textSelection(.enabled) }
                        }
                    }

                    if !history.isEmpty {
                        VStack(alignment: .leading, spacing: Theme.Space.s) {
                            SectionHeader("bookings.history.title", table: OrgText.table)
                            GlassCard {
                                VStack(alignment: .leading, spacing: Theme.Space.m) {
                                    ForEach(history) { entry in historyRow(entry) }
                                }
                            }
                        }
                    }
                }
                .padding(Theme.Space.l)
            }
            .background(Theme.background)
            .navigationTitle(Text("bookings.details.title", tableName: OrgText.table))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button { dismiss() } label: { Text("dialog.close", tableName: OrgText.table) }
                }
            }
        }
        .task {
            if let sampleHistory {
                history = sampleHistory
            } else {
                history = (try? await OrganizerReads.history(bookingID: booking.id)) ?? []
            }
        }
    }

    private func line(_ key: LocalizedStringKey, _ value: String) -> some View {
        HStack(alignment: .firstTextBaseline) {
            Text(key, tableName: OrgText.table).foregroundStyle(.secondary)
            Spacer(minLength: Theme.Space.m)
            Text(verbatim: value).multilineTextAlignment(.trailing)
        }
        .font(.callout)
        .accessibilityElement(children: .combine)
    }

    private func historyRow(_ entry: BookingHistoryEntry) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(verbatim: historyTitle(entry)).font(.callout)
            Text(verbatim: OrgText.dateTime(entry.created_at)).font(.footnote).foregroundStyle(.secondary)
            if let reason = entry.reason, !reason.isEmpty {
                Text(verbatim: OrgText.f("bookings.reason", reason)).font(.footnote).foregroundStyle(.secondary)
            }
        }
        .accessibilityElement(children: .combine)
    }

    /// «Заявка отправлена» for the first line, then «Подтверждена · организатор».
    private func historyTitle(_ entry: BookingHistoryEntry) -> String {
        guard entry.from_status != nil else { return OrgText.s("bookings.history.created") }
        let status = OrgText.bookingStatus(BookingStatus(rawValue: entry.to_status) ?? .other)
        guard let role = entry.changed_by_role, ["tourist", "organizer", "admin"].contains(role) else {
            return status
        }
        return status + " · " + OrgText.s("bookings.history.by.\(role)")
    }
}

#Preview("Bookings") {
    NavigationStack {
        OrganizerBookingsScreen(
            organizer: OrganizerSamples.organizer,
            model: OrganizerBookingsModel(
                organizerID: OrganizerSamples.organizer.id,
                sample: OrganizerSamples.bookings,
                departures: OrganizerSamples.departuresByID
            )
        )
    }
    .environment(Navigator())
}

#Preview("Booking details") {
    BookingDetailsSheet(
        booking: OrganizerSamples.bookings[0],
        organizerName: OrganizerSamples.organizer.display_name,
        sampleHistory: OrganizerSamples.history
    )
}

import Observation
import SwiftUI

/// The person's own bookings (useMyBookings, TouristBookingCard on the site):
/// the list with statuses, and one booking with the organizer's contacts once
/// it is confirmed, «Отменить заявку» and «Тур состоялся».
@MainActor
@Observable
final class MyBookingsModel {
    enum Phase: Equatable {
        case loading, ready
        case failed(offline: Bool)
    }

    private(set) var phase: Phase = .loading
    private(set) var bookings: [TouristBooking] = []
    private(set) var contacts: [String: BookingContacts] = [:]
    /// Bookings whose status is being changed.
    private(set) var busy: Set<String> = []

    init() {}

    /// For previews.
    init(bookings: [TouristBooking], contacts: [String: BookingContacts] = [:]) {
        self.bookings = bookings
        self.contacts = contacts
        phase = .ready
    }

    func load(userID: String?, force: Bool = false) async {
        guard let userID else {
            bookings = []
            contacts = [:]
            phase = .ready
            return
        }
        if phase == .ready, !force { return }
        if bookings.isEmpty { phase = .loading }
        do {
            bookings = try await BookingReads.mine(userID: userID)
            phase = .ready
        } catch {
            if bookings.isEmpty { phase = .failed(offline: RpcFailure.isOffline(error)) }
            return
        }
        // Contacts come only for accepted and completed bookings.
        if let rows = try? await rpc(MyBookingOrganizerContacts()) {
            contacts = Dictionary(rows.map { ($0.booking_id, $0) }, uniquingKeysWith: { first, _ in first })
        }
    }

    func booking(id: String) -> TouristBooking? { bookings.first { $0.id == id } }

    /// Changes a booking's status. Returns the words of a failure.
    func change(_ booking: TouristBooking, to status: String, reason: String? = nil, userID: String?) async -> String? {
        guard !busy.contains(booking.id) else { return nil }
        busy.insert(booking.id)
        defer { busy.remove(booking.id) }
        do {
            _ = try await rpc(ToursChangeBookingStatus(booking_id: booking.id, new_status: status, reason: reason))
            await load(userID: userID, force: true)
            return nil
        } catch {
            return ToursText.failure(error, prefix: "booking.statusErrors")
        }
    }
}

/// «Мои заявки»: every booking of the person, newest first.
struct MyBookingsScreen: View {
    @Environment(Navigator.self) private var navigator
    @Environment(SessionStore.self) private var session
    @State private var model: MyBookingsModel
    /// nil — every status.
    @State private var status: String?

    static let statuses = ["new", "accepted", "completed", "rejected", "cancelled"]

    init() { _model = State(initialValue: MyBookingsModel()) }
    init(model: MyBookingsModel) { _model = State(initialValue: model) }

    private var userID: String? { session.user?.id.uuidString.lowercased() }

    var body: some View {
        Group {
            switch model.phase {
            case .loading:
                LoadingState()
            case .failed(let offline):
                ErrorState(
                    title: offline ? "app.offline.title" : "app.loadError.title",
                    message: offline ? "app.offline.text" : "app.loadError.text",
                    symbol: offline ? "wifi.slash" : "exclamationmark.triangle",
                    table: ToursText.table
                ) {
                    Task { await model.load(userID: userID, force: true) }
                }
            case .ready:
                if model.bookings.isEmpty {
                    ScrollView {
                        VStack(spacing: Theme.Space.xl) {
                            EmptyState(
                                title: "app.bookings.empty.title", message: "app.bookings.empty.text", symbol: "ticket",
                                table: ToursText.table, actionTitle: "catalog.allTours"
                            ) {
                                navigator.show(.tours)
                            }
                            others
                        }
                        .padding(Theme.Space.l)
                    }
                    .refreshable { await model.load(userID: userID, force: true) }
                } else {
                    list
                }
            }
        }
        .background(Theme.background.ignoresSafeArea())
        .navigationTitle(Text(verbatim: ToursText.string("booking.myBookings")))
        .navigationBarTitleDisplayMode(.inline)
        .task(id: userID) { await model.load(userID: userID, force: true) }
    }

    private var list: some View {
        let shown = model.bookings.filter { status == nil || $0.status == status }
        return ScrollView {
            LazyVStack(alignment: .leading, spacing: Theme.Space.m) {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: Theme.Space.s) {
                        ToursChip(title: ToursText.string("booking.filterAll"), isOn: status == nil) { status = nil }
                        ForEach(Self.statuses.filter { name in model.bookings.contains { $0.status == name } }, id: \.self) { name in
                            ToursChip(title: ToursText.string("booking.status.\(name)"), isOn: status == name) {
                                status = status == name ? nil : name
                            }
                        }
                    }
                }
                .accessibilityLabel(Text(verbatim: ToursText.string("booking.filterLabel")))
                ForEach(shown) { booking in
                    Button { navigator.open(.booking(id: booking.id)) } label: { BookingRow(booking: booking) }
                        .buttonStyle(.plain)
                }
                others.padding(.top, Theme.Space.m)
            }
            .padding(Theme.Space.l)
        }
        .refreshable { await model.load(userID: userID, force: true) }
    }

    /// The person's other requests have no screen here: the site's page does.
    private var others: some View {
        RowGroup {
            ListRow("bookings.others", subtitle: "bookings.others.text", symbol: "safari", table: AccountText.table) {
                navigator.open(.web(path: AccountRoute.bookings.path))
            }
        }
    }
}

/// A booking in the list: the tour, the date, the people, the status.
struct BookingRow: View {
    let booking: TouristBooking

    var body: some View {
        HStack(alignment: .top, spacing: Theme.Space.m) {
            TourPhoto(url: ToursImage.url(booking.tour?.cover, width: 300))
                .frame(width: 76, height: 76)
                .clipShape(RoundedRectangle(cornerRadius: Theme.Radius.control, style: .continuous))
            VStack(alignment: .leading, spacing: 6) {
                Text(verbatim: booking.tour?.title ?? ToursText.string("booking.tourUnavailable"))
                    .font(.headline)
                    .multilineTextAlignment(.leading)
                    .lineLimit(2)
                Text(verbatim: BookingRow.facts(booking)).font(.subheadline).foregroundStyle(.secondary)
                StatusPill(text: ToursText.string("booking.status.\(booking.status)"), tone: BookingActions.tone(of: booking.status))
            }
            Spacer(minLength: 0)
            Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(.tertiary).accessibilityHidden(true)
        }
        .padding(Theme.Space.m)
        .background(Theme.surface, in: RoundedRectangle(cornerRadius: Theme.Radius.card, style: .continuous))
        .contentShape(RoundedRectangle(cornerRadius: Theme.Radius.card, style: .continuous))
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isButton)
    }

    /// «12 июля 2027 · 2 чел.»
    static func facts(_ booking: TouristBooking) -> String {
        [
            ToursFormat.longDate(booking.desired_date),
            ToursText.string("booking.people", ["count": String(booking.participants_count)]),
        ].joined(separator: " · ")
    }
}

/// One booking: what was asked for, its status, the organizer's contacts once
/// it is confirmed, and what the traveller can do with it.
struct BookingDetailScreen: View {
    let id: String

    @Environment(Navigator.self) private var navigator
    @Environment(SessionStore.self) private var session
    @Environment(SignInGate.self) private var gate
    @Environment(\.openURL) private var openURL
    @State private var model: MyBookingsModel
    @State private var cancelling = false
    @State private var storyOpen = false
    @State private var notice: String?
    @State private var reviews = ReviewsModel.shared
    @State private var reviewForm: ReviewForm?

    init(id: String) {
        self.id = id
        _model = State(initialValue: MyBookingsModel())
    }

    init(id: String, model: MyBookingsModel) {
        self.id = id
        _model = State(initialValue: model)
    }

    private var userID: String? { session.user?.id.uuidString.lowercased() }

    var body: some View {
        Group {
            if !session.isSignedIn, session.isReady {
                EmptyState(
                    title: "booking.guestTitle", symbol: "person.crop.circle", table: ToursText.table,
                    actionTitle: "booking.login"
                ) {
                    gate.signIn()
                }
            } else {
                switch model.phase {
                case .loading:
                    LoadingState()
                case .failed(let offline):
                    ErrorState(
                        title: offline ? "app.offline.title" : "app.loadError.title",
                        message: offline ? "app.offline.text" : "app.loadError.text",
                        symbol: offline ? "wifi.slash" : "exclamationmark.triangle",
                        table: ToursText.table
                    ) {
                        Task { await model.load(userID: userID, force: true) }
                    }
                case .ready:
                    if let booking = model.booking(id: id) {
                        detail(booking)
                    } else {
                        EmptyState(title: "app.booking.missing", symbol: "ticket", table: ToursText.table)
                    }
                }
            }
        }
        .background(Theme.background.ignoresSafeArea())
        .navigationTitle(Text(verbatim: ToursText.string("app.booking.title")))
        .navigationBarTitleDisplayMode(.inline)
        .task(id: userID) {
            guard userID != nil else { return }
            async let mine = reviews.load(account: userID, force: true)
            await model.load(userID: userID, force: true)
            _ = await mine
        }
        // A review marks a confirmed trip as done.
        .onChange(of: reviews.reviews[id]?.id) { _, review in
            if review != nil, model.booking(id: id)?.status == "accepted" {
                Task { await model.load(userID: userID, force: true) }
            }
        }
        .sheet(item: $reviewForm) { ReviewSheet(trip: $0.trip, model: reviews, rating: $0.rating) }
        .sheet(isPresented: $storyOpen) {
            if let userID { BookingStorySheet(bookingID: id, account: userID) }
        }
        .sheet(isPresented: $cancelling) {
            if let booking = model.booking(id: id) {
                CancelBookingSheet { reason in
                    notice = await model.change(booking, to: "cancelled", reason: reason, userID: userID)
                }
            }
        }
        .alert(notice ?? "", isPresented: Binding(get: { notice != nil }, set: { if !$0 { notice = nil } })) {
            Button(ToursText.string("app.ok"), role: .cancel) {}
        }
    }

    private func detail(_ booking: TouristBooking) -> some View {
        let asked = reviews.ask(bookingID: booking.id)
        return ScrollView {
            VStack(alignment: .leading, spacing: Theme.Space.l) {
                Button {
                    if let slug = booking.tour?.slug, !slug.isEmpty { navigator.open(.tour(slug: slug)) }
                } label: {
                    BookingRow(booking: booking)
                }
                .buttonStyle(.plain)
                .disabled(booking.tour == nil)

                if let asked { ReviewAskCard(trip: asked, form: $reviewForm, namesTour: false) }

                GlassCard {
                    VStack(alignment: .leading, spacing: Theme.Space.m) {
                        line("booking.date", ToursFormat.longDate(booking.desired_date))
                        line("booking.participants", String(booking.participants_count))
                        if let price = booking.tour?.price_kgs, price > 0 {
                            line("app.booking.total", ToursText.string(
                                "booking.total", ["total": ToursFormat.number(price * Double(booking.participants_count))]
                            ))
                            Text(verbatim: ToursText.string("booking.payDirect")).font(.footnote).foregroundStyle(.secondary)
                        }
                        if let comment = booking.comment, !comment.isEmpty { line("booking.comment", comment) }
                        if let reason = booking.cancel_reason, !reason.isEmpty {
                            Text(verbatim: ToursText.string("booking.reasonLabel", ["reason": reason]))
                                .font(.subheadline)
                                .foregroundStyle(.secondary)
                        }
                    }
                }

                if booking.status == "new" {
                    Text(verbatim: ToursText.string("booking.successText")).font(.footnote).foregroundStyle(.secondary)
                }
                if let contacts = model.contacts[booking.id] { contactsCard(contacts) }
                // «Билет в Wallet» and the tour-day Live Activity: the Wallet
                // section's card, which hides itself when it has nothing to offer.
                WalletBookingCard(bookingID: booking.id, status: booking.status)
                if let review = reviews.reviews[booking.id] {
                    MyReviewCard(review: review, trip: reviews.trip(booking.id), model: reviews)
                }

                Button {
                    navigator.open(.bookingChat(id: booking.id, organizer: false))
                } label: {
                    Label { Text(verbatim: ToursText.string("booking.chat.openTourist")) } icon: { Image(systemName: "bubble.left") }
                }
                .capsuleButton(.secondary)

                if booking.status == "completed" {
                    Button { storyOpen = true } label: { Text(verbatim: StoryText.string("open")) }
                        .capsuleButton(asked == nil ? .primary : .secondary)
                }
                if BookingActions.canComplete(status: booking.status, desiredDate: booking.desired_date) {
                    Button {
                        Task { notice = await model.change(booking, to: "completed", userID: userID) }
                    } label: {
                        Text(verbatim: ToursText.string("booking.actions.tourHappened"))
                    }
                    .capsuleButton(asked == nil ? .primary : .secondary)
                    .disabled(model.busy.contains(booking.id))
                }
                if BookingActions.canCancel(status: booking.status) {
                    Button(role: .destructive) { cancelling = true } label: {
                        Text(verbatim: ToursText.string("booking.actions.cancelBooking"))
                    }
                    .capsuleButton(.destructive)
                    .disabled(model.busy.contains(booking.id))
                }
            }
            .padding(Theme.Space.l)
        }
        .refreshable {
            async let mine = reviews.load(account: userID, force: true)
            await model.load(userID: userID, force: true)
            _ = await mine
        }
    }

    private func line(_ key: String, _ value: String) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: Theme.Space.m) {
            Text(verbatim: ToursText.string(key)).foregroundStyle(.secondary)
            Spacer(minLength: Theme.Space.s)
            Text(verbatim: value).multilineTextAlignment(.trailing)
        }
        .font(.subheadline)
        .accessibilityElement(children: .combine)
    }

    private func contactsCard(_ contacts: BookingContacts) -> some View {
        VStack(alignment: .leading, spacing: Theme.Space.s) {
            Text(verbatim: ToursText.string("booking.contacts.title"))
                .font(.footnote.weight(.semibold))
                .textCase(.uppercase)
                .foregroundStyle(.secondary)
                .accessibilityAddTraits(.isHeader)
            GlassCard {
                VStack(alignment: .leading, spacing: Theme.Space.s) {
                    if let name = contacts.organizer_name, !name.isEmpty { Text(verbatim: name).font(.headline) }
                    if let phone = contacts.phone, !phone.isEmpty {
                        contact("booking.contacts.phone", phone, symbol: "phone", address: "tel:\(phone.filter { $0.isNumber || $0 == "+" })")
                    }
                    if let digits = contacts.whatsapp?.filter(\.isNumber), !digits.isEmpty {
                        contact("booking.contacts.whatsapp", "+\(digits)", symbol: "message", address: "https://wa.me/\(digits)")
                    }
                    if let name = contacts.telegram?.trimmingCharacters(in: CharacterSet(charactersIn: "@ ")), !name.isEmpty {
                        contact("booking.contacts.telegram", "@\(name)", symbol: "paperplane", address: "https://t.me/\(name)")
                    }
                }
            }
        }
    }

    private func contact(_ key: String, _ value: String, symbol: String, address: String) -> some View {
        Button {
            if let url = URL(string: address) { openURL(url) }
        } label: {
            HStack(spacing: Theme.Space.m) {
                Image(systemName: symbol).frame(width: 28).foregroundStyle(Color.accentColor).accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 2) {
                    Text(verbatim: ToursText.string(key)).font(.caption).foregroundStyle(.secondary)
                    Text(verbatim: value).font(.body)
                }
                Spacer(minLength: 0)
            }
            .frame(minHeight: 44)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}

/// «Отменить заявку»: a reason from the list or one's own words (ReasonDialog
/// on the site). The organizer sees it.
struct CancelBookingSheet: View {
    let submit: (String) async -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var choice: String?
    @State private var other = false
    @State private var details = ""
    @State private var problem: String?
    @State private var sending = false

    /// «Изменились планы», «Не подходят даты», … — the site's list.
    static var reasons: [String] { (1...4).map { ToursText.string("booking.reasonDialog.touristCancel.\($0)") } }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    ForEach(Self.reasons, id: \.self) { reason in
                        row(reason, isOn: !other && choice == reason) {
                            choice = reason
                            other = false
                        }
                    }
                    row(ToursText.string("booking.reasonDialog.other"), isOn: other) { other = true }
                } header: {
                    Text(verbatim: ToursText.string("booking.reasonDialog.choose"))
                } footer: {
                    Text(verbatim: ToursText.string(
                        "booking.reasonDialog.text", ["who": ToursText.string("booking.reasonDialog.whoOrganizer")]
                    ))
                }
                Section {
                    TextField(
                        ToursText.string("booking.reasonDialog.details"), text: $details,
                        prompt: Text(verbatim: ToursText.string("booking.reasonDialog.detailsPlaceholder")), axis: .vertical
                    )
                    .lineLimit(2...6)
                    if let problem { Text(verbatim: problem).font(.footnote).foregroundStyle(.red) }
                } header: {
                    Text(verbatim: ToursText.string("booking.reasonDialog.details"))
                }
            }
            .navigationTitle(Text(verbatim: ToursText.string("booking.reasonDialog.cancelTitle")))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button(ToursText.string("booking.reasonDialog.back")) { dismiss() }
                }
                ToolbarItem(placement: .topBarTrailing) {
                    Button(ToursText.string("booking.reasonDialog.submit")) { send() }.disabled(sending)
                }
            }
        }
        .presentationDetents([.medium, .large])
    }

    private func row(_ title: String, isOn: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack {
                Text(verbatim: title)
                Spacer()
                if isOn { Image(systemName: "checkmark").foregroundStyle(Color.accentColor).accessibilityHidden(true) }
            }
            .frame(minHeight: 44)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(isOn ? .isSelected : [])
    }

    private func send() {
        guard let reason = BookingActions.reason(choice: choice, other: other, details: details) else {
            problem = ToursText.string(other ? "booking.reasonDialog.detailsRequired" : "booking.reasonDialog.choose")
            return
        }
        sending = true
        Task {
            await submit(reason)
            sending = false
            dismiss()
        }
    }
}

#Preview("My bookings") {
    NavigationStack {
        MyBookingsScreen(model: MyBookingsModel(bookings: [
            TouristBooking(
                id: "b1", status: "accepted", desired_date: "2027-07-12", participants_count: 2,
                tour: .init(id: "1", title: "Ала-Арча: ледник Ак-Сай", slug: "ala-archa", price_kgs: 2500)
            ),
            TouristBooking(id: "b2", status: "cancelled", desired_date: "2027-06-01", cancel_reason: "Изменились планы"),
        ]))
    }
    .environment(Navigator())
    .environment(SessionStore.shared)
}

import Observation
import SwiftUI

/// The overview: what waits for the organizer today.
@MainActor
@Observable
final class OrganizerHomeModel {
    struct Nearest: Equatable {
        let tour: OrganizerDepartures.Tour
        let departure: OrganizerDeparture
    }

    private(set) var loaded = false
    private(set) var failure: String?
    private(set) var isOffline = false
    private(set) var stats: OrganizerStats?
    private(set) var response: OrganizerResponseStats?
    /// New requests, the newest first.
    private(set) var waiting: [OrganizerBooking] = []
    private(set) var nearest: Nearest?

    let organizerID: String
    @ObservationIgnored private var isSample = false

    /// How many tours' departures the overview reads to find the nearest one.
    static let toursLimit = 12

    init(
        organizerID: String,
        sample: (stats: OrganizerStats, response: OrganizerResponseStats, waiting: [OrganizerBooking], nearest: Nearest?)? = nil
    ) {
        self.organizerID = organizerID
        if let sample {
            stats = sample.stats
            response = sample.response
            waiting = sample.waiting
            nearest = sample.nearest
            loaded = true
            isSample = true
        }
    }

    func load() async {
        guard !isSample else { return }
        do {
            stats = try await rpc(OrganizerDashboardStats()).first
            failure = nil
            isOffline = false
            loaded = true
        } catch {
            isOffline = RpcFailure.isOffline(error)
            if !loaded { failure = OrgText.error(error, .booking) }
            return
        }
        // The rest fills in as it comes; a part that failed stays as it was.
        async let response = try? await rpc(OrganizerResponseStatsCall())
        async let bookings = try? await OrganizerReads.bookings(organizerID: organizerID)
        async let tours = try? await OrganizerReads.tours(organizerID: organizerID)
        if let answer = await response { self.response = answer }
        if let all = await bookings { waiting = all.filter { $0.status == .new } }
        if let tours = await tours {
            let group = tours.filter { TourRules.hasDepartures($0) && $0.status == .published }
                .prefix(Self.toursLimit)
                .map(\.id)
            let departures = await OrganizerReads.departures(tourIDs: Array(group))
            nearest = DepartureRules.nearest(Array(departures.values)).map {
                Nearest(tour: $0.tour, departure: $0.departure)
            }
            await ParticipantsStore.shared.prefetch(departures.values.flatMap(\.departures), owner: organizerID)
        }
    }
}

struct OrganizerHomeScreen: View {
    let organizer: OrganizerProfile

    @Environment(Navigator.self) private var navigator
    @Environment(\.dynamicTypeSize) private var typeSize
    @State private var model: OrganizerHomeModel
    @State private var participants: ParticipantsSource?
    @State private var departuresOf: OrganizerHomeModel.Nearest?
    @State private var creatingTour = false
    @State private var showingTemplates = false

    private var participantsOn: Bool { OrganizerCabinet.shared.isOn("participants_list") }

    init(organizer: OrganizerProfile, model: OrganizerHomeModel? = nil) {
        self.organizer = organizer
        _model = State(initialValue: model ?? OrganizerHomeModel(organizerID: organizer.id))
    }

    var body: some View {
        Group {
            if let failure = model.failure {
                OrganizerFailure(text: failure) { Task { await model.load() } }
            } else if !model.loaded {
                LoadingState()
            } else {
                content
            }
        }
        .background(Theme.background)
        .navigationTitle(Text("home.title", tableName: OrgText.table))
        .task { await model.load() }
        .refreshable { await model.load() }
        .navigationDestination(isPresented: $showingTemplates) {
            OrganizerReplyTemplatesScreen(organizer: organizer)
        }
        .navigationDestination(isPresented: $creatingTour) {
            TourEditorScreen(organizer: organizer, tourID: nil)
        }
        .navigationDestination(item: $participants) { source in
            ParticipantsScreen(organizer: organizer, source: source)
        }
        .navigationDestination(
            isPresented: Binding(get: { departuresOf != nil }, set: { if !$0 { departuresOf = nil } })
        ) {
            if let nearest = departuresOf {
                OrganizerDeparturesScreen(organizer: organizer, tourID: nearest.tour.id, tourTitle: nearest.tour.title)
            }
        }
    }

    private var content: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Space.xl) {
                Text(verbatim: organizer.display_name)
                    .font(.title3.weight(.semibold))
                    .foregroundStyle(.secondary)

                if model.isOffline { OrganizerOfflineLine() }

                tiles

                if !model.waiting.isEmpty { waiting }
                if let nearest = model.nearest { nearestCard(nearest) }

                VStack(spacing: Theme.Space.m) {
                    Button { creatingTour = true } label: {
                        Label { Text("tours.create", tableName: OrgText.table) } icon: { Image(systemName: "plus") }
                    }
                    .capsuleButton(.primary)
                    Button { navigator.open(.organizer(.tours)) } label: {
                        Text("tours.title", tableName: OrgText.table)
                    }
                    .capsuleButton(.secondary)
                }

                RowGroup {
                    ListRow("bookings.title", symbol: "ticket", table: OrgText.table, badge: model.stats?.new_bookings ?? 0) {
                        navigator.open(.organizer(.bookings))
                    }
                    Divider()
                    ListRow("home.row.messages", symbol: "bubble.left.and.bubble.right", table: OrgText.table) {
                        navigator.open(.organizer(.messages))
                    }
                    Divider()
                    ListRow("home.row.reviews", symbol: "star", table: OrgText.table) {
                        navigator.open(.organizer(.reviews))
                    }
                    Divider()
                    if OrganizerCabinet.shared.isOn("reply_templates") {
                        ListRow("home.row.templates", symbol: "text.badge.checkmark", table: OrgText.table) {
                            showingTemplates = true
                        }
                        Divider()
                    }
                    ListRow("home.row.profile", symbol: "person.text.rectangle", table: OrgText.table) {
                        navigator.open(.organizer(.profile))
                    }
                }
            }
            .padding(Theme.Space.l)
        }
    }

    // MARK: - The four numbers

    private var tiles: some View {
        // Two in a row; one under another at the largest text sizes.
        let columns = Array(
            repeating: GridItem(.flexible(), spacing: Theme.Space.m, alignment: .top),
            count: typeSize.isAccessibilitySize ? 1 : 2
        )
        return LazyVGrid(columns: columns, spacing: Theme.Space.m) {
            let fresh = model.stats?.new_bookings ?? 0
            tile(String(fresh), OrgText.plural("home.tile.new", fresh), tint: fresh > 0) {
                navigator.open(.organizer(.bookings))
            }
            if let nearest = model.nearest {
                tile(
                    OrgText.f("home.tile.seats.value", String(nearest.departure.taken), String(nearest.departure.seats)),
                    OrgText.f("home.tile.seats", OrgText.day(nearest.departure.starts_on, weekday: false))
                ) { open(nearest) }
            } else {
                tile(String(model.stats?.published_tours ?? 0), OrgText.s("home.tile.published")) {
                    navigator.open(.organizer(.tours))
                }
            }
            if let minutes = model.response?.avg_minutes {
                tile(OrgText.waitTime(minutes: minutes), OrgText.s("home.tile.response"), action: nil)
            } else {
                tile("—", OrgText.s("home.tile.response.none"), action: nil)
            }
            if let rating = model.stats?.average_rating, let reviews = model.stats?.total_reviews, reviews > 0 {
                tile(OrgText.rating(rating), OrgText.f("home.tile.rating", OrgText.plural("reviews", reviews))) {
                    navigator.open(.organizer(.reviews))
                }
            } else {
                tile("—", OrgText.s("home.tile.rating.none")) { navigator.open(.organizer(.reviews)) }
            }
        }
    }

    @ViewBuilder
    private func tile(_ value: String, _ label: String, tint: Bool = false, action: (() -> Void)?) -> some View {
        let card = GlassCard(tint: tint ? .accentColor : nil) {
            VStack(alignment: .leading, spacing: Theme.Space.xs) {
                Text(verbatim: value).font(.title.weight(.bold)).minimumScaleFactor(0.7).lineLimit(1)
                Text(verbatim: label).font(.footnote).foregroundStyle(.secondary).multilineTextAlignment(.leading)
            }
            .frame(maxWidth: .infinity, minHeight: 64, alignment: .topLeading)
        }
        .accessibilityElement(children: .combine)
        if let action {
            Button(action: action) { card }.buttonStyle(.plain)
        } else {
            card
        }
    }

    // MARK: - Waiting for an answer

    private var waiting: some View {
        VStack(alignment: .leading, spacing: Theme.Space.s) {
            SectionHeader("home.waiting.title", table: OrgText.table, action: "home.waiting.all") {
                navigator.open(.organizer(.bookings))
            }
            GlassCard(padding: 0) {
                VStack(spacing: 0) {
                    ForEach(Array(model.waiting.prefix(3).enumerated()), id: \.element.id) { index, booking in
                        if index > 0 { Divider() }
                        HStack(spacing: Theme.Space.m) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(
                                    verbatim: booking.contact_name + " · "
                                        + OrgText.f("people.short", String(booking.participants_count))
                                )
                                .font(.body)
                                Text(
                                    verbatim: (booking.tour?.title ?? "") + " · "
                                        + OrgText.day(booking.desired_date, weekday: false)
                                )
                                .font(.footnote)
                                .foregroundStyle(.secondary)
                            }
                            Spacer(minLength: Theme.Space.s)
                            Button { navigator.open(.organizer(.bookings)) } label: {
                                Text("home.waiting.answer", tableName: OrgText.table)
                            }
                            .capsuleButton(.primary, fullWidth: false)
                        }
                        .padding(.vertical, Theme.Space.m)
                        .frame(minHeight: 44)
                    }
                }
                .padding(.horizontal, Theme.Space.l)
            }
            if let slow = model.response?.waiting_over_day, slow > 0 {
                Text(verbatim: OrgText.f("home.waiting.slow", String(slow)))
                    .font(.footnote)
                    .foregroundStyle(.orange)
            }
        }
    }

    // MARK: - The nearest departure

    private func nearestCard(_ nearest: OrganizerHomeModel.Nearest) -> some View {
        VStack(alignment: .leading, spacing: Theme.Space.s) {
            SectionHeader("home.nearest.title", table: OrgText.table)
            Button { open(nearest) } label: {
                GlassCard {
                    VStack(alignment: .leading, spacing: Theme.Space.m) {
                        HStack(alignment: .firstTextBaseline) {
                            Text(verbatim: OrgText.day(nearest.departure.starts_on)).font(.headline)
                            Spacer(minLength: Theme.Space.s)
                            Image(systemName: "chevron.right")
                                .font(.footnote.weight(.semibold))
                                .foregroundStyle(.tertiary)
                                .accessibilityHidden(true)
                        }
                        Text(verbatim: nearest.tour.title).font(.subheadline).foregroundStyle(.secondary)
                        SeatsBar(taken: nearest.departure.taken, seats: nearest.departure.seats)
                    }
                }
            }
            .buttonStyle(.plain)
        }
    }

    /// The participants when the list is on; the tour's departures otherwise.
    private func open(_ nearest: OrganizerHomeModel.Nearest) {
        if participantsOn {
            participants = .departure(id: nearest.departure.id)
        } else {
            departuresOf = nearest
        }
    }
}

#Preview("Overview") {
    NavigationStack {
        OrganizerHomeScreen(
            organizer: OrganizerSamples.organizer,
            model: OrganizerHomeModel(
                organizerID: OrganizerSamples.organizer.id,
                sample: (
                    OrganizerSamples.stats,
                    OrganizerSamples.response,
                    OrganizerSamples.bookings.filter { $0.status == .new },
                    OrganizerHomeModel.Nearest(
                        tour: OrganizerSamples.departures.tour,
                        departure: OrganizerSamples.departures.departures[0]
                    )
                )
            )
        )
    }
    .environment(Navigator())
}

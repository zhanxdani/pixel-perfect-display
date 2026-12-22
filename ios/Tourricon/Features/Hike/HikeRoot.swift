import SwiftUI
import UIKit

/// The «В походе» tab: the nearest trip, the upcoming bookings, the saved
/// tours and the articles. Everything on it is read from the phone, so it
/// opens without a network; the copy is refreshed behind the screen
/// (docs/ios-native-plan.md, «Раздел „В походе“»).
struct HikeRoot: View {
    @Environment(Navigator.self) private var navigator
    @Environment(SessionStore.self) private var session
    @Environment(SignInGate.self) private var gate
    @Environment(Reachability.self) private var network
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var model: HikeModel
    @State private var query = ""
    @State private var openArticle: String?
    /// Pulls to refresh: each one lifts the sun again (HikeSky.swift).
    @State private var refreshes = 0
    @State private var weather = HikeWeather.shared
    @State private var reviews = ReviewsModel.shared
    @State private var reviewForm: ReviewForm?

    init() { _model = State(initialValue: HikeModel.shared) }
    init(model: HikeModel) { _model = State(initialValue: model) }

    /// Changes when the session becomes known and when the account changes.
    private var account: String { "\(session.isReady)|\(session.user?.id.uuidString ?? "")" }
    private var isSignedIn: Bool { session.isSignedIn || model.isPreview }
    private var userID: String? { model.isPreview ? nil : session.user?.id.uuidString.lowercased() }
    private var isSearching: Bool { !model.guides.isEmpty && !query.trimmingCharacters(in: .whitespaces).isEmpty }

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: Theme.Space.xl) {
                if isSearching {
                    results
                } else {
                    HikeSkyHeader(replay: refreshes, weather: weather.shown())
                    HikeSyncLine(state: model.guidesState, isOnline: network.isOnline, isStale: model.isStale)
                    review
                    trip
                    bookings
                    savedTours
                    articles
                }
            }
            .padding(Theme.Space.l)
        }
        .background(Theme.background.ignoresSafeArea())
        .navigationTitle(Text("title", tableName: HikeText.table))
        .modifier(ArticleSearch(query: $query, isOn: !model.guides.isEmpty))
        .refreshable {
            refreshes += 1
            async let forecast: Void = weather.refresh(force: true)
            async let trips = reviews.load(account: userID, force: true)
            await model.refresh(.pull)
            _ = await (forecast, trips)
        }
        .sheet(item: $reviewForm) { ReviewSheet(trip: $0.trip, model: reviews, rating: $0.rating) }
        .navigationDestination(item: $openArticle) { HikeArticleScreen(id: $0, model: model) }
        .task(id: account) {
            model.start()
            async let forecast: Void = weather.refresh(force: false)
            async let trips = reviews.load(account: userID)
            await model.refresh(.automatic)
            _ = await (forecast, trips)
        }
        .onChange(of: scenePhase) { _, phase in
            guard phase == .active else { return }
            Task { await model.refresh(.automatic) }
            Task { await reviews.load(account: userID) }
        }
        .onChange(of: navigator.reselectCount(.hike)) { _, _ in
            query = ""
            openArticle = nil
        }
    }

    // MARK: The last trip

    /// «Как прошёл тур?» above the trips ahead, until it is answered or put off.
    @ViewBuilder private var review: some View {
        if userID != nil, let last = reviews.ask() {
            ReviewAskCard(trip: last, form: $reviewForm) {
                withAnimation(reduceMotion ? nil : Motion.spring) { reviews.putOff(last) }
            }
            .transition(.opacity)
        }
    }

    // MARK: The nearest trip

    @ViewBuilder private var trip: some View {
        if !isSignedIn {
            if session.isReady {
                GlassCard {
                    VStack(alignment: .leading, spacing: Theme.Space.m) {
                        Text("guest.title", tableName: HikeText.table).font(.headline)
                        Text("guest.text", tableName: HikeText.table).font(.subheadline).foregroundStyle(.secondary)
                        Button { gate.signIn() } label: { Text("guest.signIn", tableName: HikeText.table) }
                            .capsuleButton(.primary)
                    }
                }
            }
        } else if let nearest = model.nearest {
            HikeTripCard(trip: nearest, model: model)
        } else {
            GlassCard {
                VStack(alignment: .leading, spacing: Theme.Space.m) {
                    Text("trip.none.title", tableName: HikeText.table).font(.headline)
                    Text("trip.none.text", tableName: HikeText.table).font(.subheadline).foregroundStyle(.secondary)
                    Button { navigator.show(.tours) } label: { Text("trip.none.action", tableName: HikeText.table) }
                        .capsuleButton(.secondary)
                }
            }
        }
    }

    // MARK: Upcoming bookings

    @ViewBuilder private var bookings: some View {
        let others = model.trips.filter { $0.bookingID != model.nearest?.bookingID }
        if isSignedIn, !others.isEmpty {
            VStack(alignment: .leading, spacing: Theme.Space.s) {
                SectionHeader("bookings.title", table: HikeText.table)
                RowGroup {
                    ForEach(Array(others.enumerated()), id: \.element.id) { index, trip in
                        if index > 0 { Divider() }
                        Button { navigator.open(.booking(id: trip.bookingID)) } label: {
                            HStack(spacing: Theme.Space.m) {
                                VStack(alignment: .leading, spacing: 4) {
                                    Text(verbatim: trip.tourTitle.isEmpty ? HikeText.string("trip.untitled") : trip.tourTitle)
                                        .font(.body)
                                        .multilineTextAlignment(.leading)
                                    Text(verbatim: HikeDates.longDay(trip.date)).font(.footnote).foregroundStyle(.secondary)
                                    StatusPill(
                                        trip.isConfirmed ? "bookings.confirmed" : "bookings.waiting",
                                        table: HikeText.table, tone: trip.isConfirmed ? .good : .warning
                                    )
                                }
                                Spacer(minLength: Theme.Space.s)
                                Image(systemName: "chevron.right")
                                    .font(.footnote.weight(.semibold))
                                    .foregroundStyle(.tertiary)
                                    .accessibilityHidden(true)
                            }
                            .padding(.vertical, Theme.Space.s)
                            .frame(minHeight: 44)
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .accessibilityElement(children: .combine)
                        .accessibilityAddTraits(.isButton)
                    }
                }
            }
        }
    }

    // MARK: Saved tours

    private var savedTours: some View {
        VStack(alignment: .leading, spacing: Theme.Space.s) {
            SectionHeader("saved.title", table: HikeText.table)
            if model.saved.isEmpty {
                GlassCard {
                    VStack(alignment: .leading, spacing: Theme.Space.m) {
                        Text("saved.empty", tableName: HikeText.table).font(.subheadline).foregroundStyle(.secondary)
                        Button { navigator.show(.tours) } label: { Text("saved.action", tableName: HikeText.table) }
                            .capsuleButton(.secondary)
                    }
                }
            } else {
                RowGroup {
                    ForEach(Array(model.saved.enumerated()), id: \.element.id) { index, tour in
                        if index > 0 { Divider() }
                        Button { navigator.open(.tour(slug: tour.content.slug)) } label: { HikeSavedRow(tour: tour) }
                            .buttonStyle(.plain)
                            .accessibilityElement(children: .combine)
                            .accessibilityAddTraits(.isButton)
                    }
                }
            }
        }
    }

    // MARK: Articles

    @ViewBuilder private var articles: some View {
        // Nothing is said of articles while none is published: the App Store
        // takes no «coming soon» (App Review 2.1).
        if !model.guides.isEmpty || model.guidesState.neverLoaded {
            VStack(alignment: .leading, spacing: Theme.Space.s) {
                SectionHeader("articles.title", table: HikeText.table)
                if model.guides.isEmpty {
                    GlassCard {
                        VStack(alignment: .leading, spacing: Theme.Space.s) {
                            Text("articles.never.title", tableName: HikeText.table).font(.headline)
                            Text("articles.never.text", tableName: HikeText.table)
                                .font(.subheadline)
                                .foregroundStyle(.secondary)
                        }
                    }
                }
            }
        }
        ForEach(HikeGuidesRules.grouped(model.guides), id: \.category) { group in
            VStack(alignment: .leading, spacing: Theme.Space.s) {
                Label {
                    Text(HikeCategory.title(group.category), tableName: HikeText.table).font(.headline)
                } icon: {
                    Image(systemName: HikeCategory.symbol(group.category)).foregroundStyle(Color.accentColor)
                }
                .accessibilityAddTraits(.isHeader)
                articleRows(group.guides)
            }
        }
    }

    @ViewBuilder private var results: some View {
        let found = HikeGuidesRules.search(model.guides, query: query)
        if found.isEmpty {
            EmptyState(title: "search.empty.title", message: "search.empty.text", symbol: "magnifyingglass", table: HikeText.table)
        } else {
            articleRows(found)
        }
    }

    private func articleRows(_ guides: [HikeGuide]) -> some View {
        RowGroup {
            ForEach(Array(guides.enumerated()), id: \.element.id) { index, guide in
                if index > 0 { Divider() }
                Button { openArticle = guide.id } label: {
                    HStack(spacing: Theme.Space.m) {
                        VStack(alignment: .leading, spacing: 4) {
                            Text(verbatim: guide.title).font(.body).multilineTextAlignment(.leading)
                            if let summary = guide.summary {
                                Text(verbatim: summary)
                                    .font(.footnote)
                                    .foregroundStyle(.secondary)
                                    .multilineTextAlignment(.leading)
                                    .lineLimit(3)
                            }
                        }
                        Spacer(minLength: Theme.Space.s)
                        Image(systemName: "chevron.right")
                            .font(.footnote.weight(.semibold))
                            .foregroundStyle(.tertiary)
                            .accessibilityHidden(true)
                    }
                    .padding(.vertical, Theme.Space.s)
                    .frame(minHeight: 44)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityElement(children: .combine)
                .accessibilityAddTraits(.isButton)
            }
        }
    }
}

/// «Всё на этой вкладке открывается без сети» and when the copy was last
/// brought up to date; an old copy is marked.
struct HikeSyncLine: View {
    let state: HikeGuidesState
    let isOnline: Bool
    let isStale: Bool

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: Theme.Space.m) {
            Image(systemName: isOnline ? "arrow.down.circle" : "wifi.slash")
                .foregroundStyle(Color.accentColor)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text("offline.line", tableName: HikeText.table).font(.subheadline.weight(.semibold))
                if let synced = state.syncedAt {
                    Text(verbatim: HikeText.string("offline.synced", ["date": HikeDates.moment(synced)]))
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                } else {
                    Text("offline.never", tableName: HikeText.table).font(.footnote).foregroundStyle(.secondary)
                }
                if isStale {
                    Text("offline.stale", tableName: HikeText.table).font(.footnote.weight(.semibold)).foregroundStyle(.orange)
                } else if !isOnline {
                    Text("offline.now", tableName: HikeText.table).font(.footnote).foregroundStyle(.secondary)
                }
            }
            Spacer(minLength: 0)
        }
        .accessibilityElement(children: .combine)
    }
}

/// A saved tour in the list: its cover from the phone, the title, the region.
struct HikeSavedRow: View {
    let tour: SavedTourSnapshot

    var body: some View {
        HStack(spacing: Theme.Space.m) {
            Group {
                if let file = tour.photos.first, let image = UIImage(contentsOfFile: file.path) {
                    Image(uiImage: image).resizable().scaledToFill()
                } else {
                    ZStack {
                        Color.accentColor.opacity(0.12)
                        Image(systemName: "mountain.2").foregroundStyle(Color.accentColor)
                    }
                }
            }
            .frame(width: 56, height: 56)
            .clipShape(RoundedRectangle(cornerRadius: Theme.Radius.control, style: .continuous))
            .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 4) {
                Text(verbatim: tour.content.title).font(.body).multilineTextAlignment(.leading)
                if let region = tour.content.regionName {
                    Text(verbatim: region).font(.footnote).foregroundStyle(.secondary)
                }
            }
            Spacer(minLength: Theme.Space.s)
            Image(systemName: "chevron.right")
                .font(.footnote.weight(.semibold))
                .foregroundStyle(.tertiary)
                .accessibilityHidden(true)
        }
        .padding(.vertical, Theme.Space.s)
        .frame(minHeight: 44)
        .contentShape(Rectangle())
    }
}

/// The search looks through the articles only, so without them there is none.
private struct ArticleSearch: ViewModifier {
    @Binding var query: String
    let isOn: Bool

    func body(content: Content) -> some View {
        if isOn {
            content.searchable(text: $query, prompt: Text("search.prompt", tableName: HikeText.table))
        } else {
            content
        }
    }
}

#Preview("Trip, bookings, saved tours, articles") {
    NavigationStack { HikeRoot(model: HikeSamples.model()) }
        .hikePreviewEnvironment()
}

#Preview("No articles yet") {
    NavigationStack { HikeRoot(model: HikeModel(guides: [], state: HikeGuidesState(syncedAt: Date()))) }
        .hikePreviewEnvironment()
}

#Preview("Largest text") {
    NavigationStack { HikeRoot(model: HikeSamples.model()) }
        .hikePreviewEnvironment()
        .environment(\.dynamicTypeSize, .accessibility3)
}

#Preview("Trip card") {
    ScrollView { HikeTripCard(trip: HikeSamples.trips[0], model: HikeSamples.model()).padding() }
        .hikePreviewEnvironment()
}

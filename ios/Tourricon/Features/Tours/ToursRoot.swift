import SwiftUI

/// The «Туры» tab: the catalogue (docs/catalog.md). A search field, the tour
/// types as chips, the filters, the cards; a tour opens by its route.
struct ToursRoot: View {
    @Environment(Navigator.self) private var navigator
    @Environment(SessionStore.self) private var session
    @Environment(SignInGate.self) private var gate
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    @State private var model: CatalogModel
    @State private var filtersOpen = false
    @State private var savedOpen = false
    @State private var bookingsOpen = false
    @State private var view = CatalogView.list
    @State private var map = TourMapModel()

    /// Where to scroll. Not a CatalogView: the picker's rows carry those ids.
    private static let mapID = "tour-map"

    /// «Список» or «Карта».
    private enum CatalogView: String, CaseIterable, Identifiable {
        case list, map
        var id: Self { self }
    }

    init() { _model = State(initialValue: CatalogModel()) }

    /// For previews.
    init(model: CatalogModel) { _model = State(initialValue: model) }

    var body: some View {
        content
            .background(Theme.background.ignoresSafeArea())
            .navigationTitle(Text(verbatim: ToursText.string("app.catalog.title")))
            .navigationBarTitleDisplayMode(.large)
            .searchable(
                text: Binding(get: { model.search.q }, set: { text in model.update { $0.q = text } }),
                prompt: Text(verbatim: ToursText.string("catalog.search"))
            )
            .toolbar {
                ToolbarItemGroup(placement: .topBarTrailing) {
                    Button { savedOpen = true } label: { Image(systemName: "bookmark") }
                        .accessibilityLabel(Text(verbatim: ToursText.string("app.saved.title")))
                    Button {
                        gate.require("auth.reason.booking") { bookingsOpen = true }
                    } label: { Image(systemName: "ticket") }
                        .accessibilityLabel(Text(verbatim: ToursText.string("booking.myBookings")))
                }
            }
            .navigationDestination(isPresented: $savedOpen) { SavedToursScreen() }
            .navigationDestination(isPresented: $bookingsOpen) { MyBookingsScreen() }
            .sheet(isPresented: $filtersOpen) { CatalogFiltersSheet(model: model) }
            .task {
                await model.load()
                await ToursRates.shared.load()
            }
            .onChange(of: navigator.reselectCount(.tours)) {
                savedOpen = false
                bookingsOpen = false
            }
            .onChange(of: navigator.toursWish, initial: true) { _, wish in
                guard let wish else { return }
                navigator.toursWish = nil
                savedOpen = false
                bookingsOpen = false
                switch wish {
                case .map:
                    view = .map
                case .category(let id):
                    view = .list
                    var search = CatalogSearch()
                    search.category = id
                    model.set(search)
                }
            }
    }

    @ViewBuilder private var content: some View {
        switch model.phase {
        case .loading:
            LoadingState()
        case .failed(let offline):
            failure(offline: offline)
        case .ready:
            list
        }
    }

    // MARK: - The list

    private var list: some View {
        ScrollViewReader { scroll in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: Theme.Space.l) {
                    if !model.chips.isEmpty { typeChips }
                    // The person already looks for something of their own.
                    if model.search == CatalogSearch() { QuizBanner { navigator.open(.quiz) } }
                    viewPicker
                    controls
                    if !model.search.active.isEmpty { activeFilters }
                    let tours = model.visible
                    if model.isSearching {
                        ProgressView().frame(maxWidth: .infinity).padding(.vertical, Theme.Space.xl)
                    } else if tours.isEmpty {
                        empty
                    } else if view == .map {
                        TourMapView(tours: model.found, model: map) { TourHandoff.open($0, navigator) }
                            .id(Self.mapID)
                    } else {
                        ForEach(tours) { tour in
                            TourCardView(tour: tour) { TourHandoff.open(tour, navigator) }
                                .onAppear { if tour.id == tours.last?.id { model.showMore() } }
                        }
                        if model.hasMore { ProgressView().frame(maxWidth: .infinity) }
                    }
                }
                .padding(.horizontal, Theme.Space.l)
                .padding(.bottom, Theme.Space.xl)
            }
            .refreshable {
                await model.load(force: true)
                if view == .map { await map.load(force: true) }
            }
            // An oblast is chosen: its cards come up from under the tab bar.
            .onChange(of: map.oblast) { _, oblast in
                guard oblast != nil else { return }
                Task {
                    // The page grows with the zoom's spring (TourMapView); before
                    // that it is too short to scroll.
                    try? await Task.sleep(for: .milliseconds(reduceMotion ? 80 : 600))
                    guard map.oblast == oblast else { return }
                    withAnimation(reduceMotion ? nil : .smooth(duration: 0.55)) { scroll.scrollTo(Self.mapID, anchor: .top) }
                }
            }
        }
    }

    private var viewPicker: some View {
        Picker(selection: $view) {
            ForEach(CatalogView.allCases) { view in
                Text(verbatim: ToursText.string("app.map.view.\(view.rawValue)")).tag(view)
            }
        } label: {
            Text(verbatim: ToursText.string("app.map.view"))
        }
        .pickerStyle(.segmented)
    }

    private var typeChips: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: Theme.Space.s) {
                ToursChip(title: ToursText.string("catalog.allTypes"), isOn: model.search.category == nil) {
                    model.update { $0.category = nil }
                }
                ForEach(model.chips) { type in
                    ToursChip(
                        title: type.name(in: model.language),
                        count: model.facets.byCategory[type.id] ?? 0,
                        isOn: model.search.category == type.id
                    ) {
                        model.update { $0.category = $0.category == type.id ? nil : type.id }
                    }
                }
            }
        }
        .accessibilityLabel(Text(verbatim: ToursText.string("catalog.typesLabel")))
    }

    private var controls: some View {
        HStack(spacing: Theme.Space.s) {
            Text(verbatim: ToursText.string("catalog.found", ["count": ToursFormat.number(model.found.count)]))
                .font(.subheadline)
                .foregroundStyle(.secondary)
            Spacer(minLength: Theme.Space.s)
            Button { filtersOpen = true } label: {
                HStack(spacing: 6) {
                    Image(systemName: "slider.horizontal.3").accessibilityHidden(true)
                    Text(verbatim: ToursText.string("catalog.filters"))
                    if model.search.filterCount > 0 {
                        Text(verbatim: String(model.search.filterCount))
                            .font(.caption.weight(.bold))
                            .foregroundStyle(Theme.onAccent)
                            .frame(minWidth: 20, minHeight: 20)
                            .background(Color.accentColor, in: Circle())
                    }
                }
                .font(.subheadline.weight(.semibold))
                .padding(.horizontal, 14)
                .frame(minHeight: 44)
                .background(Color(.secondarySystemFill), in: Capsule())
            }
            .buttonStyle(.plain)
        }
    }

    private var activeFilters: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: Theme.Space.s) {
                ForEach(model.search.active) { filter in
                    let name = model.label(of: filter)
                    Button { model.update { $0.remove(filter) } } label: {
                        HStack(spacing: 6) {
                            Text(verbatim: name).lineLimit(1)
                            Image(systemName: "xmark").font(.caption.weight(.bold)).accessibilityHidden(true)
                        }
                        .font(.subheadline)
                        .padding(.horizontal, 14)
                        .frame(minHeight: 44)
                        .background(Color.accentColor.opacity(0.14), in: Capsule())
                        .foregroundStyle(Color.accentColor)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(Text(verbatim: ToursText.string("catalog.removeFilter", ["name": name])))
                }
            }
        }
    }

    @ViewBuilder private var empty: some View {
        if model.tours.isEmpty {
            EmptyState(title: "catalog.emptyTitle", message: "catalog.emptyText", symbol: "map", table: ToursText.table)
                .padding(.top, Theme.Space.xl)
        } else {
            EmptyState(
                title: "catalog.nothingFound", message: "catalog.emptyFiltered", symbol: "magnifyingglass",
                table: ToursText.table, actionTitle: "catalog.reset"
            ) {
                model.set(CatalogSearch())
            }
            .padding(.top, Theme.Space.xl)
        }
    }

    // MARK: - No catalogue

    private func failure(offline: Bool) -> some View {
        VStack(spacing: 0) {
            ErrorState(
                title: offline ? "app.offline.title" : "app.loadError.title",
                message: offline ? "app.offline.text" : "app.loadError.text",
                symbol: offline ? "wifi.slash" : "exclamationmark.triangle",
                table: ToursText.table
            ) {
                Task { await model.load(force: true) }
            }
            if SavedTours.count > 0 {
                Button { savedOpen = true } label: { Text(verbatim: ToursText.string("app.saved.open")) }
                    .capsuleButton(.secondary)
                    .padding(.horizontal, 32)
                    .padding(.bottom, Theme.Space.xl)
            }
        }
    }
}

#Preview("Catalogue") {
    NavigationStack {
        ToursRoot(model: CatalogModel(tours: ToursSamples.cards, categories: ToursSamples.categories, regions: ToursSamples.regions))
    }
    .environment(Navigator())
    .environment(SessionStore.shared)
    .environment(SignInGate.shared)
}

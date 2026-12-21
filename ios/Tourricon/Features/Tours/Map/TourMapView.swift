import SwiftUI

/// «Карта» in the «Туры» tab: the oblasts with the number of tours in each; a
/// tap brings an oblast closer, with the prices on its places and the cards
/// under them. It shows what the search and the filters leave.
struct TourMapView: View {
    let tours: [CatalogTour]
    @Bindable var model: TourMapModel
    let open: (CatalogTour) -> Void

    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private var move: Animation? { reduceMotion ? nil : .spring(response: 0.55, dampingFraction: 0.86) }

    var body: some View {
        switch model.phase {
        case .loading:
            ProgressView()
                .frame(maxWidth: .infinity, minHeight: 240)
                .task { await model.load() }
        case .failed(let offline):
            ErrorState(
                title: offline ? "app.offline.title" : "app.loadError.title",
                message: offline ? "app.offline.text" : "app.loadError.text",
                symbol: offline ? "wifi.slash" : "exclamationmark.triangle",
                table: ToursText.table
            ) {
                Task { await model.load(force: true) }
            }
        case .ready:
            ready
        }
    }

    private var ready: some View {
        let groups = TourMap.byOblast(tours, codes: model.codes)
        let shown = model.oblast.map { groups[$0] ?? [] } ?? []
        return VStack(alignment: .leading, spacing: Theme.Space.m) {
            map(groups, shown)
            Text(verbatim: KyrgyzstanMap.attribution)
                .font(.caption2)
                .foregroundStyle(.tertiary)
                .frame(maxWidth: .infinity, alignment: .trailing)
            if let oblast = model.oblast {
                VStack(alignment: .leading, spacing: Theme.Space.m) {
                    HStack(alignment: .firstTextBaseline) {
                        Text(verbatim: BattleRegions.name(oblast)).font(.headline).accessibilityAddTraits(.isHeader)
                        Spacer(minLength: Theme.Space.s)
                        Text(verbatim: ToursFormat.count(shown.count, .tour)).font(.subheadline).foregroundStyle(.secondary)
                    }
                    if shown.isEmpty {
                        Text(verbatim: ToursText.string("app.map.none")).font(.subheadline).foregroundStyle(.secondary)
                    } else {
                        cards(shown)
                        note("app.map.noPoint", shown.filter { tour in !model.points.contains { isPoint($0, of: tour, in: oblast) } }.count)
                    }
                }
                .transition(.opacity)
            } else {
                Text(verbatim: ToursText.string("app.map.hint")).font(.subheadline).foregroundStyle(.secondary)
                note("app.map.unplaced", tours.filter { tour in !tour.region_ids.contains { model.codes[$0] != nil } }.count)
            }
        }
        .sensoryFeedback(.selection, trigger: model.chosen)
        .sensoryFeedback(.impact(weight: .light), trigger: model.oblast)
        // The filters may take the chosen tour away.
        .onChange(of: shown.map(\.id)) { _, ids in
            if let chosen = model.chosen, ids.contains(chosen) { return }
            model.chosen = ids.first
        }
    }

    private func isPoint(_ point: TourPoint, of tour: CatalogTour, in oblast: String) -> Bool {
        point.tourID == tour.id && model.codes[point.regionID] == oblast
    }

    /// «Без точки на карте: 2», said only when there is something to say.
    @ViewBuilder private func note(_ key: String, _ count: Int) -> some View {
        if count > 0 {
            Text(verbatim: ToursText.string(key, ["count": ToursFormat.number(count)]))
                .font(.footnote)
                .foregroundStyle(.secondary)
        }
    }

    // MARK: - The map

    private func map(_ groups: [String: [CatalogTour]], _ shown: [CatalogTour]) -> some View {
        GeometryReader { frame in
            let zoom = zoom(in: frame.size)
            let most = max(1, groups.values.map(\.count).max() ?? 1)
            ZStack(alignment: .topLeading) {
                ForEach(TourMap.oblasts, id: \.code) { region in
                    let shape = ZoomedRegion(code: region.code, zoom: zoom)
                    let isOpen = model.oblast == region.code
                    shape
                        .fill(fill(groups[region.code]?.count ?? 0, of: most), style: FillStyle(eoFill: true))
                        .overlay { shape.stroke(isOpen ? Color.accentColor : Color.primary.opacity(0.22), lineWidth: isOpen ? 2 : 0.8) }
                        .opacity(model.oblast == nil || isOpen ? 1 : 0.35)
                        .contentShape(shape)
                        .onTapGesture { toggle(region.code, groups) }
                        // The numbers over the map are the buttons that are read out.
                        .accessibilityHidden(true)
                }
                if let oblast = model.oblast {
                    let pins = TourMap.pins(for: shown, in: oblast, points: model.points, codes: model.codes, zoom: zoom)
                    ForEach(pins) { pin in
                        let isChosen = pin.tours.contains { $0.id == model.chosen }
                        price(pin, isChosen: isChosen)
                            .position(inside(zoom(pin.place), frame.size))
                            .zIndex(isChosen ? 1 : 0)
                            .transition(.scale(scale: 0.4).combined(with: .opacity))
                    }
                } else {
                    ForEach(TourMap.oblasts.filter { groups[$0.code] != nil }, id: \.code) { region in
                        number(region.code, groups)
                            .position(zoom(CGPoint(x: region.label.x, y: region.label.y)))
                            .transition(.opacity)
                    }
                }
            }
            .frame(width: frame.size.width, height: frame.size.height)
        }
        .frame(height: 240)
        .frame(maxWidth: 640)
        .background(Theme.surface)
        .clipShape(RoundedRectangle(cornerRadius: Theme.Radius.card, style: .continuous))
        .overlay(alignment: .topLeading) {
            if model.oblast != nil {
                Button { withAnimation(move) { model.leave() } } label: {
                    Label {
                        Text(verbatim: ToursText.string("app.map.whole"))
                    } icon: {
                        Image(systemName: "chevron.left")
                    }
                    .font(.subheadline.weight(.semibold))
                    .padding(.horizontal, 14)
                    .frame(minHeight: 44)
                    .glass(in: Capsule(), interactive: true)
                    .contentShape(Capsule())
                }
                .buttonStyle(.plain)
                .padding(Theme.Space.s)
                .transition(.opacity)
            }
        }
        .frame(maxWidth: .infinity)
        // The map itself does not grow with the text; the cards and the list do.
        .dynamicTypeSize(...DynamicTypeSize.xLarge)
    }

    private func zoom(in size: CGSize) -> MapZoom {
        if let oblast = model.oblast, let area = ZoomedRegion.outlines[oblast]?.boundingRect {
            return .fit(area, in: size, padding: 24)
        }
        return .fit(CGRect(x: 0, y: 0, width: KyrgyzstanMapData.width, height: KyrgyzstanMapData.height), in: size, padding: 4)
    }

    /// A price at the very edge stays whole.
    private func inside(_ place: CGPoint, _ size: CGSize) -> CGPoint {
        CGPoint(x: min(max(place.x, 48), max(48, size.width - 48)), y: min(max(place.y, 22), max(22, size.height - 22)))
    }

    private func fill(_ count: Int, of most: Int) -> Color {
        count == 0 ? Color(.tertiarySystemFill) : Color.accentColor.opacity(0.2 + 0.45 * Double(count) / Double(most))
    }

    private func toggle(_ code: String, _ groups: [String: [CatalogTour]]) {
        withAnimation(move) {
            if model.oblast == code { model.leave() } else { model.enter(code, tours: groups[code] ?? []) }
        }
    }

    private func number(_ code: String, _ groups: [String: [CatalogTour]]) -> some View {
        let count = groups[code]?.count ?? 0
        return Button { toggle(code, groups) } label: {
            VStack(spacing: 2) {
                Text(verbatim: ToursFormat.number(count))
                    .font(.subheadline.weight(.bold).monospacedDigit())
                    .foregroundStyle(Theme.onAccent)
                    .padding(.horizontal, 6)
                    .frame(minWidth: 28, minHeight: 28)
                    .background(Color.accentColor, in: Capsule())
                Text(verbatim: BattleRegions.short(code)).font(.caption2.weight(.semibold)).fixedSize()
            }
            .frame(minWidth: 44, minHeight: 44)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(Text(verbatim: "\(BattleRegions.name(code)), \(ToursFormat.count(count, .tour))"))
    }

    private func price(_ pin: TourPin, isChosen: Bool) -> some View {
        Button {
            if let next = TourMap.next(in: pin, after: model.chosen) {
                withAnimation(move) { model.chosen = next }
            } else if let tour = pin.tours.first {
                open(tour)
            }
        } label: {
            Text(verbatim: pin.tours.count == 1 ? ToursFormat.price(pin.tours[0].price_kgs) : ToursFormat.count(pin.tours.count, .tour))
                .font(.footnote.weight(.bold).monospacedDigit())
                .foregroundStyle(isChosen ? Theme.onAccent : Color.primary)
                .padding(.horizontal, 10)
                .frame(minHeight: 30)
                .background(isChosen ? Color.accentColor : Theme.surface, in: Capsule())
                .overlay { Capsule().stroke(Color.primary.opacity(isChosen ? 0 : 0.18)) }
                .shadow(color: .black.opacity(0.18), radius: 4, y: 2)
                .fixedSize()
                .scaleEffect(isChosen ? 1.1 : 1)
                .frame(minWidth: 44, minHeight: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(Text(verbatim: pin.tours.map { "\($0.title), \(ToursFormat.price($0.price_kgs))" }.joined(separator: "; ")))
        .accessibilityAddTraits(isChosen ? .isSelected : [])
    }

    // MARK: - The cards

    private func cards(_ tours: [CatalogTour]) -> some View {
        ScrollView(.horizontal, showsIndicators: false) {
            LazyHStack(alignment: .top, spacing: Theme.Space.m) {
                ForEach(tours) { tour in
                    TourMapCard(tour: tour, isChosen: tour.id == model.chosen) { open(tour) }
                }
            }
            .scrollTargetLayout()
        }
        .scrollTargetBehavior(.viewAligned)
        .scrollPosition(id: $model.chosen)
        // To the screen's edges, past the page's own margin.
        .contentMargins(.horizontal, Theme.Space.l, for: .scrollContent)
        .padding(.horizontal, -Theme.Space.l)
        .animation(move, value: model.chosen)
        // Another oblast starts from its first card.
        .id(model.oblast)
    }
}

/// An oblast at a zoom. Its outline is built once; a zoom only moves it.
struct ZoomedRegion: Shape {
    let code: String
    var zoom: MapZoom

    /// The outlines in map units, by code.
    static let outlines: [String: Path] = Dictionary(uniqueKeysWithValues: TourMap.oblasts.map { region in
        let whole = CGRect(x: 0, y: 0, width: KyrgyzstanMapData.width, height: KyrgyzstanMapData.height)
        return (region.code, KyrgyzstanRegionShape(region: region).path(in: whole))
    })

    var animatableData: AnimatablePair<CGFloat, AnimatablePair<CGFloat, CGFloat>> {
        get { AnimatablePair(zoom.scale, AnimatablePair(zoom.offset.width, zoom.offset.height)) }
        set {
            zoom.scale = newValue.first
            zoom.offset = CGSize(width: newValue.second.first, height: newValue.second.second)
        }
    }

    func path(in rect: CGRect) -> Path {
        (Self.outlines[code] ?? Path()).applying(CGAffineTransform(
            a: zoom.scale, b: 0, c: 0, d: zoom.scale, tx: zoom.offset.width, ty: zoom.offset.height
        ))
    }
}

/// A tour in the row under the map: smaller than the catalogue's card.
private struct TourMapCard: View {
    let tour: CatalogTour
    let isChosen: Bool
    let open: () -> Void

    private var shape: RoundedRectangle { RoundedRectangle(cornerRadius: Theme.Radius.card, style: .continuous) }

    var body: some View {
        Button(action: open) {
            VStack(alignment: .leading, spacing: 0) {
                TourPhoto(url: TourHandoff.photo(of: tour)).frame(height: 120)
                VStack(alignment: .leading, spacing: 4) {
                    Text(verbatim: tour.title)
                        .font(.subheadline.weight(.semibold))
                        .multilineTextAlignment(.leading)
                        .lineLimit(2, reservesSpace: true)
                    HStack(alignment: .firstTextBaseline) {
                        Text(verbatim: ToursFormat.price(tour.price_kgs)).font(.subheadline.weight(.bold))
                        Spacer(minLength: Theme.Space.s)
                        if let hours = tour.duration_hours, hours > 0 {
                            Text(verbatim: ToursFormat.duration(hours: hours)).font(.footnote).foregroundStyle(.secondary)
                        }
                    }
                }
                .padding(Theme.Space.m)
            }
            .frame(width: 250)
            .background(Theme.surface)
            .clipShape(shape)
            .overlay { shape.strokeBorder(Color.accentColor, lineWidth: isChosen ? 2 : 0) }
            .contentShape(shape)
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isButton)
        .tourZoomSource(tour)
    }
}

#Preview("Map") {
    let codes = [
        TourMapModel.RegionLink(code: "chui", region_id: "chuy"), .init(code: "naryn", region_id: "naryn"),
        .init(code: "issyk_kul", region_id: "issyk"),
    ]
    let places = [
        TourMapModel.PlaceLink(tour_id: "1", locations: .init(region_id: "chuy", lat: 42.56, lng: 74.48)),
        .init(tour_id: "2", locations: .init(region_id: "naryn", lat: 41.83, lng: 75.13)),
    ]
    ScrollView {
        TourMapView(tours: ToursSamples.cards, model: TourMapModel(fetchLinks: { codes }, fetchRegions: { [] }, fetchPlaces: { places })) { _ in }
            .padding()
    }
    .background(Theme.background)
}

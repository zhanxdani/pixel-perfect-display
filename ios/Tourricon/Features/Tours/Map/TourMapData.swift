import CoreGraphics
import Foundation
import Observation
import Supabase

// The map of tours (docs/ios-tour-map.md): which oblast a tour belongs to and
// where its places are. Everything is read from tables the site's visitors
// can read too: the links tour → place, the places' coordinates and the link
// between the catalogue's regions and the battle's.

/// Turns a place's coordinates into the units of the battle map
/// (KyrgyzstanMapData, 1000 × 502): the Lambert conformal conic projection the
/// outlines were made with (docs/battle-map.md, «Как упрощали»), fitted to the
/// two cities the map names, Bishkek and Osh.
enum MapProjection {
    private static let parallels = (40.0 * Double.pi / 180, 42.5 * Double.pi / 180)
    private static let meridian = 74.75
    private static let scale = 6740.4754
    private static let origin = (x: 508.4987, y: -7434.5035)

    private static func stretch(_ latitude: Double) -> Double { tan(.pi / 4 + latitude / 2) }
    private static let n = log(cos(parallels.0) / cos(parallels.1)) / log(stretch(parallels.1) / stretch(parallels.0))
    private static let f = cos(parallels.0) * pow(stretch(parallels.0), n) / n

    static func point(latitude: Double, longitude: Double) -> CGPoint {
        let radius = f / pow(stretch(latitude * .pi / 180), n)
        let angle = n * (longitude - meridian) * .pi / 180
        return CGPoint(x: origin.x + scale * radius * sin(angle), y: origin.y + scale * radius * cos(angle))
    }

    /// The same, or nil for a place outside the drawing.
    static func onMap(latitude: Double, longitude: Double) -> CGPoint? {
        guard (-85...85).contains(latitude) else { return nil }
        let place = point(latitude: latitude, longitude: longitude)
        guard (0...KyrgyzstanMapData.width).contains(place.x), (0...KyrgyzstanMapData.height).contains(place.y) else { return nil }
        return place
    }
}

/// A place of a tour, in map units.
struct TourPoint: Equatable, Sendable {
    let tourID: String
    let regionID: String
    let place: CGPoint
}

/// A price on the map: the tours that go to one place, or to places too close
/// to be told apart at this zoom.
struct TourPin: Identifiable, Equatable {
    /// The places joined here; the price stands in the middle of them.
    private(set) var places: [CGPoint]
    private(set) var tours: [CatalogTour]
    var id: String { "\(places[0].x) \(places[0].y)" }

    var place: CGPoint {
        let xs = places.map(\.x), ys = places.map(\.y)
        return CGPoint(x: (xs.min()! + xs.max()!) / 2, y: (ys.min()! + ys.max()!) / 2)
    }

    init(place: CGPoint, tour: CatalogTour) {
        places = [place]
        tours = [tour]
    }

    mutating func add(_ tour: CatalogTour, at place: CGPoint) {
        places.append(place)
        if !tours.contains(where: { $0.id == tour.id }) { tours.append(tour) }
    }
}

/// How the map is laid on the screen: a point is `place * scale + offset`.
/// Straight in every part, so an animated zoom moves outlines and prices together.
struct MapZoom: Equatable {
    var scale: CGFloat
    var offset: CGSize

    func callAsFunction(_ place: CGPoint) -> CGPoint {
        CGPoint(x: place.x * scale + offset.width, y: place.y * scale + offset.height)
    }

    /// `area` of the map in the middle of the screen's `size`, as large as fits.
    static func fit(_ area: CGRect, in size: CGSize, padding: CGFloat) -> MapZoom {
        guard area.width > 0, area.height > 0 else { return MapZoom(scale: 1, offset: .zero) }
        let scale = max(0.01, min((size.width - 2 * padding) / area.width, (size.height - 2 * padding) / area.height))
        return MapZoom(
            scale: scale,
            offset: CGSize(width: size.width / 2 - area.midX * scale, height: size.height / 2 - area.midY * scale)
        )
    }
}

enum TourMap {
    /// The seven oblasts. The battle's two cities lie inside Chüy and Osh, and
    /// for a traveller they are the same region.
    static let oblasts = KyrgyzstanMapData.regions.filter { !$0.isCity }

    static func oblast(of battleRegion: String) -> String {
        switch battleRegion {
        case "bishkek": "chui"
        case "osh_city": "osh"
        default: battleRegion
        }
    }

    /// The oblast of a catalogue's region by its slug or Russian name: the rules
    /// the database linked them with once (20261206100000_cc_xp_core.sql), for
    /// the regions it could not link — the cities and those added later.
    static func oblast(slug: String?, name: String) -> String? {
        let slug = (slug ?? "").lowercased()
        let name = name.lowercased()
        func named(_ words: String..., slugs: String...) -> Bool {
            words.contains { name.contains($0) } || slugs.contains { slug.hasPrefix($0) }
        }
        if named("чуй", "бишкек", slugs: "chu", "bishkek") { return "chui" }
        if named("иссык", "ысык", slugs: "issyk") { return "issyk_kul" }
        if named("нарын", slugs: "naryn") { return "naryn" }
        if named("талас", slugs: "talas") { return "talas" }
        if named("джалал", "жалал", slugs: "jalal") { return "jalal_abad" }
        if named("баткен", slugs: "batken") { return "batken" }
        let words = name.split { !$0.isLetter }
        if name.contains("ошск") || words.contains("ош") || slug == "osh" || slug.hasPrefix("osh-") { return "osh" }
        return nil
    }

    /// The region of the catalogue → its oblast: the database's link, or the name.
    static func codes(links: [TourMapModel.RegionLink], regions: [CatalogRef]) -> [String: String] {
        var codes: [String: String] = [:]
        for region in regions { codes[region.id] = oblast(slug: region.slug, name: region.name_ru) }
        for link in links { if let id = link.region_id { codes[id] = oblast(of: link.code) } }
        return codes
    }

    /// The tours of each oblast, in the catalogue's order. A tour that crosses
    /// two oblasts is in both.
    static func byOblast(_ tours: [CatalogTour], codes: [String: String]) -> [String: [CatalogTour]] {
        var result: [String: [CatalogTour]] = [:]
        for tour in tours {
            for code in Set(tour.region_ids.compactMap { codes[$0] }) { result[code, default: []].append(tour) }
        }
        return result
    }

    /// The prices of an oblast. Two that would overlap on the screen become one.
    static func pins(
        for tours: [CatalogTour], in oblast: String, points: [TourPoint], codes: [String: String], zoom: MapZoom,
        size: CGSize = CGSize(width: 88, height: 38)
    ) -> [TourPin] {
        let mine = Dictionary(grouping: points.filter { codes[$0.regionID] == oblast }, by: \.tourID)
        var pins: [TourPin] = []
        for tour in tours {
            for point in mine[tour.id] ?? [] {
                let near = pins.firstIndex {
                    abs($0.places[0].x - point.place.x) * zoom.scale < size.width
                        && abs($0.places[0].y - point.place.y) * zoom.scale < size.height
                }
                if let near { pins[near].add(tour, at: point.place) } else { pins.append(TourPin(place: point.place, tour: tour)) }
            }
        }
        return pins
    }

    /// What a tap on a price does: the next of its tours, or — on the only one,
    /// already chosen — nil: open it.
    static func next(in pin: TourPin, after chosen: String?) -> String? {
        guard let index = pin.tours.firstIndex(where: { $0.id == chosen }) else { return pin.tours.first?.id }
        return pin.tours.count == 1 ? nil : pin.tours[(index + 1) % pin.tours.count].id
    }
}

/// What the map knows and what is chosen on it. It lives in the catalogue's
/// screen, so a scroll or a visit to a tour does not lose the oblast.
@MainActor
@Observable
final class TourMapModel {
    enum Phase: Equatable {
        case loading, ready
        case failed(offline: Bool)
    }

    /// The region of the catalogue → the oblast on the map.
    struct RegionLink: Decodable, Sendable {
        let code: String
        let region_id: String?
    }

    struct PlaceLink: Decodable, Sendable {
        struct Place: Decodable, Sendable {
            let region_id: String?
            let lat: Double?
            let lng: Double?
        }

        let tour_id: String
        let locations: Place?

        var point: TourPoint? {
            guard let place = locations, let region = place.region_id, let lat = place.lat, let lng = place.lng,
                  let spot = MapProjection.onMap(latitude: lat, longitude: lng) else { return nil }
            return TourPoint(tourID: tour_id, regionID: region, place: spot)
        }
    }

    private(set) var phase: Phase = .loading
    private(set) var codes: [String: String] = [:]
    private(set) var points: [TourPoint] = []

    /// The oblast the map is zoomed into; nil — the whole country.
    private(set) var oblast: String?
    /// The tour chosen on the map or in the row of cards under it.
    var chosen: String?

    @ObservationIgnored private let fetchLinks: () async throws -> [RegionLink]
    @ObservationIgnored private let fetchRegions: () async throws -> [CatalogRef]
    @ObservationIgnored private let fetchPlaces: () async throws -> [PlaceLink]

    init(
        fetchLinks: @escaping () async throws -> [RegionLink] = TourMapModel.links,
        fetchRegions: @escaping () async throws -> [CatalogRef] = CatalogReference.regions,
        fetchPlaces: @escaping () async throws -> [PlaceLink] = TourMapModel.places
    ) {
        self.fetchLinks = fetchLinks
        self.fetchRegions = fetchRegions
        self.fetchPlaces = fetchPlaces
    }

    func load(force: Bool = false) async {
        if phase == .ready, !force { return }
        if phase != .ready { phase = .loading }
        do {
            async let places = fetchPlaces()
            async let links = fetchLinks()
            async let regions = fetchRegions()
            let answer = try await (places: places, links: links, regions: regions)
            codes = TourMap.codes(links: answer.links, regions: answer.regions)
            points = answer.places.compactMap(\.point)
            phase = .ready
        } catch {
            // The view went away, not the network: it asks again when it is back.
            if Task.isCancelled { return }
            // A refresh that failed keeps the map that is there.
            if phase != .ready { phase = .failed(offline: RpcFailure.isOffline(error)) }
        }
    }

    func enter(_ code: String, tours: [CatalogTour]) {
        oblast = code
        chosen = tours.first?.id
    }

    func leave() {
        oblast = nil
        chosen = nil
    }

    // MARK: Reading

    private static func links() async throws -> [RegionLink] {
        try await Backend.client.from("battle_regions").select("code, region_id").execute().value
    }

    /// All the links, page by page: the server gives at most a thousand rows at once.
    private static func places() async throws -> [PlaceLink] {
        let page = 1000
        var all: [PlaceLink] = []
        while true {
            let rows: [PlaceLink] = try await Backend.client
                .from("tour_locations")
                .select("tour_id, locations(region_id, lat, lng)")
                .order("tour_id")
                .order("location_id")
                .range(from: all.count, to: all.count + page - 1)
                .execute()
                .value
            all += rows
            if rows.count < page { return all }
        }
    }
}

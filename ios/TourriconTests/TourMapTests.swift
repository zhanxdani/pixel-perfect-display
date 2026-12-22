import CoreGraphics
import Foundation
import Testing
import UIKit
@testable import Tourricon

/// The map of tours (Features/Tours/Map): where places land, which oblast a
/// tour is in, which prices join, what a tap does.
@MainActor
@Suite struct TourMapTests {
    private let codes = ["r-chui": "chui", "r-naryn": "naryn", "r-issyk": "issyk_kul"]
    private let zoom = MapZoom(scale: 1, offset: .zero)

    private func tour(_ id: String, _ regions: [String] = ["r-chui"]) -> CatalogTour {
        CatalogTour(id: id, title: id, price_kgs: 1000, region_ids: regions)
    }

    private func point(_ tour: String, _ x: Double, _ y: Double, region: String = "r-chui") -> TourPoint {
        TourPoint(tourID: tour, regionID: region, place: CGPoint(x: x, y: y))
    }

    @Test func citiesLandOnTheirCircles() throws {
        for (code, lat, lng) in [("bishkek", 42.8746, 74.5698), ("osh_city", 40.5283, 72.7985)] {
            let circle = try #require(KyrgyzstanMapData.regions.first { $0.code == code }?.circle)
            let place = MapProjection.point(latitude: lat, longitude: lng)
            #expect(abs(place.x - circle.x) < 1.5)
            #expect(abs(place.y - circle.y) < 1.5)
        }
    }

    @Test(arguments: [
        ("issyk_kul", 42.49, 78.39), ("naryn", 41.83, 75.13), ("naryn", 40.82, 75.29), ("jalal_abad", 41.33, 72.94),
        ("chui", 42.56, 74.48), ("talas", 42.52, 72.24), ("batken", 40.06, 70.82), ("osh", 39.73, 72.88),
    ])
    func placesLandInTheirOblasts(code: String, lat: Double, lng: Double) throws {
        let outline = try #require(ZoomedRegion.outlines[code])
        #expect(outline.contains(MapProjection.point(latitude: lat, longitude: lng), eoFill: true))
    }

    @Test func aPlaceAbroadIsNotOnTheMap() {
        #expect(MapProjection.onMap(latitude: 41.01, longitude: 28.98) == nil)
        #expect(MapProjection.onMap(latitude: -90, longitude: 0) == nil)
        #expect(MapProjection.onMap(latitude: 42.49, longitude: 78.39) != nil)
    }

    @Test func toursByOblast() {
        let groups = TourMap.byOblast(
            [tour("a"), tour("b", ["r-chui", "r-naryn"]), tour("abroad", []), tour("c", ["unknown"])], codes: codes
        )
        #expect(groups["chui"]?.map(\.id) == ["a", "b"])
        #expect(groups["naryn"]?.map(\.id) == ["b"])
        #expect(groups.count == 2)
    }

    @Test func citiesBelongToTheirOblasts() {
        #expect(TourMap.oblast(of: "bishkek") == "chui")
        #expect(TourMap.oblast(of: "osh_city") == "osh")
        #expect(TourMap.oblast(of: "talas") == "talas")
        #expect(TourMap.oblasts.count == 7)
    }

    @Test(arguments: [
        ("chuy", "Чуйская область", "chui"), ("bishkek", "Бишкек", "chui"), (nil, "Ысык-Көл", "issyk_kul"),
        ("jalal-abad", "", "jalal_abad"), ("osh", "Ош", "osh"), (nil, "г. Ош", "osh"), (nil, "Ошская область", "osh"),
        (nil, "Хошимин", nil), ("oshawa", "Ошава", nil),
    ] as [(String?, String, String?)])
    func regionsByName(slug: String?, name: String, code: String?) {
        #expect(TourMap.oblast(slug: slug, name: name) == code)
    }

    @Test func closePricesJoinAndPartWhenZoomed() {
        let tours = [tour("a"), tour("b")]
        let points = [point("a", 100, 100), point("b", 130, 110)]
        let far = TourMap.pins(for: tours, in: "chui", points: points, codes: codes, zoom: zoom)
        #expect(far.map { $0.tours.map(\.id) } == [["a", "b"]])
        let near = TourMap.pins(for: tours, in: "chui", points: points, codes: codes, zoom: MapZoom(scale: 4, offset: .zero))
        #expect(near.map { $0.tours.map(\.id) } == [["a"], ["b"]])
    }

    @Test func pinsOnlyOfTheOblastAndTheFoundTours() {
        let points = [point("a", 100, 100), point("a", 400, 300, region: "r-naryn"), point("hidden", 300, 100)]
        let pins = TourMap.pins(for: [tour("a", ["r-chui", "r-naryn"])], in: "chui", points: points, codes: codes, zoom: zoom)
        #expect(pins.map(\.place) == [CGPoint(x: 100, y: 100)])
    }

    @Test func twoPlacesOfOneTourAreOneTourInAPin() {
        let pins = TourMap.pins(
            for: [tour("a")], in: "chui", points: [point("a", 100, 100), point("a", 101, 100)], codes: codes, zoom: zoom
        )
        #expect(pins.map { $0.tours.map(\.id) } == [["a"]])
    }

    @Test func aTapChoosesThenGoesOnThenOpens() {
        let one = TourPin(place: .zero, tour: tour("a"))
        #expect(TourMap.next(in: one, after: nil) == "a")
        #expect(TourMap.next(in: one, after: "a") == nil)
        var two = one
        two.add(tour("b"), at: CGPoint(x: 10, y: 20))
        #expect(two.place == CGPoint(x: 5, y: 10))
        #expect(TourMap.next(in: two, after: "a") == "b")
        #expect(TourMap.next(in: two, after: "b") == "a")
    }

    @Test func zoomPutsTheAreaInTheMiddle() {
        let area = CGRect(x: 200, y: 100, width: 100, height: 50)
        let zoom = MapZoom.fit(area, in: CGSize(width: 240, height: 200), padding: 20)
        #expect(zoom.scale == 2)
        #expect(zoom(CGPoint(x: area.midX, y: area.midY)) == CGPoint(x: 120, y: 100))
    }

    @Test func loadsLinksAndPlaces() async throws {
        let model = TourMapModel(
            fetchLinks: { [.init(code: "naryn", region_id: "n"), .init(code: "bishkek", region_id: nil)] },
            fetchRegions: { [CatalogRef(id: "n", name: "Центр"), CatalogRef(id: "city", name: "Бишкек"), CatalogRef(id: "x", name: "Анталья")] },
            fetchPlaces: {
                [
                    .init(tour_id: "a", locations: .init(region_id: "n", lat: 41.83, lng: 75.13)),
                    .init(tour_id: "b", locations: .init(region_id: "n", lat: nil, lng: nil)),
                    .init(tour_id: "c", locations: nil),
                ]
            }
        )
        await model.load()
        #expect(model.phase == .ready)
        #expect(model.codes == ["city": "chui", "n": "naryn"])
        #expect(model.points.map(\.tourID) == ["a"])

        model.enter("naryn", tours: [tour("a")])
        #expect(model.oblast == "naryn")
        #expect(model.chosen == "a")
        model.leave()
        #expect(model.oblast == nil)
        #expect(model.chosen == nil)
    }

    @Test func aFailureCanBeTriedAgain() async {
        struct Broken: Error {}
        var works = false
        let model = TourMapModel(
            fetchLinks: { if works { return [] } else { throw Broken() } }, fetchRegions: { [] }, fetchPlaces: { [] }
        )
        await model.load()
        #expect(model.phase == .failed(offline: false))
        works = true
        await model.load(force: true)
        #expect(model.phase == .ready)
    }

    /// The tab was left while the map was loading: not an error, it loads later.
    @Test func leavingIsNotAFailure() async {
        let model = TourMapModel(
            fetchLinks: { try await Task.sleep(for: .seconds(30)); return [] }, fetchRegions: { [] }, fetchPlaces: { [] }
        )
        let visit = Task { await model.load() }
        await Task.yield()
        visit.cancel()
        await visit.value
        #expect(model.phase == .loading)
    }

    /// The page a card opens starts from the card's own picture.
    @Test func aSeenPhotoIsThereAtOnce() async throws {
        let url = try #require(URL(string: "https://example.invalid/photo.jpg"))
        #expect(PhotoMemory.image(url) == nil)
        let picture = UIGraphicsImageRenderer(size: CGSize(width: 2, height: 2)).image { $0.fill(CGRect(x: 0, y: 0, width: 2, height: 2)) }
        PhotoMemory.keep(picture, for: url)
        #expect(PhotoMemory.image(url) === picture)
        #expect(try await PhotoMemory.load(url) === picture)
    }
}

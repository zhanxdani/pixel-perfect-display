import Foundation
import Testing
@testable import Tourricon

/// The «Туры» section's rules that need no screen and no network
/// (Features/Tours): the catalogue's filters, dates and seats, the booking
/// form's checks, the words after numbers, the price estimate.
@Suite struct ToursCatalogTests {
    private let tours = [
        CatalogTour(
            id: "a", title: "Ёлки Ала-Арчи", region_name: "Чуй", duration_hours: 9, price_kgs: 2500,
            average_rating: 4.8, total_reviews: 12, published_at: "2026-10-03", region_ids: ["chuy"],
            location_names: ["Ала-Арча"], category_ids: ["hike"]
        ),
        CatalogTour(
            id: "b", title: "Сон-Куль верхом", duration_hours: 72, format: "individual", price_kgs: 18500,
            published_at: "2026-10-02", region_ids: ["naryn"], category_ids: ["horse"]
        ),
        CatalogTour(
            id: "c", title: "Каракол", duration_hours: 48, price_kgs: 2500, average_rating: 4.2, total_reviews: 3,
            published_at: "2026-10-01", region_ids: ["issyk", "chuy"], category_ids: ["hike"]
        ),
    ]

    private func ids(_ search: CatalogSearch) -> [String] { Catalog.visible(tours, search: search).map(\.id) }

    @Test func noFiltersKeepsTheOrder() {
        #expect(ids(CatalogSearch()) == ["a", "b", "c"])
    }

    @Test func textIgnoresCaseAndYo() {
        var search = CatalogSearch()
        search.q = "  елки "
        #expect(ids(search) == ["a"])
        search.q = "АЛА-АРЧА"
        #expect(ids(search) == ["a"])
        search.q = "нет такого"
        #expect(ids(search).isEmpty)
    }

    @Test func filters() {
        var search = CatalogSearch()
        search.regions = ["naryn", "issyk"]
        #expect(ids(search) == ["b", "c"])
        search = CatalogSearch()
        search.category = "hike"
        search.priceMax = 3000
        #expect(ids(search) == ["a", "c"])
        search.minRating = 4.5
        #expect(ids(search) == ["a"])
        search = CatalogSearch()
        search.format = "individual"
        #expect(ids(search) == ["b"])
        search = CatalogSearch()
        search.minReviews = 1
        #expect(ids(search) == ["a", "c"])
    }

    @Test func durationChoices() {
        var search = CatalogSearch()
        search.duration = .day
        #expect(search.maxHours == 24 && search.minHours == nil)
        #expect(ids(search) == ["a"])
        search.duration = .days
        #expect(search.duration == .days)
        #expect(ids(search) == ["b", "c"])
        search.duration = nil
        #expect(!search.uses(.duration))
    }

    @Test func sorting() {
        var search = CatalogSearch()
        search.sort = .priceAsc
        // Equal prices keep the order they came in.
        #expect(ids(search) == ["a", "c", "b"])
        search.sort = .priceDesc
        #expect(ids(search) == ["b", "a", "c"])
        search.sort = .rating
        #expect(ids(search) == ["a", "c", "b"])
    }

    @Test func serverRankOrdersTheDefaultSort() {
        let ranked = Catalog.visible(tours, search: CatalogSearch(), rank: ["c": 0, "a": 1, "b": 2])
        #expect(ranked.map(\.id) == ["c", "a", "b"])
    }

    @Test func facetsCountWithoutTheirOwnFilter() {
        var search = CatalogSearch()
        search.category = "horse"
        search.regions = ["chuy"]
        let facets = CatalogFacets(tours: tours, search: search)
        #expect(facets.total == 0)
        // Types are counted with the region on, regions with the type on.
        #expect(facets.byCategory == ["hike": 2])
        #expect(facets.byRegion == ["naryn": 1])
        #expect(facets.allByCategory == ["hike": 2, "horse": 1])
    }

    @Test func activeFiltersAndReset() {
        var search = CatalogSearch()
        search.q = "x"
        search.regions = ["chuy"]
        search.priceMin = 100
        #expect(search.active == [.q, .region, .price])
        #expect(search.filterCount == 2)
        search.clearFilters()
        #expect(search.active == [.q])
    }

    @Test func newestFirstPutsUndatedLast() {
        let mixed = [CatalogTour(id: "x", title: "x"), CatalogTour(id: "y", title: "y", published_at: "2026-01-01")]
        #expect(Catalog.newestFirst(mixed).map(\.id) == ["y", "x"])
    }

    @MainActor @Test func modelPagesAndSearches() {
        let many = (0..<30).map { CatalogTour(id: "t\($0)", title: $0 == 7 ? "Особый" : "Тур", published_at: "2026-01-\(10 + $0)") }
        let model = CatalogModel(tours: many)
        #expect(model.visible.count == CatalogModel.pageSize)
        #expect(model.hasMore)
        model.showMore()
        #expect(model.visible.count == 2 * CatalogModel.pageSize)
        model.update { $0.q = "особый" }
        #expect(model.found.map(\.id) == ["t7"])
        #expect(!model.hasMore)
    }
}

@Suite struct ToursFormatTests {
    @Test func wordsAfterNumbers() {
        #expect(ToursFormat.word(1, .tour, language: "ru") == "тур")
        #expect(ToursFormat.word(3, .tour, language: "ru") == "тура")
        #expect(ToursFormat.word(11, .tour, language: "ru") == "туров")
        #expect(ToursFormat.word(21, .seat, language: "ru") == "место")
        #expect(ToursFormat.word(1, .day, language: "en") == "day")
        #expect(ToursFormat.word(2, .day, language: "en") == "days")
        #expect(ToursFormat.word(5, .day, language: "ky") == "күн")
    }

    @Test func durations() {
        #expect(ToursFormat.duration(hours: 72, language: "ru") == "3 дня")
        #expect(ToursFormat.duration(hours: 9, language: "ru") == "9 часов")
        #expect(ToursFormat.duration(hours: 24, language: "en") == "1 day")
        #expect(ToursFormat.duration(hours: 30, language: "en") == "30 hours")
    }

    @Test func daysDoNotShift() {
        let date = ToursFormat.day("2027-07-12")
        #expect(date != nil)
        #expect(date.map { ToursFormat.iso($0) } == "2027-07-12")
        #expect(ToursFormat.day("soon") == nil)
        let now = ToursFormat.day("2027-12-31")!.addingTimeInterval(23 * 3600)
        #expect(ToursFormat.today(now) == "2027-12-31")
        #expect(ToursFormat.iso(ToursFormat.tomorrow(now)) == "2028-01-01")
    }

    @Test func dates() {
        // 12 July 2027 is a Monday.
        #expect(ToursFormat.departureDate("2027-07-12", language: "ky") == "12-июль, дүйшөмбү")
        #expect(ToursFormat.longDate("2026-10-16", language: "ky") == "2026-ж., 16-октябрь")
        let russian = ToursFormat.longDate("2026-10-12", language: "ru")
        #expect(russian.contains("12") && russian.contains("октября") && russian.hasSuffix("2026"))
        #expect(ToursFormat.longDate("2026-10-12", language: "en").contains("October"))
    }

    @Test func currencyByCountry() {
        #expect(ToursCurrency.of(country: "kg") == .kgs)
        #expect(ToursCurrency.of(country: "KZ") == .kzt)
        #expect(ToursCurrency.of(country: "DE") == .eur)
        #expect(ToursCurrency.of(country: "US") == .usd)
        #expect(ToursCurrency.of(country: "XX") == nil)
        #expect(ToursCurrency.shown(country: nil, language: "en") == .usd)
        #expect(ToursCurrency.shown(country: nil, language: "ru") == .kgs)
    }

    @Test func estimatesAreRounded() {
        #expect(ToursCurrency.approxAmount(som: 2500, somPerUnit: 87.5) == 29)
        #expect(ToursCurrency.approxAmount(som: 18500, somPerUnit: 0.19) == 97400)
        #expect(ToursCurrency.approxAmount(som: 40000, somPerUnit: 87.5) == 455)
        #expect(ToursCurrency.approxAmount(som: 10, somPerUnit: 87.5) == 1)
    }

    @Test func photoAddresses() {
        let unsplash = ToursImage.url("https://images.unsplash.com/photo-1?w=4000&ixid=1", width: 800)?.absoluteString ?? ""
        #expect(unsplash.contains("w=800") && unsplash.contains("ixid=1") && !unsplash.contains("w=4000"))
        #expect(ToursImage.url("https://example.com/a.jpg", width: 800)?.absoluteString == "https://example.com/a.jpg")
        #expect(ToursImage.url("  ", width: 800) == nil)
        #expect(ToursImage.url("/demo/a.jpg", width: 800)?.path == "/demo/a.jpg")
    }
}

@Suite struct ToursBookingTests {
    private let now = ToursFormat.day("2027-07-01")!.addingTimeInterval(12 * 3600)

    private func makeTour(custom: Bool = true, max: Int? = 12) -> BookingForm.Tour {
        BookingForm.Tour(id: "tour", maxParticipants: max, departures: TourDepartures(allow_custom_date: custom, departures: [
            TourDeparture(id: "full", starts_on: "2027-07-05", seats_left: 0, status: "full"),
            TourDeparture(id: "few", starts_on: "2027-07-12", seats_left: 3),
            TourDeparture(id: "many", starts_on: "2027-07-19", seats_left: 40),
        ]))
    }

    private func filled(_ tour: BookingForm.Tour, departure: String? = nil) -> BookingForm {
        BookingForm(tour: tour, name: "Айгуль", phone: "+996 555 123 456", email: "", departureID: departure)
    }

    @Test func phones() {
        #expect(BookingForm.isPhone("+996 555 123 456"))
        #expect(BookingForm.isPhone("0 (555) 12-34-56"))
        #expect(!BookingForm.isPhone("12345"))
        #expect(!BookingForm.isPhone("+996 555 abc 456"))
        #expect(!BookingForm.isPhone("1234567890123456"))
    }

    @Test func emails() {
        #expect(BookingForm.isEmail(" a@b.kg "))
        #expect(!BookingForm.isEmail("a@b"))
        #expect(BookingForm.isServiceEmail("tg123@users.tourricon.app"))
        #expect(!BookingForm.isServiceEmail("a@b.kg"))
    }

    @Test func opensOnTheFirstOpenDeparture() {
        let form = filled(makeTour())
        #expect(form.departureID == "few" && !form.ownDate)
        // A full departure asked for is not chosen.
        #expect(filled(makeTour(), departure: "full").departureID == "few")
        #expect(filled(makeTour(), departure: "many").departureID == "many")
        // No departures at all: a date of one's own.
        #expect(BookingForm(tour: BookingForm.Tour(id: "t")).ownDate)
    }

    @Test func seatsLimitThePeople() {
        let tour = makeTour()
        var form = filled(tour)
        #expect(form.maxParticipants(in: tour) == 3)
        form.participants = 9
        form.clamp(in: tour)
        #expect(form.participants == 3)
        form.choose(departure: "many", in: tour)
        #expect(form.maxParticipants(in: tour) == 12)
        form.chooseOwnDate(in: tour)
        #expect(form.maxParticipants(in: tour) == 12)
        #expect(filled(makeTour(max: nil)).maxParticipants(in: makeTour(max: nil)) == 3)
        var own = BookingForm(tour: BookingForm.Tour(id: "t"))
        own.participants = 99
        own.clamp(in: BookingForm.Tour(id: "t"))
        #expect(own.participants == BookingForm.defaultMax)
    }

    @Test func noDatesWhenOnlyDeparturesAndNoneOpen() {
        let closed = BookingForm.Tour(id: "t", departures: TourDepartures(allow_custom_date: false, departures: [
            TourDeparture(id: "d", starts_on: "2027-07-05", seats_left: 0, status: "full"),
        ]))
        #expect(closed.noDates)
        #expect(!makeTour(custom: false).noDates)
        #expect(!BookingForm.Tour(id: "t").noDates)
    }

    @Test func checks() {
        let tour = makeTour()
        var form = BookingForm(tour: tour)
        form.email = "wrong"
        form.comment = String(repeating: "я", count: 1001)
        let problems = form.problems(in: tour, now: now)
        #expect(problems[.name] == "app.booking.nameRequired")
        #expect(problems[.phone] == "booking.phoneRequired")
        #expect(problems[.email] == "app.booking.emailInvalid")
        #expect(problems[.comment] == "booking.commentTooLong")
        #expect(problems[.date] == nil)
        form.phone = "123"
        #expect(form.problems(in: tour, now: now)[.phone] == "booking.phoneInvalid")
        #expect(form.request(in: tour, now: now) == nil)
    }

    @Test func ownDateRules() {
        let tour = makeTour()
        var form = filled(tour)
        form.chooseOwnDate(in: tour)
        #expect(form.problems(in: tour, now: now)[.date] == "booking.dateRequired")
        form.date = ToursFormat.day("2027-07-01")
        #expect(form.problems(in: tour, now: now)[.date] == "booking.errors.invalid_date")
        // A departure's day is booked as the departure.
        form.date = ToursFormat.day("2027-07-12")
        #expect(form.problems(in: tour, now: now)[.date] == "booking.errors.invalid_date")
        form.date = ToursFormat.day("2027-07-02")
        #expect(form.problems(in: tour, now: now).isEmpty)
        #expect(BookingForm.isAllowed(ownDate: ToursFormat.day("2027-07-02")!, in: tour, now: now))
    }

    @Test func departuresOnlyNeedsADeparture() {
        let tour = BookingForm.Tour(id: "t", departures: TourDepartures(allow_custom_date: false, departures: [
            TourDeparture(id: "d", starts_on: "2027-07-05", seats_left: 0, status: "full"),
            TourDeparture(id: "e", starts_on: "2027-07-06", seats_left: 2),
        ]))
        var form = filled(tour)
        form.departureID = "d"
        #expect(form.problems(in: tour, now: now)[.date] == "booking.departures.pickRequired")
    }

    @Test func requests() throws {
        let tour = makeTour()
        var form = filled(tour)
        form.participants = 2
        form.comment = "  Заберите из отеля "
        guard case .departure(let call) = form.request(in: tour, now: now) else {
            Issue.record("a departure request expected")
            return
        }
        #expect(call.p_departure_id == "few" && call.participants_count == 2)
        #expect(call.contact_email == nil && call.comment == "Заберите из отеля")
        // The database has no default for these: null is sent, not left out.
        let json = String(decoding: try JSONEncoder().encode(call), as: UTF8.self)
        #expect(json.contains("\"contact_email\":null"))

        form.chooseOwnDate(in: tour)
        form.date = ToursFormat.day("2027-08-01")
        form.email = "a@b.kg"
        guard case .ownDate(let own) = form.request(in: tour, now: now) else {
            Issue.record("a request for an own date expected")
            return
        }
        #expect(own.tour_id == "tour" && own.desired_date == "2027-08-01" && own.contact_email == "a@b.kg")
    }

    @Test func touristActions() {
        #expect(BookingActions.canCancel(status: "new") && BookingActions.canCancel(status: "accepted"))
        #expect(!BookingActions.canCancel(status: "completed"))
        #expect(BookingActions.canComplete(status: "accepted", desiredDate: "2027-07-01", today: "2027-07-01"))
        #expect(!BookingActions.canComplete(status: "accepted", desiredDate: "2027-07-02", today: "2027-07-01"))
        #expect(!BookingActions.canComplete(status: "new", desiredDate: "2027-07-01", today: "2027-07-05"))
    }

    @Test func cancelReasons() {
        #expect(BookingActions.reason(choice: "Изменились планы", other: false, details: " ") == "Изменились планы")
        #expect(BookingActions.reason(choice: "Изменились планы", other: false, details: "заболел") == "Изменились планы: заболел")
        #expect(BookingActions.reason(choice: nil, other: false, details: "x") == nil)
        #expect(BookingActions.reason(choice: nil, other: true, details: "  ") == nil)
        #expect(BookingActions.reason(choice: nil, other: true, details: "переезд") == "переезд")
        #expect(BookingActions.reason(choice: nil, other: true, details: String(repeating: "a", count: 600))?.count == 500)
    }
}

@Suite struct ToursSavedTests {
    @Test func savedContentSurvivesEncoding() throws {
        var content = ToursSamples.content
        content.departures = [.init(id: "d1", startsOn: "2027-07-12", seatsLeft: 3, status: "open")]
        let back = try JSONDecoder().decode(SavedTourContent.self, from: JSONEncoder().encode(content))
        #expect(back == content)
    }

    @Test func photosAreMadeSmaller() throws {
        #expect(SavedToursStore.resized(Data("not a picture".utf8), side: 100) == nil)
    }

    @Test func tourAnswersAreReadLeniently() throws {
        let json = #"{"id":"1","slug":"s","title":"T","price_kgs":"2500.00","duration_hours":9,"photos":null,"total_reviews":"3"}"#
        let card = try JSONDecoder().decode(CatalogTour.self, from: Data(json.utf8))
        #expect(card.price_kgs == 2500 && card.total_reviews == 3 && card.photos.isEmpty && card.format == "group")
        let dates = try JSONDecoder().decode(TourDepartures.self, from: Data(#"{"departures":[{"id":"d","starts_on":"2027-07-12","seats_left":2,"status":"open"}]}"#.utf8))
        #expect(dates.allow_custom_date && dates.departures.first?.isOpen == true)
    }
}

import Foundation
import Testing
@testable import Tourricon

/// The cabinet's rules that need no network (Features/Organizer/OrganizerRules.swift).
@Suite struct OrganizerRulesTests {
    // MARK: - Bookings

    @Test func newBookingIsAnswered() {
        #expect(BookingRules.allowedActions(status: .new, desiredDate: "2026-12-20", today: "2026-12-18") == [.accepted, .rejected])
    }

    @Test func acceptedBookingIsCancelledBeforeItsDate() {
        #expect(BookingRules.allowedActions(status: .accepted, desiredDate: "2026-12-20", today: "2026-12-19") == [.cancelled])
    }

    @Test func acceptedBookingIsCompletedFromItsDate() {
        #expect(BookingRules.allowedActions(status: .accepted, desiredDate: "2026-12-20", today: "2026-12-20") == [.completed, .cancelled])
        #expect(BookingRules.allowedActions(status: .accepted, desiredDate: "2026-12-20", today: "2027-01-02") == [.completed, .cancelled])
    }

    @Test func closedBookingHasNoActions() {
        for status in [BookingStatus.rejected, .completed, .cancelled, .other] {
            #expect(BookingRules.allowedActions(status: status, desiredDate: "2026-12-20", today: "2026-12-25").isEmpty)
        }
    }

    @Test func newBookingsComeFirst() {
        let sorted = BookingRules.sorted([
            OrganizerSamples.booking("a", status: .accepted, name: "A", people: 1),
            OrganizerSamples.booking("b", status: .new, name: "B", people: 1),
            OrganizerSamples.booking("c", status: .rejected, name: "C", people: 1),
            OrganizerSamples.booking("d", status: .new, name: "D", people: 1),
        ])
        #expect(sorted.map(\.id) == ["b", "d", "a", "c"])
    }

    @Test func filters() {
        let all = OrganizerSamples.bookings
        #expect(BookingRules.filtered(all, by: .new).map(\.id) == ["b1", "b2"])
        #expect(BookingRules.filtered(all, by: .accepted).map(\.id) == ["b3"])
        #expect(BookingRules.filtered(all, by: .all).count == all.count)
    }

    @Test func reasonNeedsAChoice() {
        #expect(BookingRules.reason(choice: nil, isOther: false, details: "") == .failure(.chooseReason))
        #expect(BookingRules.reason(choice: nil, isOther: false, details: "что-то") == .failure(.chooseReason))
    }

    @Test func otherReasonNeedsWords() {
        #expect(BookingRules.reason(choice: nil, isOther: true, details: "  \n") == .failure(.describeReason))
        #expect(BookingRules.reason(choice: nil, isOther: true, details: " Сломалась машина ") == .success("Сломалась машина"))
    }

    @Test func reasonJoinsChoiceAndDetails() {
        #expect(BookingRules.reason(choice: "Нет свободных мест", isOther: false, details: "") == .success("Нет свободных мест"))
        #expect(
            BookingRules.reason(choice: "Нет свободных мест", isOther: false, details: "до января")
                == .success("Нет свободных мест: до января")
        )
    }

    @Test func reasonHasALimit() {
        let long = String(repeating: "а", count: 501)
        #expect(BookingRules.reason(choice: nil, isOther: true, details: long) == .failure(.tooLong))
        #expect(BookingRules.reason(choice: nil, isOther: true, details: String(long.dropLast())) == .success(String(long.dropLast())))
    }

    // MARK: - Departures

    @Test func seatsRange() {
        #expect(!DepartureRules.seatsValid(0))
        #expect(DepartureRules.seatsValid(1))
        #expect(DepartureRules.seatsValid(500))
        #expect(!DepartureRules.seatsValid(501))
    }

    @Test func dayArithmetic() {
        #expect(DepartureRules.day("2026-12-31", adding: 1) == "2027-01-01")
        #expect(DepartureRules.day("2028-03-01", adding: -1) == "2028-02-29")
        #expect(DepartureRules.date("нет") == nil)
    }

    @Test func seriesOfSaturdays() {
        // December 2026: Saturdays are the 5th, 12th, 19th and 26th.
        let dates = DepartureRules.seriesDates(from: "2026-12-01", to: "2026-12-31", weekdays: [6])
        #expect(dates == ["2026-12-05", "2026-12-12", "2026-12-19", "2026-12-26"])
    }

    @Test func seriesOfSeveralWeekdays() {
        // Sunday the 6th and Monday the 7th.
        let dates = DepartureRules.seriesDates(from: "2026-12-05", to: "2026-12-08", weekdays: [0, 1])
        #expect(dates == ["2026-12-06", "2026-12-07"])
    }

    @Test func emptySeries() {
        #expect(DepartureRules.seriesDates(from: "2026-12-01", to: "2026-12-31", weekdays: []).isEmpty)
        #expect(DepartureRules.seriesDates(from: "2026-12-31", to: "2026-12-01", weekdays: [6]).isEmpty)
        // Monday to Friday has no Saturday.
        #expect(DepartureRules.seriesDates(from: "2026-12-07", to: "2026-12-11", weekdays: [6]).isEmpty)
    }

    @Test func seriesStopsOneOverTheLimit() {
        let every = Set(0...6)
        let dates = DepartureRules.seriesDates(from: "2026-01-01", to: "2027-12-31", weekdays: every)
        #expect(dates.count == DepartureRules.seriesLimit + 1)
        #expect(DepartureRules.seriesDates(from: "2026-01-01", to: "2026-01-10", weekdays: every, limit: 3).count == 4)
    }

    @Test func nearestDepartureSkipsPastOnes() {
        let nearest = DepartureRules.nearest([OrganizerSamples.departures])
        #expect(nearest?.departure.id == "d1")
        #expect(DepartureRules.nearest([]) == nil)
    }

    @Test func departureSeats() {
        let full = OrganizerSamples.departure("x", on: "2026-12-27", seats: 12, taken: 12)
        #expect(full.isFull)
        #expect(full.free == 0)
        let over = OrganizerSamples.departure("y", on: "2026-12-27", seats: 10, taken: 12)
        #expect(over.free == 0)
        #expect(OrganizerSamples.departure("z", on: "2026-12-27").free == 4)
    }

    // MARK: - Tours

    @Test func tourActions() {
        let published = OrganizerSamples.tour("1", "A", status: .published)
        let hidden = OrganizerSamples.tour("2", "B", status: .hidden)
        let draft = OrganizerSamples.tour("3", "C", status: .draft)
        let rejected = OrganizerSamples.tour("4", "D", status: .rejected)
        let pending = OrganizerSamples.tour("5", "E", status: .pending_review)

        #expect(TourRules.canHide(published) && !TourRules.canShow(published) && !TourRules.canSubmit(published))
        #expect(TourRules.canShow(hidden) && !TourRules.canHide(hidden))
        #expect(TourRules.canSubmit(draft) && TourRules.canSubmit(rejected))
        #expect(!TourRules.canSubmit(pending) && !TourRules.canHide(pending) && !TourRules.canShow(pending))
        #expect(TourRules.hasStats(published) && TourRules.hasStats(hidden) && !TourRules.hasStats(draft))
    }

    @Test func individualTourHasNoDepartures() {
        #expect(TourRules.hasDepartures(OrganizerSamples.tour("1", "A", status: .published)))
        #expect(!TourRules.hasDepartures(OrganizerSamples.tour("2", "B", status: .published, format: "individual")))
    }

    // MARK: - Flags

    @Test func flags() {
        func rollout(_ audience: String, percent: Double? = nil, langs: [String]? = nil) -> SiteFlagValue {
            .rollout(.init(audience: audience, percent: percent, langs: langs))
        }
        #expect(FlagRules.isOn(.plain(true), isStaff: false, language: "ru"))
        #expect(!FlagRules.isOn(.plain(false), isStaff: true, language: "ru"))
        #expect(!FlagRules.isOn(nil, isStaff: true, language: "ru"))
        #expect(FlagRules.isOn(rollout("all"), isStaff: false, language: "ru"))
        #expect(!FlagRules.isOn(rollout("off"), isStaff: true, language: "ru"))
        #expect(FlagRules.isOn(rollout("staff"), isStaff: true, language: "ru"))
        #expect(!FlagRules.isOn(rollout("staff"), isStaff: false, language: "ru"))
        #expect(!FlagRules.isOn(rollout("percent", percent: 50), isStaff: false, language: "ru"))
        #expect(FlagRules.isOn(rollout("percent", percent: 50), isStaff: true, language: "ru"))
        #expect(FlagRules.isOn(rollout("percent", percent: 100), isStaff: false, language: "ru"))
        #expect(!FlagRules.isOn(rollout("all", langs: ["ru"]), isStaff: true, language: "en"))
        #expect(FlagRules.isOn(rollout("all", langs: []), isStaff: false, language: "en"))
    }

    @Test func flagsAreRead() throws {
        let json = #"{"a": true, "b": {"audience": "percent", "percent": 25, "langs": ["ru"]}, "c": 7}"#
        let flags = try JSONDecoder().decode([String: SiteFlagValue].self, from: Data(json.utf8))
        #expect(flags["a"] == .plain(true))
        #expect(flags["b"] == .rollout(.init(audience: "percent", percent: 25, langs: ["ru"])))
        #expect(flags["c"] == .unknown)
    }

    // MARK: - Words

    @Test func russianPlurals() {
        let forms = [1: PluralForm.one, 2: .few, 4: .few, 5: .many, 11: .many, 12: .many, 14: .many, 21: .one, 22: .few, 100: .many, 111: .many, 0: .many]
        for (n, form) in forms { #expect(PluralForm.of(n, language: "ru") == form, "\(n)") }
    }

    @Test func otherPlurals() {
        #expect(PluralForm.of(1, language: "en") == .one)
        #expect(PluralForm.of(2, language: "en") == .many)
        #expect(PluralForm.of(1, language: "ky") == .many)
    }

    @Test func waitTime() {
        #expect(WaitTime.of(minutes: 14.2) == .minutes(14))
        #expect(WaitTime.of(minutes: 0) == .minutes(1))
        #expect(WaitTime.of(minutes: 59.4) == .minutes(59))
        #expect(WaitTime.of(minutes: 60) == .hours(1))
        #expect(WaitTime.of(minutes: 200) == .hours(3))
    }

    @Test func phones() {
        #expect(PhoneRules.digits("+996 555 123-456") == "996555123456")
        #expect(PhoneRules.digits("") == nil)
        #expect(PhoneRules.digits("—") == nil)
    }

    @Test func whatsAppLink() throws {
        let text = WhatsAppRules.greeting(language: "en", name: "James", organizer: "Altyn Too", tour: "Ala-Kul", date: "20 December")
        #expect(text == "Hello, James! This is Altyn Too from Tourricon about your request for the tour “Ala-Kul” on 20 December.")
        let link = try #require(WhatsAppRules.link(phone: "+996 555 123 456", text: text))
        #expect(link.host == "wa.me")
        #expect(link.path == "/996555123456")
        #expect(URLComponents(url: link, resolvingAgainstBaseURL: false)?.queryItems?.first?.value == text)
        #expect(WhatsAppRules.link(phone: "", text: text) == nil)
        #expect(WhatsAppRules.greeting(language: "ru", name: "Айгуль", organizer: "Алтын Тоо", tour: "Ала-Куль", date: "20 декабря").hasPrefix("Здравствуйте, Айгуль!"))
    }

    // MARK: - What the database sends

    @Test func bookingIsRead() throws {
        let json = #"""
        [{"id": "b1", "status": "new", "desired_date": "2026-12-20", "participants_count": 2, "comment": null,
          "cancel_reason": null, "created_at": "2026-12-17T08:15:00+00:00", "contact_name": "Айгуль",
          "contact_phone": "+996555123456", "contact_email": null, "language": "ru", "tourist_id": null,
          "departure_id": "d1",
          "tours": {"id": "t1", "title": "Ала-Куль", "slug": "ala-kul", "price_kgs": 4500, "organizer_id": "o", "start_point": null}},
         {"id": "b2", "status": "waitlisted", "desired_date": "2026-12-20", "participants_count": 1, "comment": "x",
          "cancel_reason": null, "created_at": "2026-12-17T08:15:00+00:00", "contact_name": "B",
          "contact_phone": "", "contact_email": null, "language": "en", "tourist_id": "u", "departure_id": null,
          "tours": null}]
        """#
        let bookings = try JSONDecoder().decode([OrganizerBooking].self, from: Data(json.utf8))
        #expect(bookings[0].status == .new)
        #expect(bookings[0].tour?.price_kgs == 4500)
        #expect(!bookings[0].hasAccount)
        // A status this build does not know does not break the list.
        #expect(bookings[1].status == .other)
        #expect(bookings[1].hasAccount)
        #expect(bookings[1].tour == nil)
    }

    @Test func tourIsReadWithItsCover() throws {
        let json = #"""
        {"id": "t1", "slug": "s", "title": "T", "price_kgs": 4500.5, "status": "published", "rejection_reason": null,
         "published_at": null, "something_new": 1,
         "tour_media": [{"url": "b.jpg", "is_cover": false, "sort_order": 0}, {"url": "a.jpg", "is_cover": true, "sort_order": 5}]}
        """#
        let tour = try JSONDecoder().decode(OrganizerTour.self, from: Data(json.utf8))
        #expect(tour.cover_url == "a.jpg")
        // Columns of later migrations have defaults.
        #expect(tour.rejection_codes.isEmpty && !tour.edited_after_review && tour.format == "group")
    }

    @Test func attendanceMarkIsSentAsNull() throws {
        let cleared = try JSONEncoder().encode(OrganizerMarkAttendance(p_booking_id: "b", p_status: nil))
        let json = try #require(JSONSerialization.jsonObject(with: cleared) as? [String: Any])
        #expect(json["p_status"] is NSNull)
        #expect(json["p_booking_id"] as? String == "b")
    }

    @Test func participantsListSurvivesTheStore() throws {
        let data = try JSONEncoder().encode(OrganizerSamples.participants)
        // The database's own name for new requests.
        #expect(String(decoding: data, as: UTF8.self).contains("\"new\""))
        #expect(try JSONDecoder().decode(ParticipantsList.self, from: data) == OrganizerSamples.participants)
    }
}

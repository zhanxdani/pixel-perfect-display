import Foundation
import Testing
@testable import Tourricon

/// The trips of the «В походе» tab and its reminder (Features/Hike/HikeTrips.swift,
/// HikeReminders.swift): what is kept from the server's answers and when the
/// reminder rings. No network, no store, no notification centre.
@Suite struct HikeTripsTests {
    private func booking(_ id: String, _ status: String, _ date: String, title: String = "Original") -> HikeBookingRow {
        HikeBookingRow(id: id, status: status, desired_date: date, participants_count: 2, tours: .init(title: title, slug: "slug-\(id)"))
    }

    private func confirmed(_ id: String, _ date: String, title: String = "Translated") -> HikeMyTrips.Row {
        HikeMyTrips.Row(booking_id: id, date: date, tour: .init(slug: "slug-\(id)", title: title), start_point: "Площадь", organizer: "Айбек")
    }

    @Test func bookingsAndConfirmedTripsBecomeOneListNearestFirst() {
        let trips = HikeTripsRules.merge(
            bookings: [booking("b", "new", "2027-08-01"), booking("a", "accepted", "2027-07-12")],
            confirmed: [confirmed("a", "2027-07-12")], kept: [], today: "2027-07-01"
        )
        #expect(trips.map(\.bookingID) == ["a", "b"])
        #expect(trips[0].isConfirmed)
        #expect(trips[0].tourTitle == "Translated")
        #expect(trips[0].startPoint == "Площадь")
        #expect(trips[0].organizer == "Айбек")
        #expect(trips[0].people == 2)
        #expect(!trips[1].isConfirmed)
        #expect(HikeTripsRules.nearest(trips)?.bookingID == "a")
    }

    @Test func theProgrammeReadBeforeStaysWithItsBooking() {
        var kept = HikeTrip(bookingID: "a", status: "accepted", date: "2027-07-12", tourSlug: "slug-a", tourTitle: "T")
        kept.days = [.init(number: 1, title: "D", text: nil)]
        kept.bring = ["Boots"]
        let trips = HikeTripsRules.merge(
            bookings: [booking("a", "accepted", "2027-07-13")], confirmed: [confirmed("a", "2027-07-13")],
            kept: [kept], today: "2027-07-01"
        )
        #expect(trips[0].date == "2027-07-13")
        #expect(trips[0].bring == ["Boots"])
        #expect(trips[0].days.count == 1)
    }

    /// Until the tour's page is read the card says that the programme will come;
    /// a tour without one must not promise it for ever.
    @Test func aTourWithoutAProgrammeDoesNotPromiseOne() throws {
        var trip = HikeTrip(bookingID: "a", status: "accepted", date: "2027-07-12", tourSlug: "slug-a", tourTitle: "T")
        #expect(!trip.hasNoProgramme)
        trip.pageRead = true
        #expect(trip.hasNoProgramme)
        let again = HikeTripsRules.merge(
            bookings: [booking("a", "accepted", "2027-07-12")], confirmed: [confirmed("a", "2027-07-12")],
            kept: [trip], today: "2027-07-01"
        )
        #expect(again[0].hasNoProgramme)
        trip.bring = ["Boots"]
        #expect(!trip.hasNoProgramme)
    }

    /// The copy an older version of the app left on the phone has no mark.
    @Test func aTripKeptByAnOlderVersionIsStillRead() throws {
        let old = #"{"bookingID":"a","status":"accepted","date":"2027-07-12","tourTitle":"T","days":[],"bring":[]}"#
        let trip = try JSONDecoder().decode(HikeTrip.self, from: Data(old.utf8))
        #expect(trip.pageRead == nil)
        #expect(!trip.hasNoProgramme)
    }

    @Test func aCancelledBookingLeaves() {
        let kept = HikeTrip(bookingID: "a", status: "accepted", date: "2027-07-12", tourTitle: "T")
        #expect(HikeTripsRules.merge(bookings: [], confirmed: [], kept: [kept], today: "2027-07-01").isEmpty)
    }

    @Test func withoutTheBookingsAnswerWaitingRequestsAreKept() {
        let kept = [
            HikeTrip(bookingID: "w", status: "new", date: "2027-07-20", tourTitle: "W"),
            HikeTrip(bookingID: "gone", status: "accepted", date: "2027-07-12", tourTitle: "G"),
        ]
        let trips = HikeTripsRules.merge(bookings: nil, confirmed: [confirmed("a", "2027-07-15")], kept: kept, today: "2027-07-01")
        #expect(trips.map(\.bookingID) == ["a", "w"])
    }

    @Test func yesterdaysTripLeavesTheKeptCopy() {
        let kept = [
            HikeTrip(bookingID: "old", status: "accepted", date: "2027-07-11", tourTitle: "O"),
            HikeTrip(bookingID: "today", status: "accepted", date: "2027-07-12", tourTitle: "T"),
        ]
        #expect(HikeTripsRules.upcoming(kept, today: "2027-07-12").map(\.bookingID) == ["today"])
    }

    @Test func nearestIsTheNearestConfirmed() {
        let trips = [
            HikeTrip(bookingID: "w", status: "new", date: "2027-07-10", tourTitle: "W"),
            HikeTrip(bookingID: "a", status: "accepted", date: "2027-07-12", tourTitle: "A"),
        ]
        #expect(HikeTripsRules.nearest(trips)?.bookingID == "a")
        #expect(HikeTripsRules.nearest([trips[0]]) == nil)
    }

    @Test func todayIsTheDayInBishkek() {
        // 2027-07-11 19:30 UTC is 01:30 of the 12th in Bishkek (UTC+6).
        var utc = Calendar(identifier: .gregorian)
        utc.timeZone = TimeZone(secondsFromGMT: 0)!
        let moment = utc.date(from: DateComponents(year: 2027, month: 7, day: 11, hour: 19, minute: 30))!
        #expect(HikeDates.today(moment) == "2027-07-12")
        #expect(HikeDates.clock(7 * 60 + 5) == "07:05")
    }
}

@Suite struct HikeRemindersTests {
    private let calendar = HikeDates.calendar

    private func at(_ year: Int, _ month: Int, _ day: Int, _ hour: Int, _ minute: Int = 0) -> Date {
        calendar.date(from: DateComponents(timeZone: calendar.timeZone, year: year, month: month, day: day, hour: hour, minute: minute))!
    }

    private func trip(_ id: String, _ date: String, status: String = "accepted") -> HikeTrip {
        HikeTrip(bookingID: id, status: status, date: date, tourTitle: "Tour \(id)", startPoint: "Place")
    }

    private func note(_ id: String, _ minutes: Int?) -> HikeTripNote { HikeTripNote(bookingID: id, meetingMinutes: minutes) }

    @Test func ringsTwoHoursBeforeTheMeetingInBishkek() {
        let planned = HikeReminders.plan(
            [trip("a", "2027-07-12")], notes: ["a": note("a", 8 * 60 + 30)], now: at(2027, 7, 10, 12), calendar: calendar
        )
        #expect(planned.count == 1)
        #expect(planned[0].id == "hike:a:2h")
        #expect(planned[0].fire.year == 2027)
        #expect(planned[0].fire.month == 7)
        #expect(planned[0].fire.day == 12)
        #expect(planned[0].fire.hour == 6)
        #expect(planned[0].fire.minute == 30)
        #expect(planned[0].fire.timeZone == calendar.timeZone)
        #expect(planned[0].meetingMinutes == 8 * 60 + 30)
        #expect(planned[0].place == "Place")
    }

    @Test func anEarlyMeetingRingsTheEveningBefore() {
        let planned = HikeReminders.plan(
            [trip("a", "2027-07-12")], notes: ["a": note("a", 60)], now: at(2027, 7, 10, 12), calendar: calendar
        )
        #expect(planned[0].fire.day == 11)
        #expect(planned[0].fire.hour == 23)
    }

    @Test func nothingWithoutAMeetingTime() {
        let trips = [trip("a", "2027-07-12"), trip("b", "2027-07-13")]
        #expect(HikeReminders.plan(trips, notes: ["a": note("a", nil)], now: at(2027, 7, 10, 12), calendar: calendar).isEmpty)
    }

    @Test func nothingForABookingThatIsNotConfirmed() {
        let planned = HikeReminders.plan(
            [trip("a", "2027-07-12", status: "new")], notes: ["a": note("a", 600)], now: at(2027, 7, 10, 12), calendar: calendar
        )
        #expect(planned.isEmpty)
    }

    @Test func aMomentThatHasPassedIsNotSet() {
        let trips = [trip("a", "2027-07-12")]
        let notes = ["a": note("a", 10 * 60)]
        #expect(HikeReminders.plan(trips, notes: notes, now: at(2027, 7, 12, 7, 59), calendar: calendar).count == 1)
        #expect(HikeReminders.plan(trips, notes: notes, now: at(2027, 7, 12, 8), calendar: calendar).isEmpty)
    }

    @Test func aChangedDateOrTimeMovesTheSameReminder() {
        let first = HikeReminders.plan([trip("a", "2027-07-12")], notes: ["a": note("a", 600)], now: at(2027, 7, 1, 12), calendar: calendar)
        let moved = HikeReminders.plan([trip("a", "2027-07-14")], notes: ["a": note("a", 720)], now: at(2027, 7, 1, 12), calendar: calendar)
        #expect(first[0].id == moved[0].id)
        #expect(moved[0].fire.day == 14)
        #expect(moved[0].fire.hour == 10)
    }

    @Test func nearestFirstAndNoMoreThanTheLimit() {
        let trips = (1...15).map { trip("b\($0)", String(format: "2027-08-%02d", 16 - $0)) }
        let notes = Dictionary(uniqueKeysWithValues: trips.map { ($0.bookingID, note($0.bookingID, 600)) })
        let planned = HikeReminders.plan(trips, notes: notes, now: at(2027, 7, 1, 12), calendar: calendar)
        #expect(planned.count == HikeReminders.limit)
        #expect(planned.first?.bookingID == "b15")
        #expect(planned.map { $0.fire.day ?? 0 } == Array(1...HikeReminders.limit))
    }

    @Test func onlyTheTabsOwnOutdatedRemindersAreRemoved() {
        let planned = HikeReminders.plan([trip("a", "2027-07-12")], notes: ["a": note("a", 600)], now: at(2027, 7, 1, 12), calendar: calendar)
        let pending = ["hike:a:2h", "hike:gone:2h", "trip:a:eve", "trip:a:day", "other"]
        #expect(HikeReminders.stale(pending: pending, planned: planned) == ["hike:gone:2h"])
        #expect(HikeReminders.stale(pending: pending, planned: []) == ["hike:a:2h", "hike:gone:2h"])
    }
}

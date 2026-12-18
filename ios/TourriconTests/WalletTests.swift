import Foundation
import SwiftData
import Testing
@testable import Tourricon

/// The ticket of a confirmed booking (Features/Wallet): reading the database's
/// answer, which day is the tour's day, what the Live Activity shows when, and
/// the copy kept on the phone.
@Suite struct WalletTests {
    /// One element of my_tour_tickets() as the database writes it.
    private static let json = """
    [{
      "booking_id": "7f100000-0000-4000-8000-000000000011",
      "reference": "7F100000",
      "date": "2027-07-12",
      "people": 3,
      "traveller": "Айжан",
      "tour": {"slug": "ala-kul", "title": "Озеро Ала-Куль"},
      "duration_hours": 10,
      "meeting": {
        "place": "Бишкек, площадь Ала-Тоо", "time": "07:30", "time_zone": "Asia/Bishkek",
        "day_starts_at": "2027-07-11T18:00:00+00:00", "starts_at": "2027-07-12T01:30:00+00:00",
        "lat": 42.8746, "lng": 74.5698
      },
      "ends_at": "2027-07-12T11:30:00+00:00",
      "organizer": {"name": "Ала-Арча Тур", "phone": "+996555000002", "whatsapp": null, "telegram": "alaarcha"},
      "version": "20270701T080000Z"
    }, {
      "booking_id": "7f100000-0000-4000-8000-000000000012",
      "reference": "7F100000",
      "date": "2027-07-12",
      "people": 1,
      "traveller": null,
      "tour": {"slug": "city", "title": "Прогулка по городу"},
      "duration_hours": null,
      "meeting": {
        "place": null, "time": null, "time_zone": "Asia/Bishkek",
        "day_starts_at": "2027-07-11T18:00:00.000+00:00", "starts_at": null, "lat": null, "lng": null
      },
      "ends_at": null,
      "organizer": {"name": null, "phone": null, "whatsapp": null, "telegram": null},
      "version": "20270701T090000Z"
    }]
    """

    private func tickets() throws -> [WalletTicket] {
        try WalletTicket.decoder.decode([WalletTicket].self, from: Data(Self.json.utf8))
    }

    private func at(_ iso: String) -> Date { WalletTicket.moment(iso)! }

    @Test func readsTheDatabaseAnswer() throws {
        let all = try tickets()
        #expect(all.count == 2)
        let timed = all[0]
        #expect(timed.tour.title == "Озеро Ала-Куль")
        #expect(timed.people == 3)
        #expect(timed.meeting.time == "07:30")
        #expect(timed.meeting.starts_at == at("2027-07-12T01:30:00Z"))
        #expect(timed.ends_at == at("2027-07-12T11:30:00Z"))
        #expect(timed.meeting.lat == 42.8746)
        // The hour the tour ends, on the clock of the meeting point.
        #expect(timed.endTimeText == "17:30")

        let bare = all[1]
        #expect(bare.meeting.starts_at == nil)
        #expect(bare.meeting.place == nil)
        // A moment with a fraction of a second is read too.
        #expect(bare.meeting.day_starts_at == at("2027-07-11T18:00:00Z"))
        #expect(bare.endTimeText == nil)
    }

    @Test func aTicketSurvivesBeingKept() throws {
        let ticket = try tickets()[0]
        let data = try WalletTicket.encoder.encode(ticket)
        #expect(try WalletTicket.decoder.decode(WalletTicket.self, from: data) == ticket)
    }

    @Test func theDayOfATourWithAnHour() throws {
        let ticket = try tickets()[0]
        // The evening before, in Bishkek: not yet.
        #expect(ticket.phase(at: at("2027-07-11T17:59:00Z")) == nil)
        // From midnight in Bishkek until the meeting: the countdown.
        #expect(ticket.phase(at: at("2027-07-11T18:00:00Z")) == .waiting)
        #expect(ticket.phase(at: at("2027-07-12T01:29:59Z")) == .waiting)
        // From the meeting until the end: «Тур идёт».
        #expect(ticket.phase(at: at("2027-07-12T01:30:00Z")) == .onTour)
        #expect(ticket.phase(at: at("2027-07-12T11:29:59Z")) == .onTour)
        // Over.
        #expect(ticket.phase(at: at("2027-07-12T11:30:00Z")) == nil)
    }

    @Test func theDayOfATourWithoutAnHour() throws {
        let ticket = try tickets()[1]
        #expect(ticket.phase(at: at("2027-07-11T17:59:59Z")) == nil)
        #expect(ticket.phase(at: at("2027-07-11T18:00:00Z")) == .today)
        #expect(ticket.phase(at: at("2027-07-12T17:59:59Z")) == .today)
        // The day is over at midnight in Bishkek.
        #expect(ticket.phase(at: at("2027-07-12T18:00:00Z")) == nil)
    }

    @Test func nothingStartsWithoutATicketForToday() throws {
        let all = try tickets()
        #expect(WalletTicket.ofToday(all, at: at("2027-07-10T12:00:00Z")) == nil)
        #expect(WalletTicket.ofToday(all, at: at("2027-07-13T12:00:00Z")) == nil)
        #expect(WalletTicket.ofToday([], at: at("2027-07-12T03:00:00Z")) == nil)
        // Both are today: the one whose day began first — the tour without an hour.
        #expect(WalletTicket.ofToday(all, at: at("2027-07-12T03:00:00Z"))?.booking_id == all[1].booking_id)
        // In the evening only the tour without an hour is still «today».
        #expect(WalletTicket.ofToday(all, at: at("2027-07-12T12:00:00Z"))?.booking_id == all[1].booking_id)
        #expect(WalletTicket.ofToday([all[0]], at: at("2027-07-12T03:00:00Z"))?.booking_id == all[0].booking_id)
    }

    @MainActor
    @Test func theActivityOfATicket() throws {
        let ticket = try tickets()[0]
        let attributes = TourDayActivity.attributes(of: ticket)
        #expect(attributes.bookingID == ticket.booking_id)
        #expect(attributes.title == "Озеро Ала-Куль")
        #expect(attributes.place == "Бишкек, площадь Ала-Тоо")
        #expect(attributes.meetingAt == ticket.meeting.starts_at)
        #expect(attributes.endsAt == ticket.ends_at)
        #expect(attributes.link?.absoluteString == "https://tourricon.com/account/bookings?id=\(ticket.booking_id)")
        #expect(TourDayActivity.same(attributes, TourDayActivity.attributes(of: ticket)))
        var moved = ticket
        moved.meeting.starts_at = ticket.meeting.starts_at?.addingTimeInterval(1800)
        #expect(!TourDayActivity.same(attributes, TourDayActivity.attributes(of: moved)))

        // Before the meeting the content goes stale at the meeting time, and
        // a stale countdown is drawn as «Тур идёт».
        let before = TourDayActivity.content(of: ticket, at: at("2027-07-12T00:00:00Z"))
        #expect(before.state.phase == .waiting)
        #expect(before.staleDate == ticket.meeting.starts_at)
        #expect(attributes.phase(before.state, isStale: false) == .waiting)
        #expect(attributes.phase(before.state, isStale: true) == .onTour)
        let after = TourDayActivity.content(of: ticket, at: at("2027-07-12T02:00:00Z"))
        #expect(after.state.phase == .onTour)
        #expect(after.staleDate == nil)

        // A tour without an hour never turns into «Тур идёт» by itself.
        let bare = try tickets()[1]
        let today = TourDayActivity.content(of: bare, at: at("2027-07-12T02:00:00Z"))
        #expect(today.state.phase == .today)
        #expect(TourDayActivity.attributes(of: bare).phase(today.state, isStale: true) == .today)
    }

    @MainActor
    @Test func theCopyOnThePhoneBelongsToOneAccount() throws {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent("wallet-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: directory) }
        let container = OfflineStore.container("wallet", for: [StoredTicket.self], in: directory)
        let all = try tickets()

        let store = WalletTickets(container: container)
        store.store(all, userID: "user-1")
        #expect(store.tickets.count == 2)
        #expect(store.ticket(bookingID: all[0].booking_id.uppercased()) == all[0])

        // After a relaunch the tickets are read from the phone, without the server.
        let relaunched = WalletTickets(container: container)
        relaunched.open(userID: "user-1")
        #expect(relaunched.tickets == store.tickets)
        #expect(!relaunched.isFresh)

        // Another account on the same phone does not see them.
        let other = WalletTickets(container: container)
        other.open(userID: "user-2")
        #expect(other.tickets.isEmpty)

        // A new answer replaces the old one: a cancelled booking is gone.
        relaunched.store([all[1]], userID: "user-1")
        #expect(relaunched.tickets == [all[1]])

        // Signing out removes the copy.
        relaunched.open(userID: nil)
        #expect(relaunched.tickets.isEmpty)
        let afterSignOut = WalletTickets(container: container)
        afterSignOut.open(userID: "user-1")
        #expect(afterSignOut.tickets.isEmpty)
    }
}

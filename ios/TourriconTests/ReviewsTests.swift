import Foundation
import Supabase
import Testing
@testable import Tourricon

/// «Как прошёл тур?» (docs/ios-reviews.md): which trip is asked about, when
/// the phone reminds, and what stays on it.
@Suite struct ReviewsTests {
    private func moment(_ text: String) throws -> Date { try #require(TripReviewRules.date(text)) }

    private func trip(
        _ id: String = "b1", status: String = "completed", day: String = "2026-12-01", hours: Double? = 9,
        changed: String? = "2026-12-02T10:00:00+00:00"
    ) -> ReviewTrip {
        ReviewTrip(
            id: id, status: status, desired_date: day, created_at: "2026-11-01T10:00:00+00:00", status_changed_at: changed,
            tours: .init(title: "Ала-Арча", duration_hours: hours, tour_media: nil)
        )
    }

    private func review(_ booking: String = "b1", at: String = "2026-12-03T10:00:00+00:00") -> MyReview {
        MyReview(id: "r-\(booking)", booking_id: booking, rating: 5, text: nil, organizer_reply: nil, status: "published", created_at: at)
    }

    private func store() throws -> UserDefaults {
        let name = "reviews.\(UUID().uuidString)"
        return try #require(UserDefaults(suiteName: name))
    }

    @Test func readsWhatTheDatabaseAnswers() throws {
        let json = """
        [{"id": "b1", "status": "accepted", "desired_date": "2026-12-01", "created_at": "2026-11-01T10:00:00.123456+00:00",
          "status_changed_at": null, "tours": {"title": "Ала-Арча", "duration_hours": 72, "tour_media": [
            {"url": "second", "is_cover": false, "sort_order": 0}, {"url": "cover", "is_cover": true, "sort_order": 3}]}},
         {"id": "b2", "status": "completed", "desired_date": "2026-10-01", "created_at": "2026-09-01T10:00:00+00:00",
          "status_changed_at": "2026-10-02T10:00:00+00:00", "tours": null}]
        """
        let trips = try JSONDecoder().decode([ReviewTrip].self, from: Data(json.utf8))
        #expect(trips[0].cover == "cover")
        #expect(trips[0].title == "Ала-Арча")
        #expect(TripReviewRules.date(trips[0].created_at) != nil)
        #expect(!trips[1].title.isEmpty)
    }

    @Test func aCompletedTripIsReviewedForSixtyDays() throws {
        #expect(TripReviewRules.canReview(trip(), now: try moment("2026-12-02T10:00:01+00:00")))
        #expect(TripReviewRules.canReview(trip(), now: try moment("2027-01-31T09:59:00+00:00")))
        #expect(!TripReviewRules.canReview(trip(), now: try moment("2027-01-31T10:01:00+00:00")))
        #expect(!TripReviewRules.canReview(trip(status: "new"), now: try moment("2026-12-03T10:00:00+00:00")))
        #expect(!TripReviewRules.canReview(trip(status: "cancelled"), now: try moment("2026-12-03T10:00:00+00:00")))
    }

    /// Three days from 1 December end with the 3rd: midnight in Bishkek is 18:00 UTC.
    @Test func aConfirmedTripIsAskedAboutOnlyWhenItIsOver() throws {
        let long = trip(status: "accepted", hours: 72, changed: "2026-11-05T10:00:00+00:00")
        #expect(!TripReviewRules.canReview(long, now: try moment("2026-12-03T17:59:00+00:00")))
        #expect(TripReviewRules.canReview(long, now: try moment("2026-12-03T18:00:00+00:00")))
        #expect(!TripReviewRules.canReview(long, now: try moment("2027-02-02T18:01:00+00:00")))
    }

    @Test func theLatestTripWithoutAReviewIsAsked() throws {
        let now = try moment("2026-12-10T10:00:00+00:00")
        let trips = [trip("old", day: "2026-11-20"), trip("new", day: "2026-12-01"), trip("far", status: "accepted", day: "2027-01-01")]
        #expect(TripReviewRules.next(trips, reviewed: [], later: [], now: now)?.id == "new")
        #expect(TripReviewRules.next(trips, reviewed: ["new"], later: [], now: now)?.id == "old")
        #expect(TripReviewRules.next(trips, reviewed: ["new"], later: ["old"], now: now) == nil)
    }

    /// «Дополнение к группе»: a trip of friends has one review, on its main booking (create_review refuses the rest).
    @Test func anAdditionToAGroupIsNotAskedAbout() throws {
        let json = """
        [{"id": "g1", "is_host": true, "booking_id": "main", "bookings": [{"id": "main"}, {"id": "more"}]},
         {"id": "g2", "is_host": false, "booking_id": "theirs", "bookings": null}]
        """
        let groups = try JSONDecoder().decode([GroupTripBookings].self, from: Data(json.utf8))
        let trips = [trip("main"), trip("more"), trip("alone")]
        #expect(TripReviewRules.withoutAdditions(trips, groups: groups).map(\.id) == ["main", "alone"])
        #expect(TripReviewRules.withoutAdditions(trips, groups: []).count == 3)
    }

    @Test func aReviewIsEditedForSevenDays() throws {
        #expect(TripReviewRules.canEdit(review(), now: try moment("2026-12-10T09:59:00+00:00")))
        #expect(!TripReviewRules.canEdit(review(), now: try moment("2026-12-10T10:01:00+00:00")))
    }

    @Test func theTextIsCountedAsTheDatabaseCountsIt() {
        #expect(TripReviewRules.count("  два слова \n") == 9)
        // A family of three is one picture and five characters of the database.
        #expect(TripReviewRules.count("👨‍👩‍👧") == 5)
        let enough = String(repeating: "а", count: 20)
        #expect(TripReviewRules.isReady(rating: 5, text: enough))
        #expect(!TripReviewRules.isReady(rating: 0, text: enough))
        #expect(!TripReviewRules.isReady(rating: 5, text: String(repeating: "а", count: 19) + "   "))
        #expect(!TripReviewRules.isReady(rating: 5, text: String(repeating: "а", count: 2001)))
    }

    @Test func theReminderRingsTheEveningAfter() throws {
        let trips = [
            trip("day", status: "accepted", day: "2026-12-25"), trip("long", status: "accepted", day: "2026-12-24", hours: 72),
            trip("done", day: "2026-12-25"), trip("past", status: "accepted", day: "2026-12-01"),
        ]
        let now = try moment("2026-12-22T10:00:00+00:00")
        let planned = ReviewReminders.plan(trips, reviewed: [], later: [], now: now)
        #expect(planned.map(\.id) == ["review:day", "review:long"])
        #expect(planned[0].fire.day == 26)
        #expect(planned[0].fire.hour == 18)
        #expect(planned[1].fire.day == 27)
        #expect(ReviewReminders.plan(trips, reviewed: ["day"], later: ["long"], now: now).isEmpty)
        let many = (1...9).map { trip("b\($0)", status: "accepted", day: "2027-01-0\($0)") }
        #expect(ReviewReminders.plan(many, reviewed: [], later: [], now: now).count == ReviewReminders.limit)
    }

    @MainActor @Test func aDraftStaysUntilItIsPublishedOrThePersonSignsOut() throws {
        let store = try store()
        let model = ReviewsModel(trips: [trip()], defaults: store)
        model.keep(.init(rating: 4, text: "Очень красиво"), for: "b1")
        #expect(ReviewsModel(trips: [], defaults: store).draft(of: "b1")?.text == "Очень красиво")
        model.keep(.init(rating: 0, text: "  "), for: "b1")
        #expect(model.draft(of: "b1") == nil)

        model.keep(.init(rating: 4, text: "Очень красиво"), for: "b1")
        model.putOff(trip())
        model.forget()
        #expect(model.draft(of: "b1") == nil)
        #expect(model.later.isEmpty)
        #expect(model.trips.isEmpty)
        #expect(!store.dictionaryRepresentation().keys.contains { $0.hasPrefix(ReviewsModel.prefix) })
    }

    /// Put off on «В походе», the question is still on the booking's page.
    @MainActor @Test func putOffIsNotRefused() throws {
        let now = try moment("2026-12-10T10:00:00+00:00")
        let model = ReviewsModel(trips: [trip()], defaults: try store())
        #expect(model.ask(now: now)?.id == "b1")
        model.putOff(trip())
        #expect(model.ask(now: now) == nil)
        #expect(model.ask(bookingID: "b1", now: now)?.id == "b1")

        // The older trip is not asked about instead; the next one will be.
        let several = ReviewsModel(
            trips: [trip("new"), trip("old", day: "2026-11-20"), trip("ahead", status: "accepted", day: "2026-12-12")],
            defaults: try store()
        )
        several.putOff(trip("new"), now: now)
        #expect(several.ask(now: now) == nil)
        #expect(several.ask(bookingID: "old", now: now)?.id == "old")
        #expect(several.ask(now: try moment("2026-12-13T10:00:00+00:00"))?.id == "ahead")

        let written = ReviewsModel(trips: [trip()], reviews: [review()], defaults: try store())
        #expect(written.ask(bookingID: "b1", now: now) == nil)
    }

    /// «Мои отзывы»: the trips that wait, put off or not, then what is written, newest first.
    @MainActor @Test func theListHasTheWaitingTripsAndTheWrittenReviews() throws {
        let now = try moment("2026-12-10T10:00:00+00:00")
        let model = ReviewsModel(
            trips: [trip("old", day: "2026-11-20"), trip("new"), trip("done"), trip("ahead", status: "accepted", day: "2026-12-12")],
            reviews: [review("done"), review("last year", at: "2025-12-03T10:00:00+00:00")], defaults: try store()
        )
        model.putOff(trip("new"), now: now)
        #expect(model.waiting(now: now).map(\.id) == ["new", "old"])
        // A review older than the trips the app keeps is still in the list.
        #expect(model.written.map(\.booking_id) == ["done", "last year"])
    }

    @Test func aReviewKnowsItsTour() throws {
        let json = """
        [{"id": "r1", "booking_id": "b1", "rating": 4, "text": null, "organizer_reply": null, "status": "published",
          "created_at": "2025-06-03T10:00:00+00:00", "tours": {"title": "Ала-Куль", "duration_hours": 72,
          "tour_media": [{"url": "cover", "is_cover": true, "sort_order": 0}]}},
         {"id": "r2", "booking_id": "b2", "rating": 1, "text": "…", "organizer_reply": null, "status": "hidden",
          "created_at": "2025-05-03T10:00:00+00:00", "tours": null}]
        """
        let reviews = try JSONDecoder().decode([MyReview].self, from: Data(json.utf8))
        #expect(reviews[0].tours?.title == "Ала-Куль")
        #expect(reviews[0].tours?.cover == "cover")
        #expect(reviews[1].tours == nil)
    }

    @Test func aRefusalIsSaidInWords() {
        let late = PostgrestError(hint: "too_late", code: "42501", message: "review_too_late: Срок, когда можно оставить отзыв, истёк")
        #expect(ReviewText.failure(late) == ReviewText.string("error.too_late"))
        #expect(ReviewText.failure(URLError(.notConnectedToInternet)) == ToursText.string("error.offline"))
        #expect(ReviewText.failure(PostgrestError(message: "what")) == ToursText.string("error.generic"))
    }

    @Test func everyWordIsInEveryLanguage() throws {
        func keys(_ language: String) throws -> Set<String> {
            let path = try #require(Bundle.main.path(forResource: "Reviews", ofType: "strings", inDirectory: nil, forLocalization: language))
            return Set(try #require(NSDictionary(contentsOfFile: path) as? [String: String]).keys)
        }
        let ru = try keys("ru")
        #expect(ru.count > 30)
        #expect(try keys("en") == ru)
        #expect(try keys("ky") == ru)
        for rating in 1...5 { #expect(ru.contains("rating.\(rating)")) }
    }
}

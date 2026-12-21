import Foundation
import Testing
@testable import Tourricon

/// The rules of reviews, reply templates, a tour's statistics and the
/// organizer's profile (Features/Organizer/OrganizerMoreRules.swift).
@Suite struct OrganizerMoreRulesTests {
    // MARK: - Reviews

    @Test func emptyReplyIsNotSent() {
        #expect(!ReviewRules.isReplyReady("  \n "))
        #expect(ReviewRules.isReplyReady(" Спасибо! "))
    }

    @Test func reviewsAreDecoded() throws {
        let json = """
        [{"id":"r1","rating":5,"text":null,"organizer_reply":null,"created_at":"2026-12-10T09:30:00+00:00",
          "tour_id":"t1","tour_title":"Тур","author_name":null}]
        """
        let reviews = try JSONDecoder().decode([OrganizerReview].self, from: Data(json.utf8))
        #expect(reviews.first?.rating == 5)
        #expect(reviews.first?.organizer_reply == nil)
    }

    // MARK: - Reply templates

    private func template(_ id: String, _ title: String = "T") -> ReplyTemplate {
        ReplyTemplate(id: id, title: title, body: "B", lang: "ru")
    }

    @Test func newTemplateGoesToTheEnd() {
        let list = ReplyTemplateRules.apply(
            .save(id: nil, title: "Новый", body: "Текст", lang: "en"), to: [template("a"), template("b")]
        )
        #expect(list.map(\.id) == ["a", "b", "new"])
        #expect(list.last?.lang == "en")
    }

    @Test func savedTemplateKeepsItsPlace() {
        let list = ReplyTemplateRules.apply(
            .save(id: "a", title: "Иначе", body: "Текст", lang: "ru"), to: [template("a"), template("b")]
        )
        #expect(list.map(\.id) == ["a", "b"])
        #expect(list.first?.title == "Иначе")
    }

    @Test func deletedTemplateIsGone() {
        #expect(ReplyTemplateRules.apply(.delete(id: "a"), to: [template("a"), template("b")]).map(\.id) == ["b"])
    }

    @Test func orderFollowsTheIds() {
        let list = ReplyTemplateRules.apply(
            .order(ids: ["b", "x", "a"]), to: [template("a"), template("b")]
        )
        #expect(list.map(\.id) == ["b", "a"])
    }

    @Test func templateMovesByOnePlace() {
        #expect(ReplyTemplateRules.moved(["a", "b", "c"], from: 0, by: 1) == ["b", "a", "c"])
        #expect(ReplyTemplateRules.moved(["a", "b", "c"], from: 2, by: -1) == ["a", "c", "b"])
        #expect(ReplyTemplateRules.moved(["a", "b", "c"], from: 0, by: -1) == nil)
        #expect(ReplyTemplateRules.moved(["a", "b", "c"], from: 2, by: 1) == nil)
    }

    @Test func templateNeedsTitleAndText() {
        #expect(!ReplyTemplateRules.isReady(title: " ", body: "Текст"))
        #expect(!ReplyTemplateRules.isReady(title: "Название", body: ""))
        #expect(ReplyTemplateRules.isReady(title: "Название", body: "Текст"))
    }

    @Test func unknownLanguageIsRussian() {
        #expect(ReplyTemplateRules.language("de") == "ru")
        #expect(ReplyTemplateRules.language("ky") == "ky")
    }

    @Test func firstSaveSendsTheListWithoutIds() throws {
        let call = StartReplyTemplates(p_templates: ReplyTemplateRules.items([template("starter-0", "A")]))
        let json = try #require(String(data: JSONEncoder().encode(call), encoding: .utf8))
        #expect(!json.contains("starter-0"))
        #expect(json.contains("\"title\":\"A\""))
    }

    @Test func newTemplateIsSavedWithNullId() throws {
        let call = SaveReplyTemplate(p_id: nil, p_title: "A", p_body: "B", p_lang: "ru")
        let json = try #require(String(data: JSONEncoder().encode(call), encoding: .utf8))
        #expect(json.contains("\"p_id\":null"))
    }

    @Test func templatesAnswerIsDecoded() throws {
        let json = """
        {"started":true,"templates":[{"id":"1","title":"A","body":"B","lang":"de","position":0}]}
        """
        let answer = try JSONDecoder().decode(ReplyTemplatesAnswer.self, from: Data(json.utf8))
        #expect(answer.started)
        #expect(answer.templates.first?.lang == "ru")
        let empty = try JSONDecoder().decode(ReplyTemplatesAnswer.self, from: Data(#"{"started":false,"templates":[]}"#.utf8))
        #expect(!empty.started)
    }

    // MARK: - A tour's statistics

    private func row(
        status: String = "published", cover: Bool = true, views: Int = 100, bookings: Int = 3,
        conversion: Double? = 3, peer: Double? = 2
    ) -> TourStatsRow {
        TourStatsRow(
            tour_id: "t", slug: "s", title: "T", status: status, has_cover: cover,
            views: views, clicks: 0, whatsapp: 0, likes: 0, likes_total: 0,
            bookings: bookings, accepted: 0, answered: 0,
            conversion: conversion, response_minutes: nil, peer_conversion: peer
        )
    }

    @Test func hiddenTourGetsOnlyNotListed() {
        #expect(TourStatsRules.hints(row(status: "draft", views: 0, bookings: 0), days: 30) == [.not_listed])
    }

    @Test func fewViewsDependOnTheCover() {
        #expect(TourStatsRules.hints(row(views: 29, bookings: 0, conversion: 0), days: 30) == [.few_views])
        #expect(TourStatsRules.hints(row(cover: false, views: 5, bookings: 0, conversion: 0), days: 30) == [.few_views_cover])
    }

    @Test func viewsWithoutBookings() {
        #expect(TourStatsRules.hints(row(views: 30, bookings: 0, conversion: 0), days: 30) == [.no_bookings])
    }

    @Test func lowConversionNeedsEnoughViewsAndPeers() {
        #expect(TourStatsRules.hints(row(views: 100, bookings: 1, conversion: 1, peer: 2), days: 30) == [.low_conversion])
        #expect(TourStatsRules.hints(row(views: 100, bookings: 1, conversion: 1, peer: nil), days: 30).isEmpty)
        #expect(TourStatsRules.hints(row(views: 100, bookings: 3, conversion: 3, peer: 2), days: 30).isEmpty)
        // Few views and a low conversion together, when the period is long.
        #expect(TourStatsRules.hints(row(views: 25, bookings: 1, conversion: 1, peer: 4), days: 90) == [.few_views, .low_conversion])
        #expect(TourStatsRules.hints(row(views: 10, bookings: 1, conversion: 1, peer: 4), days: 7).isEmpty)
    }

    @Test func waitIsSplitIntoParts() {
        #expect(WaitParts.of(minutes: 45) == WaitParts(minutes: 45))
        #expect(WaitParts.of(minutes: 200) == WaitParts(hours: 3, minutes: 20))
        #expect(WaitParts.of(minutes: 120) == WaitParts(hours: 2))
        #expect(WaitParts.of(minutes: 28 * 60) == WaitParts(days: 1, hours: 4))
        #expect(WaitParts.of(minutes: -5) == WaitParts())
    }

    @Test func statsAreDecoded() throws {
        let json = """
        {"days":30,"from":"2026-11-19","to":"2026-12-18","tours":[{"tour_id":"t1","slug":"s","title":"T",
         "status":"published","has_cover":true,"views":10,"clicks":2,"whatsapp":1,"likes":0,"likes_total":4,
         "bookings":1,"accepted":1,"answered":1,"conversion":10,"response_minutes":null,"peer_tours":2,
         "peer_conversion":null}],"response":{}}
        """
        let stats = try JSONDecoder().decode(TourStats.self, from: Data(json.utf8))
        #expect(stats.from == "2026-11-19")
        #expect(stats.tours.first?.conversion == 10)
        #expect(stats.tours.first?.peer_conversion == nil)
    }

    // MARK: - Contacts

    @Test func phoneCheck() {
        #expect(ContactRules.isPhone("+996 555 123 456"))
        #expect(ContactRules.isPhone("0555 12-34-56"))
        #expect(!ContactRules.isPhone("12345"))
        #expect(!ContactRules.isPhone("+996 555 abc"))
    }

    @Test func telegramName() {
        #expect(ContactRules.telegram("altyn_too") == "@altyn_too")
        #expect(ContactRules.telegram(" @altyn_too ") == "@altyn_too")
        #expect(ContactRules.telegram("https://t.me/altyn_too") == "@altyn_too")
        #expect(ContactRules.telegram("abc") == nil)
        #expect(ContactRules.telegram("имя_гида") == nil)
    }

    @Test func instagramAndTiktok() {
        #expect(ContactRules.instagram("") == "")
        #expect(ContactRules.instagram("@nurbol.tour") == "nurbol.tour")
        #expect(ContactRules.instagram("https://www.instagram.com/nurbol.tour/?hl=ru") == "nurbol.tour")
        #expect(ContactRules.instagram("nurbol tour") == nil)
        #expect(ContactRules.tiktok("https://www.tiktok.com/@nurbol.tour") == "nurbol.tour")
        #expect(ContactRules.tiktok("a") == nil)
    }

    @Test func facebookAndWebsite() {
        #expect(ContactRules.facebook("nurbol.tour") == "https://www.facebook.com/nurbol.tour")
        #expect(ContactRules.facebook("facebook.com/nurbol.tour") == "https://facebook.com/nurbol.tour")
        #expect(ContactRules.facebook("https://fb.com/nurbol") == "https://fb.com/nurbol")
        #expect(ContactRules.facebook("не ссылка") == nil)
        #expect(ContactRules.website("nurbol-tour.kg") == "https://nurbol-tour.kg")
        #expect(ContactRules.website("http://nurbol-tour.kg/tours") == "http://nurbol-tour.kg/tours")
        #expect(ContactRules.website("nurbol") == nil)
        #expect(ContactRules.website("") == "")
    }

    // MARK: - The profile's form

    private var filled: ProfileDraft {
        var draft = ProfileDraft()
        draft.displayName = " Алтын Тоо "
        draft.regionID = "r1"
        draft.phone = "+996 555 123 456"
        return draft
    }

    @Test func filledFormPasses() {
        #expect(ProfileRules.validate(filled).isEmpty)
    }

    @Test func emptyFormNamesWhatIsMissing() {
        let problems = ProfileRules.validate(ProfileDraft())
        #expect(problems[.display_name] == .displayNameRequired)
        #expect(problems[.region_id] == .regionRequired)
        #expect(problems[.phone] == .phoneRequired)
        #expect(problems.count == 3)
    }

    @Test func whatsappButtonNeedsANumber() {
        var draft = filled
        draft.whatsappPublic = true
        #expect(ProfileRules.validate(draft)[.whatsapp] == .whatsappPublicNeedsNumber)
        draft.whatsapp = "12"
        #expect(ProfileRules.validate(draft)[.whatsapp] == .phoneInvalid)
        draft.whatsapp = "0555 123 456"
        #expect(ProfileRules.validate(draft).isEmpty)
    }

    @Test func wrongLinksAreNamed() {
        var draft = filled
        draft.telegram = "abc"
        draft.instagram = "a b"
        draft.website = "nurbol"
        draft.description = String(repeating: "я", count: 1001)
        let problems = ProfileRules.validate(draft)
        #expect(problems[.telegram] == .telegramInvalid)
        #expect(problems[.instagram] == .instagramInvalid)
        #expect(problems[.website] == .websiteInvalid)
        #expect(problems[.description] == .descriptionTooLong)
    }

    @Test func savedValuesAreTrimmedAndEmptyOnesAreNull() throws {
        var draft = filled
        draft.city = "  "
        draft.telegram = "t.me/altyn_too"
        draft.instagram = "@altyn.too"
        draft.whatsappPublic = true
        let values = ProfileRules.values(draft)
        #expect(values.display_name == "Алтын Тоо")
        #expect(values.city == nil)
        #expect(values.telegram == "@altyn_too")
        #expect(values.instagram == "altyn.too")
        // The button is off without a number, whatever the switch says.
        #expect(!values.whatsapp_public)
        let json = try #require(String(data: JSONEncoder().encode(values), encoding: .utf8))
        #expect(json.contains("\"city\":null"))
        #expect(json.contains("\"website\":null"))
    }

    @Test func formShowsStoredLinksAfterSave() {
        var draft = filled
        draft.instagram = "instagram.com/altyn.too"
        draft.website = "altyn-too.kg"
        let next = ProfileRules.normalized(draft)
        #expect(next.instagram == "@altyn.too")
        #expect(next.website == "https://altyn-too.kg")
    }

    @Test func formOpensWithAtSigns() {
        let draft = ProfileDraft(OrganizerSamples.profileDetails)
        #expect(draft.instagram == "@altyn.too")
        #expect(draft.tiktok == "")
        #expect(draft.type == "company")
    }

    @Test func translationsAreForTheOtherLanguages() {
        #expect(ProfileRules.translationTargets(original: "ru") == ["en", "ky"])
        #expect(ProfileRules.translationTargets(original: "en") == ["ru", "ky"])
        #expect(ProfileRules.translationTargets(original: nil) == ["en", "ky"])
    }

    @Test func logoPaths() {
        let path = ProfileRules.logoPath(userID: "u1", now: Date(timeIntervalSince1970: 1_800_000_000))
        #expect(path == "u1/1800000000000.jpg")
        let url = "https://x.supabase.co/storage/v1/object/public/organizer-logos/u1/17%20a.jpg"
        #expect(ProfileRules.logoPath(fromURL: url) == "u1/17 a.jpg")
        #expect(ProfileRules.logoPath(fromURL: "https://example.com/a.jpg") == nil)
        #expect(ProfileRules.logoPath(fromURL: nil) == nil)
    }

    @Test func profileIsDecodedLeniently() throws {
        let json = #"[{"id":"o1","slug":"s","display_name":"N","type":"company","whatsapp_public":true,"extra":1}]"#
        let profile = try #require(try JSONDecoder().decode([OrganizerProfileDetails].self, from: Data(json.utf8)).first)
        #expect(profile.whatsapp_public)
        #expect(profile.original_language == "ru")
        #expect(profile.phone == nil)
    }
}

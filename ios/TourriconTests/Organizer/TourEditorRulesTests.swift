import Foundation
import Testing
@testable import Tourricon

/// The tour form's rules that need no network (Features/Organizer/TourDraft.swift):
/// the checks of each step, what is sent to save_tour, the checklist, the
/// season, the WhatsApp number, the templates, the duration, the photos.
@Suite struct TourEditorRulesTests {
    private func filled() -> TourDraft {
        var d = TourDraft()
        d.title = "Конный тур на Сон-Куль"
        d.price_kgs = "18000"
        return d
    }

    // MARK: - Modes and steps

    @Test func newTourAndDraftGoStepByStep() {
        #expect(EditorMode.of(saved: false, status: .draft) == .wizard)
        #expect(EditorMode.of(saved: true, status: .draft) == .wizard)
        #expect(EditorMode.wizard.steps == [.start, .main, .photos, .price, .program, .contact])
    }

    @Test func tourThatWentToModerationOpensAsTabsWithoutStart() {
        for status in [TourStatus.pending_review, .published, .hidden, .rejected] {
            #expect(EditorMode.of(saved: true, status: status) == .tabs)
        }
        #expect(EditorMode.tabs.steps == [.main, .photos, .price, .program, .contact])
    }

    // MARK: - The checks of a step

    @Test func emptyFormNeedsTitleAndPrice() {
        let problems = TourDraftRules.validate(TourDraft())
        #expect(problems == [.title: .titleShort, .price_kgs: .required])
    }

    @Test func filledFormPasses() {
        #expect(TourDraftRules.validate(filled()).isEmpty)
    }

    @Test func titleIsAtLeastThreeCharactersAfterTrimming() {
        var d = filled()
        d.title = "  ab  "
        #expect(TourDraftRules.validate(d)[.title] == .titleShort)
        d.title = " abc "
        #expect(TourDraftRules.validate(d)[.title] == nil)
    }

    @Test func numbersAreWholeOrEmpty() {
        var d = filled()
        d.price_kgs = "12.5"
        d.duration_hours = "два"
        d.min_participants = "-1"
        d.max_participants = " 8 "
        d.min_age = ""
        let problems = TourDraftRules.validate(d)
        #expect(problems[.price_kgs] == .numberInvalid)
        #expect(problems[.duration_hours] == .numberInvalid)
        #expect(problems[.min_participants] == .numberInvalid)
        #expect(problems[.max_participants] == nil)
        #expect(problems[.min_age] == nil)
    }

    @Test func maximumIsNotBelowMinimum() {
        var d = filled()
        d.min_participants = "6"
        d.max_participants = "4"
        #expect(TourDraftRules.validate(d)[.max_participants] == .participantsRange)
        d.max_participants = "6"
        #expect(TourDraftRules.validate(d)[.max_participants] == nil)
        // One of the two alone is never a range problem.
        d.max_participants = ""
        #expect(TourDraftRules.validate(d).isEmpty)
    }

    @Test func oneTourHasOneKind() {
        var d = filled()
        d.category_ids = ["a", "b"]
        #expect(TourDraftRules.validate(d)[.category_ids] == .oneCategory)
        d.category_ids = ["a"]
        #expect(TourDraftRules.validate(d).isEmpty)
    }

    @Test func everyFieldBelongsToItsStep() {
        #expect(TourDraftRules.step(of: .title) == .main)
        #expect(TourDraftRules.step(of: .category_ids) == .main)
        #expect(TourDraftRules.step(of: .duration_hours) == .main)
        #expect(TourDraftRules.step(of: .price_kgs) == .price)
        #expect(TourDraftRules.step(of: .min_participants) == .price)
        #expect(TourDraftRules.step(of: .max_participants) == .price)
        #expect(TourDraftRules.step(of: .min_age) == .price)
    }

    @Test func nextLooksAtItsOwnStepOnly() {
        // A new tour on «Основное» with a title and no price yet: the step is
        // fine, the price is asked for on its own step.
        var d = TourDraft()
        d.title = "Поход в Ала-Арчу"
        let all = TourDraftRules.validate(d)
        #expect(TourDraftRules.problems(all, on: .main).isEmpty)
        #expect(TourDraftRules.problems(all, on: .photos).isEmpty)
        #expect(TourDraftRules.problems(all, on: .price) == [.price_kgs: .required])
        #expect(TourDraftRules.problems(all, on: .program).isEmpty)
        #expect(TourDraftRules.problems(all, on: .contact).isEmpty)
    }

    @Test func firstProblemFollowsTheSitesOrder() throws {
        var d = TourDraft()
        d.category_ids = ["a", "b"]
        d.min_age = "x"
        let first = try #require(TourDraftRules.first(TourDraftRules.validate(d)))
        #expect(first.field == .title)
        #expect(first.problem == .titleShort)
        d.title = "Поход"
        let second = try #require(TourDraftRules.first(TourDraftRules.validate(d)))
        #expect(second.field == .price_kgs)
        d.price_kgs = "100"
        let third = try #require(TourDraftRules.first(TourDraftRules.validate(d)))
        #expect(third.field == .min_age)
        #expect(TourDraftRules.first([:]) == nil)
    }

    // MARK: - What is sent

    @Test func payloadTrimsTextsAndSplitsLists() {
        var d = filled()
        d.title = "  Конный тур  "
        d.included = "Лошадь\n\n  Гид  \n"
        d.duration_hours = "72"
        d.max_participants = ""
        let p = TourDraftRules.payload(d)
        #expect(p.title == "Конный тур")
        #expect(p.included == ["Лошадь", "Гид"])
        #expect(p.not_included.isEmpty)
        #expect(p.duration_hours == 72)
        #expect(p.price_kgs == 18000)
        #expect(p.max_participants == nil)
        #expect(p.original_language == nil)
    }

    @Test func payloadSendsEmptyNumbersAsNullAndLanguageOnlyForNewTour() throws {
        let data = try JSONEncoder().encode(TourDraftRules.payload(filled(), originalLanguage: "ky"))
        let json = try #require(try JSONSerialization.jsonObject(with: data) as? [String: Any])
        #expect(json["max_participants"] is NSNull)
        #expect(json["min_age"] is NSNull)
        #expect(json["price_kgs"] as? Int == 18000)
        #expect(json["original_language"] as? String == "ky")
        #expect(json["world"] == nil)

        let saved = try JSONEncoder().encode(TourDraftRules.payload(filled()))
        let again = try #require(try JSONSerialization.jsonObject(with: saved) as? [String: Any])
        #expect(again["original_language"] == nil)
    }

    @Test func saveTourSendsNullIdForNewTour() throws {
        let call = SaveTour(_tour_id: nil, _data: TourDraftRules.payload(filled()))
        let json = try #require(try JSONSerialization.jsonObject(with: JSONEncoder().encode(call)) as? [String: Any])
        #expect(json["_tour_id"] is NSNull)
        #expect(json["_data"] is [String: Any])
    }

    // MARK: - Duration

    @Test func durationIsDaysAndHoursOverOneNumber() {
        #expect(DurationRules.split("").days == 0)
        #expect(DurationRules.split("").hours == 0)
        #expect(DurationRules.split("30").days == 1)
        #expect(DurationRules.split("30").hours == 6)
        #expect(DurationRules.value(days: 1, hours: 6) == "30")
        #expect(DurationRules.value(days: 0, hours: 0) == "")
        // An hour less than zero takes a day.
        #expect(DurationRules.value(days: 1, hours: -1) == "23")
        #expect(DurationRules.value(days: 0, hours: -1) == "")
        #expect(DurationRules.value(days: 99, hours: 0) == String(60 * 24 + 23))
    }

    // MARK: - WhatsApp

    @Test func whatsappNumberIsStoredAsDigitsWithCountryCode() {
        #expect(WaNumber.digits("0555 123 456") == "996555123456")
        #expect(WaNumber.digits("555 123 456") == "996555123456")
        #expect(WaNumber.digits("+996 (555) 123-456") == "996555123456")
        #expect(WaNumber.digits("+7 701 123 45 67") == "77011234567")
        #expect(WaNumber.digits("12345") == nil)
        #expect(WaNumber.digits("") == nil)
        #expect(WaNumber.digits(nil) == nil)
    }

    @Test func whatsappNumberIsShownSpaced() {
        #expect(WaNumber.format("996555123456") == "+996 555 123 456")
        #expect(WaNumber.format("77011234567") == "+77011234567")
    }

    @Test func emptyWhatsappIsAcceptable() {
        #expect(WaNumber.isAcceptable("  "))
        #expect(WaNumber.isAcceptable("0555123456"))
        #expect(!WaNumber.isAcceptable("555"))
    }

    // MARK: - Season

    @Test func seasonDefaultsFollowTheKindOfTour() {
        #expect(SeasonRules.defaultMonths(slugs: ["winter-tours"]) == [12, 1, 2, 3])
        #expect(SeasonRules.defaultMonths(slugs: ["horse-tours"]) == [6, 7, 8, 9])
        #expect(SeasonRules.defaultMonths(slugs: ["jeep-tours"]) == [5, 6, 7, 8, 9, 10])
        #expect(SeasonRules.defaultMonths(slugs: ["city-tours"]) == [4, 5, 6, 7, 8, 9, 10])
        #expect(SeasonRules.defaultMonths(slugs: ["something-else"]) == [5, 6, 7, 8, 9])
        #expect(SeasonRules.defaultMonths(slugs: []) == [5, 6, 7, 8, 9])
        // Snow first: a winter hike is a winter tour.
        #expect(SeasonRules.defaultMonths(slugs: ["hiking", "ski"]) == [12, 1, 2, 3])
    }

    @Test func monthsAreKeptSortedOnceEach() {
        #expect(SeasonRules.normalize([7, 6, 7, 13, 0]) == [6, 7])
        #expect(SeasonRules.toggle(8, in: [6, 7]) == [6, 7, 8])
        #expect(SeasonRules.toggle(6, in: [6, 7]) == [7])
    }

    @Test func monthsReadAsRunsAcrossTheNewYear() {
        let names = ["янв", "фев", "мар", "апр", "май", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"]
        #expect(SeasonRules.text([6, 7, 8, 9], names: names) == "июн–сен")
        #expect(SeasonRules.text([1, 2, 3, 12], names: names) == "дек–мар")
        #expect(SeasonRules.text([12, 1, 2, 3, 7], names: names) == "июл, дек–мар")
        #expect(SeasonRules.text(Array(1...12), names: names) == "янв–дек")
        #expect(SeasonRules.text([5], names: names) == "май")
        #expect(SeasonRules.text([], names: names) == "")
    }

    // MARK: - The checklist

    private func kinds(_ d: TourDraft, abroad: Bool = false) -> [QualityHint.Kind] {
        TourQuality.hints(d, abroad: abroad).map(\.kind)
    }

    @Test func emptyTourGetsWarningsFirst() {
        let hints = TourQuality.hints(TourDraft())
        #expect(hints.map(\.kind) == [.fewPhotos, .noShort, .noPlaces, .shortDescription, .noIncluded, .noBring])
        #expect(hints.prefix(3).allSatisfy { $0.level == .warn })
        #expect(hints.dropFirst(3).allSatisfy { $0.level == .tip })
    }

    @Test func carefulTourGetsNoHints() {
        var d = filled()
        d.photos = (1...5).map { "https://example.com/\($0).jpg" }
        d.short_description = String(repeating: "о", count: 40)
        d.description = String(repeating: "о", count: 150)
        d.duration_hours = "72"
        d.days = [TourDay(title: "Дорога", description: "")]
        d.location_ids = ["p"]
        d.included = "Гид"
        d.what_to_bring = "Куртка"
        #expect(TourQuality.hints(d).isEmpty)
    }

    @Test func testAndDayTitlesAreWarned() {
        var d = filled()
        d.title = "Тестовый тур"
        #expect(kinds(d).contains(.testTitle))
        d.title = "Протест в горах"
        #expect(!kinds(d).contains(.testTitle))
        d.title = "Day 3: Karakol"
        #expect(kinds(d).contains(.dayTitle))
        d.title = "День 2 — озеро"
        #expect(kinds(d).contains(.dayTitle))
        d.title = "Daylight hike"
        #expect(!kinds(d).contains(.dayTitle))
    }

    @Test func shoutedTitleGetsATip() {
        var d = filled()
        d.title = "КОННЫЙ ТУР 2026"
        #expect(kinds(d).contains(.titleCaps))
        d.title = "ТУР 2026"
        #expect(!kinds(d).contains(.titleCaps))
    }

    @Test func photosProgramPlacesAndPrice() {
        var d = filled()
        d.photos = ["a", "b", "c"]
        #expect(kinds(d).contains(.morePhotos))
        #expect(!kinds(d).contains(.fewPhotos))
        d.duration_hours = "48"
        #expect(kinds(d).contains(.noProgram))
        d.duration_hours = "24"
        #expect(!kinds(d).contains(.noProgram))
        #expect(kinds(d).contains(.noPlaces))
        #expect(!kinds(d, abroad: true).contains(.noPlaces))
        d.price_kgs = "300"
        #expect(kinds(d).contains(.lowPrice))
        d.price_kgs = "500"
        #expect(!kinds(d).contains(.lowPrice))
    }

    @Test func everyHintLeadsToAStepOfTheForm() {
        for kind in QualityHint.Kind.allCases {
            #expect(QualityHint(kind: kind, level: .tip).step != .start)
        }
        #expect(QualityHint(kind: .fewPhotos, level: .warn).step == .photos)
        #expect(QualityHint(kind: .lowPrice, level: .tip).step == .price)
        #expect(QualityHint(kind: .noPlaces, level: .warn).step == .main)
        #expect(QualityHint(kind: .noBring, level: .tip).step == .program)
    }

    // MARK: - Templates

    @Test func sixTemplatesInEveryLanguage() {
        for language in ["ru", "en", "ky"] {
            let all = TourTemplates.all(language)
            #expect(all.map(\.id) == ["horse", "trek", "jeep", "city", "ethno", "winter"])
            #expect(all.allSatisfy { !$0.title.isEmpty && !$0.what_to_bring.isEmpty })
        }
        #expect(TourTemplates.all("de") == TourTemplates.all("ru"))
    }

    @Test func templateFillsAnEmptyForm() throws {
        let horse = try #require(TourTemplates.all("ru").first { $0.id == "horse" })
        let d = TourTemplateRules.apply(horse, to: TourDraft(), kinds: [(id: "k2", slug: "hiking"), (id: "k1", slug: "horse-tours")])
        #expect(d.difficulty == .medium)
        #expect(d.duration_hours == "72")
        #expect(d.category_ids == ["k1"])
        #expect(d.days.count == 3)
        #expect(!d.included.isEmpty)
        #expect(d.title.isEmpty)
    }

    @Test func templateKeepsWhatTheOrganizerWrote() throws {
        let horse = try #require(TourTemplates.all("ru").first { $0.id == "horse" })
        var mine = TourDraft()
        mine.duration_hours = "48"
        mine.included = "Моя лошадь"
        mine.days = [TourDay(title: "Мой день", description: "")]
        mine.category_ids = ["own"]
        let d = TourTemplateRules.apply(horse, to: mine, kinds: [(id: "k1", slug: "horse-tours")])
        #expect(d.duration_hours == "48")
        #expect(d.included == "Моя лошадь")
        #expect(d.days == mine.days)
        #expect(d.category_ids == ["own"])
        // The lists the organizer left empty are the template's.
        #expect(d.what_to_bring == horse.what_to_bring)
    }

    @Test func templateWithoutProgramLeavesTheDaysAlone() throws {
        let trek = try #require(TourTemplates.all("ru").first { $0.id == "trek" })
        let d = TourTemplateRules.apply(trek, to: TourDraft(), kinds: [])
        #expect(d.days == [TourDay()])
        #expect(d.category_ids.isEmpty)
    }

    // MARK: - Photos

    @Test func photosFitUpToTenCountingThoseOnTheirWay() {
        #expect(TourPhotoRules.room(photos: 0, waiting: 0) == 10)
        #expect(TourPhotoRules.room(photos: 7, waiting: 2) == 1)
        #expect(TourPhotoRules.room(photos: 9, waiting: 3) == 0)
    }

    @Test func photoPathIsTheSitesShape() {
        let path = TourPhotoRules.path(userID: "u1", now: Date(timeIntervalSince1970: 1_800_000_000), random: "abc123")
        #expect(path == "u1/1800000000000-abc123.jpg")
        #expect(TourPhotoRules.randomTail().count == 6)
    }

    @Test func firstPhotoIsTheCover() {
        let photos = ["a", "b", "c"]
        #expect(TourPhotoRules.makeCover(2, in: photos) == ["c", "a", "b"])
        #expect(TourPhotoRules.makeCover(0, in: photos) == photos)
        #expect(TourPhotoRules.move(0, by: 1, in: photos) == ["b", "a", "c"])
        #expect(TourPhotoRules.move(2, by: 1, in: photos) == photos)
        #expect(TourPhotoRules.move(1, by: -1, in: photos) == ["b", "a", "c"])
    }

    // MARK: - Reading a tour

    @Test func tourOfTheDatabaseBecomesTheForm() throws {
        let json = """
            {"id":"t1","slug":"son-kul","status":"rejected","title":"Сон-Куль","short_description":null,
             "description":"Текст","format":"individual","start_point":"Кочкор","end_point":null,
             "duration_hours":72,"min_participants":null,"max_participants":8,"price_kgs":18000.00,
             "difficulty":"hard","min_age":12,"requirements":null,"included":["Гид","Юрта"],"not_included":null,
             "what_to_bring":[],"rejection_reason":"Мало фото","rejection_codes":["photos"],"whatsapp":"996555123456",
             "season_months":[7,6],
             "tour_days":[{"day_number":2,"title":"Перевал","description":null},{"day_number":1,"title":"Дорога","description":"Едем"}],
             "tour_media":[{"url":"b.jpg","is_cover":false,"sort_order":0},{"url":"a.jpg","is_cover":true,"sort_order":5}],
             "tour_categories":[{"category_id":"k1"}],"tour_locations":[{"location_id":"p1"},{"location_id":"p2"}]}
            """
        let tour = try JSONDecoder().decode(EditableTour.self, from: Data(json.utf8))
        #expect(tour.status == .rejected)
        #expect(tour.rejection_codes == ["photos"])
        #expect(tour.whatsapp == "996555123456")
        let d = tour.draft
        #expect(d.format == .individual)
        #expect(d.difficulty == .hard)
        #expect(d.duration_hours == "72")
        #expect(d.price_kgs == "18000")
        #expect(d.min_participants == "")
        #expect(d.included == "Гид\nЮрта")
        #expect(d.days == [TourDay(title: "Дорога", description: "Едем"), TourDay(title: "Перевал", description: "")])
        #expect(d.photos == ["a.jpg", "b.jpg"])
        #expect(d.location_ids == ["p1", "p2"])
        #expect(d.season_months == [6, 7])
    }

    @Test func tourWithoutLaterColumnsStillOpens() throws {
        let json = """
            {"id":"t1","slug":"s","status":"draft","title":"Тур","format":"group","difficulty":"easy","price_kgs":100}
            """
        let tour = try JSONDecoder().decode(EditableTour.self, from: Data(json.utf8))
        #expect(tour.draft.days == [TourDay()])
        #expect(tour.rejection_codes.isEmpty)
        #expect(tour.whatsapp == nil)
        #expect(tour.draft.season_months.isEmpty)
    }

    @Test func referenceNamesFollowTheLanguage() throws {
        let json = #"{"id":"k1","slug":"type-agencies","name_ru":"Вокруг света","name_en":"Around the world","names":{"ky":"Дүйнө жүзү"}}"#
        let kind = try JSONDecoder().decode(TourKind.self, from: Data(json.utf8))
        #expect(kind.isWorld)
        #expect(kind.name.text("ru") == "Вокруг света")
        #expect(kind.name.text("en") == "Around the world")
        #expect(kind.name.text("ky") == "Дүйнө жүзү")
        #expect(RefName(name_ru: "Походы").text("ky") == "Походы")
    }

    @Test func rejectionReasonsLeadToTheirSteps() {
        #expect(RejectionCard.step(for: "photos") == .photos)
        #expect(RejectionCard.step(for: "price") == .price)
        #expect(RejectionCard.step(for: "no_program") == .program)
        #expect(RejectionCard.step(for: "wrong_kind_place") == .main)
        #expect(RejectionCard.step(for: "translation") == nil)
        #expect(RejectionCard.step(for: "rules") == nil)
    }
}

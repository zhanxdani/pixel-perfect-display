import Foundation
import Testing
@testable import Tourricon

/// «Какой вы путешественник?» (docs/ios-quiz.md): the same answers give the
/// same traveller as on the site (e2e/quiz.spec.ts, src/lib/quiz.ts).
@Suite struct QuizTests {
    private func category(_ id: String, _ slug: String) -> CatalogRef { CatalogRef(id: id, name: slug, slug: slug) }

    private func tour(_ id: String, _ categories: [String]) -> CatalogTour {
        CatalogTour(id: id, slug: id, title: id, category_ids: categories)
    }

    @Test func mostAnswersWinAndATieGoesToTheEarlierKind() {
        #expect(QuizRules.traveller(of: [.lake, .peak, .lake, .culture, .lake]) == .lake)
        #expect(QuizRules.traveller(of: [.culture, .peak, .culture, .peak, .lake]) == .peak)
        #expect(QuizRules.traveller(of: [.culture, .lake, .peak, .nomad, .lake]) == .lake)
        #expect(QuizRules.traveller(of: [.culture, .culture, .lake, .lake, .nomad]) == .lake)
    }

    @Test func everyQuestionHasTheFourKinds() {
        #expect(QuizRules.order.count == 5)
        for cards in QuizRules.order { #expect(Set(cards) == Set(Traveller.allCases)) }
        for step in 0..<5 { #expect(Set(Traveller.allCases.map { QuizRules.emoji(question: step, $0) }).count == 4) }
    }

    @Test func aCardPutAsideComesBack() {
        var game = QuizGame()
        #expect(game.deck == [.nomad, .peak, .lake, .culture])
        game.putAside()
        #expect(game.deck == [.peak, .lake, .culture, .nomad])
        for _ in 0..<3 { game.putAside() }
        #expect(game.deck == QuizRules.order[0])
        #expect(game.step == 0)
    }

    @Test func fiveAnswersEndTheGame() {
        var game = QuizGame()
        for step in 0..<5 {
            #expect(game.step == step)
            #expect(game.result == nil)
            #expect(game.deck == QuizRules.order[step])
            game.answer(.lake)
        }
        #expect(game.result == .lake)
        // Nothing more is taken: a second tap on a card that is leaving.
        game.answer(.nomad)
        game.putAside()
        #expect(game.step == 5)
        #expect(game.result == .lake)
    }

    @Test func aStepBackShowsTheAnswerGiven() {
        var game = QuizGame()
        game.back()
        #expect(game == QuizGame())
        game.answer(.lake)
        game.answer(.culture)
        game.back()
        #expect(game.step == 1)
        #expect(game.deck == [.culture, .nomad, .lake, .peak])
        game.back()
        #expect(game.deck == [.lake, .culture, .nomad, .peak])
    }

    @Test func theFirstKindOfToursThatHasTours() {
        let categories = [category("c1", "horse-tours"), category("c2", "horseback-tours"), category("c3", "lakes")]
        #expect(QuizRules.category(for: .nomad, categories: categories, tours: [tour("a", ["c1"]), tour("b", ["c2"])])?.id == "c2")
        #expect(QuizRules.category(for: .nomad, categories: categories, tours: [tour("a", ["c1"])])?.id == "c1")
        #expect(QuizRules.category(for: .lake, categories: categories, tours: [tour("a", ["c1"])]) == nil)
        #expect(QuizRules.category(for: .culture, categories: categories, tours: []) == nil)
    }

    @MainActor @Test func theAnswerIsRemembered() throws {
        let name = "quiz-tests"
        let store = try #require(UserDefaults(suiteName: name))
        store.removePersistentDomain(forName: name)
        #expect(QuizMemory(store: store).traveller == nil)
        QuizMemory(store: store).keep(.peak)
        #expect(QuizMemory(store: store).traveller == .peak)
        store.removePersistentDomain(forName: name)
    }

    @MainActor @Test func thePictureIsAStory() throws {
        for kind in Traveller.allCases {
            let picture = try #require(StoryPicture.make(QuizPictureCard(kind: kind)))
            #expect(picture.image.size.width * picture.image.scale == 1080)
            #expect(picture.image.size.height * picture.image.scale == 1920)
        }
    }

    @Test func theShareCarriesTheAddress() {
        let text = QuizRules.shareText(.nomad)
        #expect(text.contains(Traveller.nomad.name))
        #expect(text.hasSuffix("/quiz"))
        #expect(!text.contains("{"))
    }

    @Test func everyWordIsInEveryLanguage() throws {
        var keys = ["title", "intro", "start", "progress", "result", "places", "pick", "again", "share", "shareText", "footer"]
        keys += ["me", "aside", "hint", "back", "tours", "banner.text", "banner.done"]
        keys += (1...5).flatMap { n in ["q\(n)"] + Traveller.allCases.map { "q\(n).\($0.rawValue)" } }
        keys += Traveller.allCases.flatMap { kind in ["name", "text", "places"].map { "type.\(kind.rawValue).\($0)" } }
        for language in ["ru", "en", "ky"] {
            let path = try #require(Bundle.main.path(forResource: "Quiz", ofType: "strings", inDirectory: nil, forLocalization: language))
            let words = try #require(NSDictionary(contentsOfFile: path) as? [String: String])
            #expect(Set(words.keys) == Set(keys))
            for key in keys { #expect(!(words[key] ?? "").isEmpty, "\(language): \(key)") }
            #expect(words["progress"]?.contains("{n}") == true)
            for key in ["result", "shareText", "banner.done"] { #expect(words[key]?.contains("{type}") == true) }
        }
    }
}

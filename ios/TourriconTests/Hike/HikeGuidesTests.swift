import Foundation
import Testing
@testable import Tourricon

/// The rules of keeping the «В походе» articles in step with the server
/// (Features/Hike/HikeGuides.swift): when to ask, what to ask for, what an
/// answer changes, how the answer is read. No network and no store.
@Suite struct HikeGuidesSyncTests {
    private let now = Date(timeIntervalSince1970: 1_800_000_000)

    private func state(language: String? = "ru", version: String? = "v1", synced: TimeInterval? = 60, full: TimeInterval? = 60) -> HikeGuidesState {
        HikeGuidesState(
            language: language, version: version,
            syncedAt: synced.map { now.addingTimeInterval(-$0) }, fullAt: full.map { now.addingTimeInterval(-$0) }
        )
    }

    private func guide(_ id: String, category: String = "tips", order: Int = 1, title: String = "t") -> HikeGuide {
        HikeGuide(id: id, slug: id, category: category, sortOrder: order, title: title)
    }

    @Test func firstLaunchAsksForEverything() {
        let empty = HikeGuidesState()
        #expect(HikeGuidesRules.isDue(empty, language: "ru", trigger: .automatic, now: now))
        #expect(HikeGuidesRules.since(empty, language: "ru", trigger: .automatic, now: now) == nil)
    }

    @Test func aFreshCopyIsNotAskedAgain() {
        #expect(!HikeGuidesRules.isDue(state(synced: 60), language: "ru", trigger: .automatic, now: now))
        #expect(HikeGuidesRules.isDue(state(synced: HikeGuidesRules.checkEvery), language: "ru", trigger: .automatic, now: now))
    }

    @Test func laterAsksOnlyForWhatChanged() {
        let kept = state(synced: 3600, full: 3600)
        #expect(HikeGuidesRules.since(kept, language: "ru", trigger: .automatic, now: now) == "v1")
    }

    @Test func aPullAsksForEverythingAtOnce() {
        let kept = state(synced: 1, full: 1)
        #expect(HikeGuidesRules.isDue(kept, language: "ru", trigger: .pull, now: now))
        #expect(HikeGuidesRules.since(kept, language: "ru", trigger: .pull, now: now) == nil)
    }

    @Test func anotherLanguageAsksForEverything() {
        let kept = state(synced: 60, full: 60)
        #expect(HikeGuidesRules.isDue(kept, language: "en", trigger: .automatic, now: now))
        #expect(HikeGuidesRules.since(kept, language: "en", trigger: .automatic, now: now) == nil)
    }

    @Test func everythingIsAskedAgainAfterAFewDays() {
        let kept = state(synced: 3600, full: HikeGuidesRules.fullEvery + 1)
        #expect(HikeGuidesRules.since(kept, language: "ru", trigger: .automatic, now: now) == nil)
    }

    @Test func aClockSetBackDoesNotStopTheSync() {
        let kept = state(synced: -3600, full: -3600)
        #expect(HikeGuidesRules.isDue(kept, language: "ru", trigger: .automatic, now: now))
        #expect(HikeGuidesRules.since(kept, language: "ru", trigger: .automatic, now: now) == nil)
    }

    @Test func anAnswerWritesTheChangedAndRemovesTheHidden() {
        let answer = HikeGuidesAnswer(version: "v2", lang: "ru", guides: [guide("b", title: "new")], ids: ["a", "b"])
        let changes = HikeGuidesRules.changes(stored: ["a", "b", "c"], answer: answer)
        #expect(changes.write.map(\.id) == ["b"])
        #expect(changes.write.first?.title == "new")
        #expect(changes.remove == ["c"])
    }

    @Test func nothingChangedKeepsEverything() {
        let answer = HikeGuidesAnswer(version: "v1", lang: "ru", guides: [], ids: ["a", "b"])
        let changes = HikeGuidesRules.changes(stored: ["a", "b"], answer: answer)
        #expect(changes.write.isEmpty)
        #expect(changes.remove.isEmpty)
    }

    @Test func everyArticleHiddenEmptiesTheCopy() {
        let answer = HikeGuidesAnswer(version: "v3", lang: "ru", guides: [], ids: [])
        #expect(HikeGuidesRules.changes(stored: ["a", "b"], answer: answer).remove == ["a", "b"])
    }

    @Test func anArticleOutsideThePublishedIdsIsNotWritten() {
        let answer = HikeGuidesAnswer(version: "v2", lang: "ru", guides: [guide("x")], ids: ["a"])
        #expect(HikeGuidesRules.changes(stored: ["a"], answer: answer).write.isEmpty)
    }

    @Test func theStateAfterAnAnswer() {
        let answer = HikeGuidesAnswer(version: "v2", lang: "ru", guides: [], ids: [])
        let before = state(synced: 3600, full: 7200)
        let partial = HikeGuidesRules.after(answer, language: "ru", wasFull: false, state: before, now: now)
        #expect(partial.version == "v2")
        #expect(partial.syncedAt == now)
        #expect(partial.fullAt == before.fullAt)
        let full = HikeGuidesRules.after(answer, language: "en", wasFull: true, state: before, now: now)
        #expect(full.fullAt == now)
        #expect(full.language == "en")
    }

    @Test func anOldCopyIsMarkedStale() {
        #expect(!HikeGuidesRules.isStale(HikeGuidesState(), now: now))
        #expect(!HikeGuidesRules.isStale(state(synced: 3600), now: now))
        #expect(HikeGuidesRules.isStale(state(synced: HikeGuidesRules.staleAfter + 1), now: now))
    }

    // MARK: Reading the answer

    @Test func theAnswerIsReadAndUnknownBlocksAreSkipped() throws {
        let json = """
        {"version": "2026-12-18T03:38:37.248+00:00", "lang": "en", "ids": ["1"], "guides": [{
          "id": "1", "slug": "water", "category": "tips", "sort_order": 2, "cover_url": null,
          "title": "Water", "summary": " ", "lang": "ru", "reviewed_by": null,
          "updated_at": "2026-12-18T03:38:37.248+00:00",
          "body": [
            {"type": "heading", "text": "H"},
            {"type": "video", "url": "x"},
            {"type": "steps", "items": ["one", "two"]},
            {"type": "list"},
            {"type": "warning", "text": "W"}
          ]}]}
        """
        let answer = try JSONDecoder().decode(HikeGuidesAnswer.self, from: Data(json.utf8))
        #expect(answer.version == "2026-12-18T03:38:37.248+00:00")
        let guide = try #require(answer.guides.first)
        #expect(guide.sortOrder == 2)
        #expect(guide.summary == nil)
        #expect(guide.lang == "ru")
        #expect(guide.body == [.heading("H"), .steps(["one", "two"]), .warning("W")])
    }

    @Test func anArticleSurvivesBeingKept() throws {
        let guide = HikeGuide(
            id: "1", slug: "s", category: "safety", sortOrder: 3, coverURL: "https://example.com/a.jpg", title: "T",
            summary: "S", body: [.paragraph("p"), .list(["a"]), .steps(["b"]), .heading("h"), .warning("w")],
            lang: "ky", reviewedBy: "R", updatedAt: "u"
        )
        let back = try JSONDecoder().decode(HikeGuide.self, from: JSONEncoder().encode(guide))
        #expect(back == guide)
    }

    // MARK: Showing

    @Test func sectionsFollowTheSiteOrderAndUnknownOnesComeLast() {
        let guides = [
            guide("t", category: "tips"), guide("n", category: "navigation"), guide("s2", category: "safety", order: 2),
            guide("c", category: "clothing"), guide("s1", category: "safety", order: 1),
        ]
        let groups = HikeGuidesRules.grouped(guides)
        #expect(groups.map(\.category) == ["clothing", "safety", "tips", "navigation"])
        #expect(groups[1].guides.map(\.id) == ["s1", "s2"])
    }

    @Test func searchLooksInTitleSummaryAndText() {
        var water = guide("w", title: "Вода в походе")
        water.body = [.paragraph("Берите полтора литра"), .list(["Фильтр", "Ёмкость"])]
        var cold = guide("c", title: "Холод")
        cold.summary = "Как не замёрзнуть"
        let all = [water, cold]
        #expect(HikeGuidesRules.search(all, query: "").count == 2)
        #expect(HikeGuidesRules.search(all, query: "  ВОДА ").map(\.id) == ["w"])
        #expect(HikeGuidesRules.search(all, query: "емкость").map(\.id) == ["w"])
        #expect(HikeGuidesRules.search(all, query: "замерзнуть").map(\.id) == ["c"])
        #expect(HikeGuidesRules.search(all, query: "вода фильтр").map(\.id) == ["w"])
        #expect(HikeGuidesRules.search(all, query: "вода холод").isEmpty)
    }
}

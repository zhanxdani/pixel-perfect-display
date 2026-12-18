import Foundation
import Testing
@testable import Tourricon

/// When a tour is saved without a button (Features/Organizer/TourAutosave.swift,
/// docs/tour-wizard.md, «Когда тур сохраняется»).
@Suite struct TourAutosaveTests {
    typealias Snapshot = TourAutosave.Snapshot

    private func snapshot(_ title: String = "Конный тур", price: String = "18000", whatsapp: String = "") -> Snapshot {
        var d = TourDraft()
        d.title = title
        d.price_kgs = price
        return Snapshot(draft: d, whatsapp: whatsapp)
    }

    private var empty: Snapshot { Snapshot(draft: TourDraft(), whatsapp: "") }

    // MARK: - A new tour lives on the phone

    @Test func newTourIsWrittenToThePhoneAfterAChange() {
        var machine = TourAutosave(kind: .newTour, saved: empty)
        let typed = snapshot("Кон", price: "")
        #expect(machine.handle(.edited(typed)) == [.scheduleLocalWrite])
        #expect(machine.note == nil)
        #expect(machine.handle(.localTimerFired) == [.writeLocal(typed)])
        #expect(machine.note == .local)
        // Nothing new since: the timer has nothing to write.
        #expect(machine.handle(.localTimerFired).isEmpty)
    }

    @Test func everyChangeRestartsTheLocalTimerAndTheLastOneIsWritten() {
        var machine = TourAutosave(kind: .newTour, saved: empty)
        #expect(machine.handle(.edited(snapshot("К", price: ""))) == [.scheduleLocalWrite])
        let last = snapshot("Конный", price: "")
        #expect(machine.handle(.edited(last)) == [.scheduleLocalWrite])
        #expect(machine.handle(.localTimerFired) == [.writeLocal(last)])
    }

    @Test func newTourNeverSavesItselfToTheDatabase() {
        var machine = TourAutosave(kind: .newTour, saved: empty)
        _ = machine.handle(.edited(snapshot()))
        #expect(machine.handle(.saveTimerFired).isEmpty)
        #expect(!machine.isSaving)
    }

    @Test func newTourIsWrittenAtOnceWhenTheAppGoesToTheBackground() {
        var machine = TourAutosave(kind: .newTour, saved: empty)
        let typed = snapshot("Конный", price: "")
        _ = machine.handle(.edited(typed))
        #expect(machine.handle(.movedToBackground) == [.cancelLocalWrite, .writeLocal(typed)])
        #expect(machine.handle(.movedToBackground).isEmpty)
        #expect(machine.handle(.leaving).isEmpty)
    }

    @Test func untouchedNewTourWritesNothing() {
        var machine = TourAutosave(kind: .newTour, saved: empty)
        #expect(machine.handle(.movedToBackground).isEmpty)
        #expect(machine.handle(.leaving).isEmpty)
        #expect(machine.handle(.localTimerFired).isEmpty)
    }

    @Test func firstSaveDropsThePhonesCopyForGood() {
        var machine = TourAutosave(kind: .newTour, saved: empty)
        let typed = snapshot()
        _ = machine.handle(.edited(typed))
        #expect(machine.handle(.saveStarted) == [.cancelSave])
        #expect(machine.isSaving)
        #expect(machine.handle(.saveSucceeded(typed)) == [.cancelLocalWrite, .clearLocal])
        #expect(machine.kind == .draft)
        #expect(machine.note == .server)
        #expect(!machine.isSaving)
        #expect(!machine.hasUnsavedChanges)
        // A write that fires late would bring the saved tour back as the next new tour's draft.
        #expect(machine.handle(.localTimerFired).isEmpty)
        #expect(machine.handle(.movedToBackground).isEmpty)
        // From here on the tour saves itself as a draft.
        #expect(machine.handle(.edited(snapshot("Конный тур на Сон-Куль"))) == [.scheduleSave])
    }

    @Test func startingAgainForgetsThePhonesCopy() {
        var machine = TourAutosave(kind: .newTour, saved: empty)
        _ = machine.handle(.edited(snapshot("Конный", price: "")))
        _ = machine.handle(.localTimerFired)
        #expect(machine.handle(.restarted(empty)) == [.cancelLocalWrite, .clearLocal])
        #expect(machine.note == nil)
        #expect(machine.current == empty)
        #expect(machine.handle(.localTimerFired).isEmpty)
    }

    // MARK: - A draft saves itself

    @Test func draftIsSavedTwoSecondsAfterTheLastChange() {
        var machine = TourAutosave(kind: .draft, saved: snapshot())
        let typed = snapshot("Конный тур на Сон-Куль")
        #expect(machine.handle(.edited(typed)) == [.scheduleSave])
        #expect(machine.handle(.saveTimerFired) == [.cancelSave, .save(typed)])
        #expect(machine.isSaving)
        #expect(machine.handle(.saveSucceeded(typed)).isEmpty)
        #expect(machine.note == .server)
        #expect(!machine.hasUnsavedChanges)
        #expect(TourAutosave.saveDelay == 2)
        #expect(TourAutosave.localDelay == 0.4)
    }

    @Test func draftIsNotSavedWhenNothingChanged() {
        let saved = snapshot()
        var machine = TourAutosave(kind: .draft, saved: saved)
        #expect(machine.handle(.saveTimerFired).isEmpty)
        #expect(machine.handle(.movedToBackground).isEmpty)
        #expect(machine.handle(.leaving).isEmpty)
        // Typed and taken back.
        _ = machine.handle(.edited(snapshot("Другое название")))
        _ = machine.handle(.edited(saved))
        #expect(machine.handle(.saveTimerFired).isEmpty)
    }

    @Test func spacesAroundTheWhatsappAreNotAChange() {
        var machine = TourAutosave(kind: .draft, saved: snapshot(whatsapp: "0555123456"))
        _ = machine.handle(.edited(snapshot(whatsapp: " 0555123456 ")))
        #expect(machine.handle(.saveTimerFired).isEmpty)
    }

    @Test func draftThatDoesNotPassItsChecksWaitsForTheButton() {
        var machine = TourAutosave(kind: .draft, saved: snapshot())
        _ = machine.handle(.edited(snapshot("Ко")))
        #expect(machine.handle(.saveTimerFired).isEmpty)
        _ = machine.handle(.edited(snapshot(price: "")))
        #expect(machine.handle(.movedToBackground).isEmpty)
        _ = machine.handle(.edited(snapshot(price: "12,5")))
        #expect(machine.handle(.leaving).isEmpty)
        #expect(!machine.isSaving)
    }

    @Test func draftWithAWrongWhatsappIsNotSaved() {
        var machine = TourAutosave(kind: .draft, saved: snapshot())
        _ = machine.handle(.edited(snapshot(whatsapp: "555")))
        #expect(machine.handle(.saveTimerFired).isEmpty)
        let fixed = snapshot(whatsapp: "0555 123 456")
        _ = machine.handle(.edited(fixed))
        #expect(machine.handle(.saveTimerFired) == [.cancelSave, .save(fixed)])
    }

    @Test func draftIsSavedWhenTheAppGoesToTheBackgroundAndWhenTheEditorCloses() {
        var machine = TourAutosave(kind: .draft, saved: snapshot())
        let first = snapshot("Первое название")
        _ = machine.handle(.edited(first))
        #expect(machine.handle(.movedToBackground) == [.cancelSave, .save(first)])
        _ = machine.handle(.saveSucceeded(first))
        let second = snapshot("Второе название")
        _ = machine.handle(.edited(second))
        #expect(machine.handle(.leaving) == [.cancelSave, .save(second)])
    }

    @Test func noSecondSaveWhileOneIsRunning() {
        var machine = TourAutosave(kind: .draft, saved: snapshot())
        let first = snapshot("Первое название")
        _ = machine.handle(.edited(first))
        _ = machine.handle(.saveTimerFired)
        let second = snapshot("Второе название")
        #expect(machine.handle(.edited(second)) == [.scheduleSave])
        #expect(machine.handle(.saveTimerFired).isEmpty)
        #expect(machine.handle(.movedToBackground).isEmpty)
        // The first save is back: what was typed meanwhile is saved next.
        #expect(machine.handle(.saveSucceeded(first)) == [.scheduleSave])
        #expect(machine.handle(.saveTimerFired) == [.cancelSave, .save(second)])
    }

    @Test func aSaveByAButtonHoldsTheAutosaveBack() {
        var machine = TourAutosave(kind: .draft, saved: snapshot())
        let typed = snapshot("Новое название")
        _ = machine.handle(.edited(typed))
        #expect(machine.handle(.saveStarted) == [.cancelSave])
        #expect(machine.handle(.saveTimerFired).isEmpty)
        #expect(machine.handle(.saveSucceeded(typed)).isEmpty)
        #expect(machine.handle(.saveTimerFired).isEmpty)
    }

    @Test func aFailedSaveIsQuietAndTheNextChangeTriesAgain() {
        var machine = TourAutosave(kind: .draft, saved: snapshot())
        let typed = snapshot("Новое название")
        _ = machine.handle(.edited(typed))
        _ = machine.handle(.saveTimerFired)
        #expect(machine.handle(.saveFailed).isEmpty)
        #expect(!machine.isSaving)
        #expect(machine.note == nil)
        #expect(machine.hasUnsavedChanges)
        let more = snapshot("Новое название!")
        #expect(machine.handle(.edited(more)) == [.scheduleSave])
        #expect(machine.handle(.saveTimerFired) == [.cancelSave, .save(more)])
    }

    // MARK: - A tour that went to moderation

    @Test func moderatedTourIsSavedByTheButtonOnly() {
        var machine = TourAutosave(kind: .moderated, saved: snapshot())
        #expect(machine.handle(.edited(snapshot("Новое название"))).isEmpty)
        #expect(machine.handle(.saveTimerFired).isEmpty)
        #expect(machine.handle(.movedToBackground).isEmpty)
        #expect(machine.handle(.leaving).isEmpty)
        #expect(machine.hasUnsavedChanges)
    }

    @Test func submittedDraftStopsSavingItself() {
        var machine = TourAutosave(kind: .draft, saved: snapshot())
        #expect(machine.handle(.submitted) == [.cancelSave])
        #expect(machine.kind == .moderated)
        _ = machine.handle(.edited(snapshot("Новое название")))
        #expect(machine.handle(.saveTimerFired).isEmpty)
    }

    // MARK: - The copy on the phone

    @Test func localCopyIsKeptPerPersonAndCleared() throws {
        let suite = "tourricon.tests.\(UUID().uuidString)"
        let defaults = try #require(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        let mine = TourLocalStore(userID: "u1", defaults: defaults)
        let theirs = TourLocalStore(userID: "u2", defaults: defaults)
        #expect(mine.key == "tourricon:new-tour:u1")
        #expect(mine.read() == nil)

        let copy = TourLocalCopy(draft: snapshot().draft, step: .price, whatsapp: "0555123456", template: "horse")
        mine.write(copy)
        #expect(mine.read() == copy)
        #expect(theirs.read() == nil)

        mine.clear()
        #expect(mine.read() == nil)
    }
}

import Foundation
import SwiftData
import Testing
@testable import Tourricon

/// The participants lists kept on the phone (Features/Organizer/ParticipantsStore.swift).
@MainActor
@Suite struct ParticipantsStoreTests {
    private func store() throws -> ParticipantsStore {
        let schema = Schema([SavedParticipantsList.self])
        let memory = ModelConfiguration(UUID().uuidString, schema: schema, isStoredInMemoryOnly: true)
        return ParticipantsStore(container: try ModelContainer(for: schema, configurations: [memory]))
    }

    @Test func savedListComesBack() throws {
        let store = try store()
        let at = Date(timeIntervalSince1970: 1_800_000_000)
        store.save(OrganizerSamples.participants, source: .departure(id: "d1"), owner: "org-1", now: at)

        let saved = try #require(store.saved(.departure(id: "d1"), owner: "org-1"))
        #expect(saved.list == OrganizerSamples.participants)
        #expect(saved.savedAt == at)
        #expect(store.saved(.departure(id: "d2"), owner: "org-1") == nil)
    }

    @Test func aListIsItsOwnersOnly() throws {
        let store = try store()
        store.save(OrganizerSamples.participants, source: .departure(id: "d1"), owner: "org-1")
        #expect(store.saved(.departure(id: "d1"), owner: "org-2") == nil)
    }

    @Test func aNewReadReplacesTheOldOne() throws {
        let store = try store()
        let first = Date(timeIntervalSince1970: 1_800_000_000)
        store.save(OrganizerSamples.participants, source: .departure(id: "d1"), owner: "org-1", now: first)
        store.save(OrganizerSamples.participants, source: .departure(id: "d1"), owner: "org-1", now: first.addingTimeInterval(60))
        #expect(store.saved(.departure(id: "d1"), owner: "org-1")?.savedAt == first.addingTimeInterval(60))
    }

    @Test func purgeDropsOtherPeoplesAndOldLists() throws {
        let store = try store()
        // The sample's trip is on 2026-12-20.
        store.save(OrganizerSamples.participants, source: .departure(id: "mine"), owner: "org-1")
        store.save(OrganizerSamples.participants, source: .departure(id: "theirs"), owner: "org-2")

        store.purge(owner: "org-1", today: "2026-12-25")
        #expect(store.saved(.departure(id: "mine"), owner: "org-1") != nil)
        #expect(store.saved(.departure(id: "theirs"), owner: "org-2") == nil)

        store.purge(owner: "org-1", today: "2027-03-01")
        #expect(store.saved(.departure(id: "mine"), owner: "org-1") == nil)
    }

    @Test func signingOutDropsEverything() throws {
        let store = try store()
        store.save(OrganizerSamples.participants, source: .date(tourID: "t1", day: "2026-12-20"), owner: "org-1")
        store.purge(owner: nil, today: "2026-12-18")
        #expect(store.saved(.date(tourID: "t1", day: "2026-12-20"), owner: "org-1") == nil)
    }

    @Test func onlyUpcomingDeparturesWithPeopleAreSaved() {
        let picked = ParticipantsStore.worthSaving(
            [
                OrganizerSamples.departure("late", on: "2027-01-10"),
                OrganizerSamples.departure("past", on: "2026-12-06", past: true),
                OrganizerSamples.departure("empty", on: "2026-12-21", new: 0, accepted: 0),
                OrganizerSamples.departure("soon", on: "2026-12-20"),
            ]
        )
        #expect(picked.map(\.id) == ["soon", "late"])
        #expect(ParticipantsStore.worthSaving(OrganizerSamples.departures.departures, limit: 1).map(\.id) == ["d1"])
    }

    @Test func storageKeys() {
        #expect(ParticipantsSource.departure(id: "d1").storageKey == "departure:d1")
        #expect(ParticipantsSource.date(tourID: "t1", day: "2026-12-20").storageKey == "date:t1:2026-12-20")
    }
}

import Foundation
import SwiftData

/// Whose list it is: a departure's, or a date's of a tour without a departure.
enum ParticipantsSource: Hashable, Sendable {
    case departure(id: String)
    case date(tourID: String, day: String)

    var storageKey: String {
        switch self {
        case .departure(let id): "departure:\(id)"
        case .date(let tourID, let day): "date:\(tourID):\(day)"
        }
    }
}

/// A participants list as it was last read: a copy for a trip without the
/// network. It holds travellers' names and phones, so it is the signed-in
/// organizer's only and does not outlive the trip (ParticipantsStore.purge).
@Model
final class SavedParticipantsList {
    /// «<owner>|<source>»
    @Attribute(.unique) var key: String
    var ownerID: String
    /// yyyy-MM-dd of the trip.
    var day: String
    var savedAt: Date
    /// ParticipantsList as JSON.
    var payload: Data

    init(key: String, ownerID: String, day: String, savedAt: Date, payload: Data) {
        self.key = key
        self.ownerID = ownerID
        self.day = day
        self.savedAt = savedAt
        self.payload = payload
    }
}

/// The participants lists kept on the phone (Core/Offline, the store
/// «Organizer»). The lists of the nearest departures are read ahead while
/// there is a network, so that at the trailhead the names and phones open
/// without one.
@MainActor
final class ParticipantsStore {
    static let shared = ParticipantsStore(
        container: OfflineStore.container("Organizer", for: [SavedParticipantsList.self])
    )

    /// How many of the nearest departures are read ahead.
    static let prefetchLimit = 12
    /// A list is kept this many days after its trip: a tour of several days
    /// still needs it.
    static let keepDaysAfter = 30

    private let container: ModelContainer
    private var context: ModelContext { container.mainContext }

    init(container: ModelContainer) {
        self.container = container
    }

    private func key(_ source: ParticipantsSource, owner: String) -> String {
        "\(owner)|\(source.storageKey)"
    }

    private func record(_ key: String) -> SavedParticipantsList? {
        var query = FetchDescriptor<SavedParticipantsList>(predicate: #Predicate { $0.key == key })
        query.fetchLimit = 1
        return try? context.fetch(query).first
    }

    func save(_ list: ParticipantsList, source: ParticipantsSource, owner: String, now: Date = Date()) {
        guard let payload = try? JSONEncoder().encode(list) else { return }
        let key = key(source, owner: owner)
        if let record = record(key) {
            record.day = list.date
            record.savedAt = now
            record.payload = payload
        } else {
            context.insert(
                SavedParticipantsList(key: key, ownerID: owner, day: list.date, savedAt: now, payload: payload)
            )
        }
        try? context.save()
    }

    func saved(_ source: ParticipantsSource, owner: String) -> (list: ParticipantsList, savedAt: Date)? {
        guard let record = record(key(source, owner: owner)),
              let list = try? JSONDecoder().decode(ParticipantsList.self, from: record.payload)
        else { return nil }
        return (list, record.savedAt)
    }

    /// Drops what the phone must not keep: another person's lists (the
    /// account changed) and the lists of trips long over.
    func purge(owner: String?, today: String = OrgText.today()) {
        let oldest = DepartureRules.day(today, adding: -Self.keepDaysAfter)
        guard let all = try? context.fetch(FetchDescriptor<SavedParticipantsList>()) else { return }
        for record in all where record.ownerID != owner || record.day < oldest {
            context.delete(record)
        }
        try? context.save()
    }

    /// The departures worth reading ahead: not passed, with someone booked,
    /// the nearest first.
    static func worthSaving(_ departures: [OrganizerDeparture], limit: Int = prefetchLimit) -> [OrganizerDeparture] {
        Array(
            departures.filter { !$0.past && $0.hasActiveBookings }
                .sorted { $0.starts_on < $1.starts_on }
                .prefix(limit)
        )
    }

    /// Reads ahead and keeps the lists of the nearest departures. Quiet: a
    /// list that did not come is tried again next time.
    func prefetch(_ departures: [OrganizerDeparture], owner: String) async {
        purge(owner: owner)
        let person = PhoneOwner().person
        for departure in Self.worthSaving(departures) {
            let answer = try? await rpc(OrganizerDepartureParticipants(p_departure_id: departure.id))
            // Signed out while the server was answering: nothing is kept.
            guard let person, PhoneOwner().person == person else { return }
            guard let list = answer else { continue }
            save(list, source: .departure(id: departure.id), owner: owner)
        }
    }
}

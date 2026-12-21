import Foundation
import Observation
import SwiftData

/// A ticket kept on the phone, so that the day of the tour needs no network.
@Model
final class StoredTicket {
    @Attribute(.unique) var bookingID: String
    /// Whose it is: another account on the same phone never sees it.
    var userID: String
    /// The WalletTicket as JSON.
    var payload: Data
    var savedAt: Date

    init(bookingID: String, userID: String, payload: Data, savedAt: Date = .now) {
        self.bookingID = bookingID
        self.userID = userID
        self.payload = payload
        self.savedAt = savedAt
    }
}

/// The signed-in person's tickets: read from the server when there is a
/// network, from the phone when there is none.
@MainActor
@Observable
final class WalletTickets {
    static let shared = WalletTickets(container: OfflineStore.container("wallet", for: [StoredTicket.self]))

    /// The tickets of the account that is signed in, the nearest trip first.
    private(set) var tickets: [WalletTicket] = []
    /// False until the server answered once for this account: the stored list may be old.
    private(set) var isFresh = false

    @ObservationIgnored private let context: ModelContext
    @ObservationIgnored private var owner: String?
    @ObservationIgnored private var opened = false
    @ObservationIgnored private var loading: Task<Void, Never>?

    init(container: ModelContainer) {
        context = ModelContext(container)
    }

    func ticket(bookingID: String) -> WalletTicket? {
        tickets.first { $0.booking_id.caseInsensitiveCompare(bookingID) == .orderedSame }
    }

    /// Reads the phone's copy for `userID` (nil — nobody is signed in: the
    /// copy of whoever was is removed).
    func open(userID: String?) {
        guard !opened || userID != owner else { return }
        opened = true
        owner = userID
        isFresh = false
        guard let userID else {
            try? context.delete(model: StoredTicket.self)
            try? context.save()
            tickets = []
            return
        }
        let rows = (try? context.fetch(FetchDescriptor<StoredTicket>(predicate: #Predicate { $0.userID == userID }))) ?? []
        tickets = Self.sorted(rows.compactMap { try? WalletTicket.decoder.decode(WalletTicket.self, from: $0.payload) })
    }

    /// Asks the server for the tickets and keeps the answer. Without a network
    /// the phone's copy stays as it is.
    func refresh() async {
        if let loading { return await loading.value }
        let task = Task { await self.load() }
        loading = task
        await task.value
        loading = nil
    }

    private func load() async {
        let userID = SessionStore.shared.user?.id.uuidString.lowercased()
        open(userID: userID)
        guard let userID else { return }
        do {
            let fresh = try await rpc(MyTourTickets(p_lang: AppConfig.language, p_booking_id: nil))
            // The account may have changed while the server was answering.
            guard owner == userID else { return }
            store(fresh, userID: userID)
            isFresh = true
        } catch {
            // No network, or the function is not on the server yet: what is kept stays.
        }
    }

    /// Replaces what is kept for `userID` with `fresh`.
    func store(_ fresh: [WalletTicket], userID: String) {
        try? context.delete(model: StoredTicket.self, where: #Predicate { $0.userID == userID })
        for ticket in fresh {
            guard let payload = try? WalletTicket.encoder.encode(ticket) else { continue }
            context.insert(StoredTicket(bookingID: ticket.booking_id, userID: userID, payload: payload))
        }
        try? context.save()
        owner = userID
        tickets = Self.sorted(fresh)
    }

    private static func sorted(_ tickets: [WalletTicket]) -> [WalletTicket] {
        tickets.sorted { ($0.date, $0.booking_id) < ($1.date, $1.booking_id) }
    }
}

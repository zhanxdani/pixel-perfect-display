import Foundation
import Network
import Observation

/// Whether the phone has a network right now.
///
///     @Environment(Reachability.self) private var network
///     if !network.isOnline { … }
///
/// «Online» means a route exists, not that the site answers: a request can
/// still fail, and the outbox retries it.
@MainActor
@Observable
final class Reachability {
    static let shared = Reachability()

    private(set) var isOnline = true
    /// Mobile data or a personal hotspot: a section may put off a large upload.
    private(set) var isExpensive = false

    @ObservationIgnored private let monitor = NWPathMonitor()
    @ObservationIgnored private var listeners: [(Bool) -> Void] = []
    @ObservationIgnored private var started = false

    func start() {
        guard !started else { return }
        started = true
        monitor.pathUpdateHandler = { [weak self] path in
            let online = path.status == .satisfied
            let expensive = path.isExpensive
            Task { @MainActor in self?.update(online: online, expensive: expensive) }
        }
        monitor.start(queue: DispatchQueue(label: "com.tourricon.app.reachability"))
    }

    /// Called every time the network comes or goes.
    func onChange(_ listener: @escaping (Bool) -> Void) {
        listeners.append(listener)
    }

    private func update(online: Bool, expensive: Bool) {
        isExpensive = expensive
        guard online != isOnline else { return }
        isOnline = online
        for listener in listeners { listener(online) }
    }
}

import Foundation
import SwiftUI

/// When the section asks the server again. The site's chats poll, they do not
/// listen (docs/booking-chat.md, docs/friend-chat.md), and so does the app,
/// with the site's intervals.
enum PollPlan {
    enum Screen: Sendable {
        /// An open conversation: every 5 seconds.
        case conversation
        /// The list of conversations and the feed: every 15 seconds.
        case list
        /// The unread counters, whatever screen is open: every minute.
        case counters
    }

    static func interval(_ screen: Screen) -> TimeInterval {
        switch screen {
        case .conversation: 5
        case .list: 15
        case .counters: 60
        }
    }

    /// The pause before the next question. After answers that did not come
    /// the pause doubles, up to a minute: a phone without a network does not
    /// knock every 5 seconds.
    static func delay(_ screen: Screen, failures: Int) -> TimeInterval {
        let base = interval(screen)
        guard failures > 0 else { return base }
        return min(max(60, base), base * pow(2, Double(min(failures, 6))))
    }

    /// A screen polls only while the person looks at it: it is on top, and
    /// the app is in front. In the background nothing is asked.
    static func isActive(visible: Bool, appInFront: Bool) -> Bool {
        visible && appInFront
    }
}

/// Asks again and again with the plan's pauses until stopped. The work
/// answers whether the server replied.
@MainActor
final class Poller {
    typealias Sleep = @Sendable (TimeInterval) async throws -> Void
    typealias Work = @MainActor () async -> Bool

    let screen: PollPlan.Screen
    private(set) var failures = 0
    private let sleep: Sleep
    private var work: Work?
    private var task: Task<Void, Never>?

    var isRunning: Bool { task != nil }

    init(_ screen: PollPlan.Screen, sleep: @escaping Sleep = { try await Task.sleep(for: .seconds($0)) }) {
        self.screen = screen
        self.sleep = sleep
    }

    /// What to ask. Set once, by the screen's model.
    func onTick(_ work: @escaping Work) {
        self.work = work
    }

    /// Starts asking: at once, then after every pause. Already running: nothing.
    func start() {
        guard task == nil else { return }
        let sleep = sleep
        task = Task { [weak self] in
            while !Task.isCancelled {
                guard let pause = await self?.tick() else { return }
                do { try await sleep(pause) } catch { return }
            }
        }
    }

    func stop() {
        task?.cancel()
        task = nil
    }

    /// One question now, outside the rhythm: a push arrived, a message was sent.
    func now() {
        Task { [weak self] in _ = await self?.tick() }
    }

    /// Asks once and says how long to wait before the next time.
    @discardableResult
    func tick() async -> TimeInterval {
        let answered = await work?() ?? true
        failures = answered ? 0 : failures + 1
        return PollPlan.delay(screen, failures: failures)
    }
}

extension View {
    /// Polls while this screen is on top and the app is in front; stops when
    /// it is covered, left, or the app goes to the background.
    func polling(_ poller: Poller) -> some View {
        modifier(PollingWhileVisible(poller: poller))
    }
}

private struct PollingWhileVisible: ViewModifier {
    let poller: Poller
    @Environment(\.scenePhase) private var phase
    @State private var visible = false

    func body(content: Content) -> some View {
        content
            .onAppear {
                visible = true
                sync(visible: true, phase: phase)
            }
            .onDisappear {
                visible = false
                sync(visible: false, phase: phase)
            }
            .onChange(of: phase) { _, next in sync(visible: visible, phase: next) }
    }

    private func sync(visible: Bool, phase: ScenePhase) {
        if PollPlan.isActive(visible: visible, appInFront: phase == .active) {
            poller.start()
        } else {
            poller.stop()
        }
    }
}

extension Notification.Name {
    /// Something of the chats changed outside the screen that shows it: a push
    /// arrived, the outbox sent a message. The object is the `ChatKey` it is
    /// about, or nil for «everything».
    static let chatsChanged = Notification.Name("tourricon.chats.changed")
}

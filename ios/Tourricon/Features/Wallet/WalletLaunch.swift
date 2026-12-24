import SwiftUI
import UIKit

/// What the section does without any of its screens being open: each time the
/// app comes to the front it reads the tickets (from the server, or the
/// phone's copy without a network), keeps the passes in Wallet in step with
/// them, starts, moves on or ends the tour-day Live Activity and hands the
/// home-screen widgets the next trip and the season (HomeWidgets).
@MainActor
enum WalletLaunch {
    private static var started = false

    static func start() {
        guard !started else { return }
        started = true
        NotificationCenter.default.addObserver(
            forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main
        ) { _ in
            Task { @MainActor in await refresh() }
        }
        Task { @MainActor in await refresh() }
    }

    #if DEBUG
    private static let debugSample = WalletTicket.sample()
    #endif

    static func refresh() async {
        #if DEBUG
        // The simulator, without an account or a booking: one sample tour that
        // gathers in 25 minutes (docs/ios-wallet.md, «Проверка в симуляторе»).
        if ProcessInfo.processInfo.environment["TOURRICON_WALLET_SAMPLE"] == "1" {
            await TourDayActivity.shared.sync(with: [debugSample])
            return
        }
        #endif
        // The session is read from the Keychain a moment after the launch.
        for _ in 0..<50 where !SessionStore.shared.isReady {
            try? await Task.sleep(for: .milliseconds(100))
        }
        guard SessionStore.shared.isSignedIn else {
            WalletTickets.shared.open(userID: nil)
            await TourDayActivity.shared.endAll()
            HomeWidgets.tickets(nil)
            return
        }
        let person = PhoneOwner().person
        async let battle: Void = HomeWidgets.refreshBattle()
        await WalletTickets.shared.refresh()
        // Signed out while the server was answering: the widget and the tour's
        // card are put away already, and nobody would put them away again.
        guard PhoneOwner().person == person else { return }
        let tickets = WalletTickets.shared.tickets
        HomeWidgets.tickets(tickets)
        await battle
        guard PhoneOwner().person == person else { return }
        await TourDayActivity.shared.sync(with: tickets)
        if WalletTickets.shared.isFresh {
            await WalletPasses.shared.reconcile(with: tickets, complete: tickets.count < 20)
        }
    }
}

import Foundation
import Observation
import PassKit
import SwiftUI

/// The pass in Apple Wallet: asked from the Edge Function wallet-pass, which
/// signs it (supabase/functions/wallet-pass), and handed to the system. The
/// app holds no certificate and signs nothing.
///
/// A pass does not update itself: there is no pass web service with pushes.
/// When the booking changes, the app asks for the pass again and replaces the
/// one in Wallet (docs/ios-wallet.md, «Обновление билета»).
@MainActor
@Observable
final class WalletPasses {
    static let shared = WalletPasses()

    enum Failure: Error, Equatable {
        /// The server has no pass certificate.
        case notConfigured
        /// The booking is not the person's, or not confirmed any more.
        case notFound
        case signedOut
        case offline
        case other
    }

    /// Does the server sign passes: nil until it answered.
    private(set) var isConfigured: Bool?
    /// The bookings whose pass is in Wallet, with the version of each pass.
    private(set) var inWallet: [String: String] = [:]

    @ObservationIgnored private var checkedAt: Date?
    @ObservationIgnored private let library = PKPassLibrary()
    @ObservationIgnored private var libraryObserver: NSObjectProtocol?

    private static let configuredKey = "wallet.pass.configured"

    init() {
        // The last answer, so that the button does not blink in on every launch.
        if UserDefaults.standard.object(forKey: Self.configuredKey) != nil {
            isConfigured = UserDefaults.standard.bool(forKey: Self.configuredKey)
        }
        libraryObserver = NotificationCenter.default.addObserver(
            forName: NSNotification.Name(PKPassLibraryNotificationName.PKPassLibraryDidChange.rawValue),
            object: library, queue: .main
        ) { [weak self] _ in
            Task { @MainActor in self?.readLibrary() }
        }
        readLibrary()
    }

    /// This device can hold passes at all (an iPad without Wallet cannot).
    var deviceHasWallet: Bool { PKPassLibrary.isPassLibraryAvailable() && PKAddPassesViewController.canAddPasses() }

    /// A ticket can be offered: the device has Wallet and the server signs passes.
    var canOffer: Bool { deviceHasWallet && isConfigured == true }

    // MARK: What is in Wallet

    /// The app sees only the passes of its own pass type, and only with the
    /// Wallet capability (Config/Tourricon.entitlements); without it the list
    /// is empty and the ticket is simply offered again.
    func readLibrary() {
        guard PKPassLibrary.isPassLibraryAvailable() else { return }
        var found: [String: String] = [:]
        for pass in library.passes() where pass.organizationName == "Tourricon" {
            found[pass.serialNumber.lowercased()] = (pass.userInfo?["version"] as? String) ?? ""
        }
        if found != inWallet { inWallet = found }
    }

    func isInWallet(bookingID: String) -> Bool { inWallet[bookingID.lowercased()] != nil }

    /// The pass in Wallet was made from an older state of the booking.
    func isOutdated(_ ticket: WalletTicket) -> Bool {
        guard let version = inWallet[ticket.booking_id.lowercased()] else { return false }
        return version != ticket.version
    }

    /// Opens the pass in the Wallet app.
    func show(bookingID: String) {
        let pass = library.passes().first { $0.serialNumber.caseInsensitiveCompare(bookingID) == .orderedSame }
        if let url = pass?.passURL { UIApplication.shared.open(url) }
    }

    // MARK: The server

    private static func address(_ suffix: String = "") -> URL {
        AppConfig.supabaseURL.appendingPathComponent("functions/v1/wallet-pass\(suffix)")
    }

    /// Asks the server whether it signs passes; the answer is kept for an hour.
    func checkConfigured(force: Bool = false) async {
        if !force, let checkedAt, Date().timeIntervalSince(checkedAt) < 3600 { return }
        struct Status: Decodable { let configured: Bool }
        var request = URLRequest(url: Self.address("/status"))
        request.setValue(AppConfig.supabaseKey, forHTTPHeaderField: "apikey")
        request.timeoutInterval = 15
        guard let (data, response) = try? await URLSession.shared.data(for: request),
              (response as? HTTPURLResponse)?.statusCode == 200,
              let status = try? JSONDecoder().decode(Status.self, from: data) else {
            // No network, or the function is not deployed: the last answer stays.
            if (isConfigured == nil) { isConfigured = false }
            return
        }
        checkedAt = Date()
        isConfigured = status.configured
        UserDefaults.standard.set(status.configured, forKey: Self.configuredKey)
    }

    /// The signed pass of a booking.
    func pass(bookingID: String) async throws -> PKPass {
        guard let session = try? await Backend.client.auth.session else { throw Failure.signedOut }
        var request = URLRequest(url: Self.address())
        request.httpMethod = "POST"
        request.setValue(AppConfig.supabaseKey, forHTTPHeaderField: "apikey")
        request.setValue("Bearer \(session.accessToken)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONSerialization.data(withJSONObject: ["booking_id": bookingID, "lang": AppConfig.language])
        request.timeoutInterval = 30

        let data: Data, response: URLResponse
        do {
            (data, response) = try await URLSession.shared.data(for: request)
        } catch {
            throw RpcFailure.isOffline(error) ? Failure.offline : Failure.other
        }
        switch (response as? HTTPURLResponse)?.statusCode {
        case 200:
            guard let pass = try? PKPass(data: data) else { throw Failure.other }
            return pass
        case 401: throw Failure.signedOut
        case 404: throw Failure.notFound
        case 503:
            isConfigured = false
            UserDefaults.standard.set(false, forKey: Self.configuredKey)
            throw Failure.notConfigured
        default: throw Failure.other
        }
    }

    // MARK: Keeping Wallet in step with the bookings

    /// Replaces the passes that are out of date and takes away the passes of
    /// bookings that are no longer confirmed. Quiet: Wallet lets an app replace
    /// and remove its own passes without asking. `complete` — `tickets` is the
    /// server's whole list, so a pass that is not in it has no booking.
    func reconcile(with tickets: [WalletTicket], complete: Bool) async {
        readLibrary()
        guard !inWallet.isEmpty else { return }
        for ticket in tickets where isOutdated(ticket) {
            if let fresh = try? await pass(bookingID: ticket.booking_id) { _ = library.replacePass(with: fresh) }
        }
        if complete {
            let confirmed = Set(tickets.map { $0.booking_id.lowercased() })
            // Only trips that are still ahead: a pass of a past trip is a keepsake.
            for pass in library.passes() where pass.organizationName == "Tourricon" {
                guard !confirmed.contains(pass.serialNumber.lowercased()),
                      let date = pass.relevantDate, date > Date() else { continue }
                library.removePass(pass)
            }
        }
        readLibrary()
    }
}

extension WalletPasses.Failure {
    /// The words for the person (Wallet.strings).
    var text: String {
        switch self {
        case .notConfigured: WalletText.string("wallet.error.notConfigured")
        case .notFound: WalletText.string("wallet.error.notFound")
        case .signedOut: WalletText.string("wallet.error.signedOut")
        case .offline: WalletText.string("wallet.error.offline")
        case .other: WalletText.string("wallet.error.other")
        }
    }
}

// MARK: - The system's pieces

/// The system's sheet «Добавить в Wallet» for one pass.
struct AddPassSheet: UIViewControllerRepresentable {
    let pass: PKPass
    var finished: () -> Void = {}

    func makeCoordinator() -> Coordinator { Coordinator(finished: finished) }

    func makeUIViewController(context: Context) -> UIViewController {
        guard let controller = PKAddPassesViewController(pass: pass) else {
            // Wallet refused the pass; nothing to show.
            DispatchQueue.main.async { finished() }
            return UIViewController()
        }
        controller.delegate = context.coordinator
        return controller
    }

    func updateUIViewController(_ controller: UIViewController, context: Context) {}

    final class Coordinator: NSObject, PKAddPassesViewControllerDelegate {
        let finished: () -> Void

        init(finished: @escaping () -> Void) { self.finished = finished }

        func addPassesViewControllerDidFinish(_ controller: PKAddPassesViewController) {
            controller.dismiss(animated: true) { self.finished() }
        }
    }
}

/// Apple's own «Add to Apple Wallet» button: the badge people know, in the
/// phone's language (Apple asks apps to use it as it is).
struct AddToWalletButton: UIViewRepresentable {
    let action: () -> Void

    func makeCoordinator() -> Coordinator { Coordinator(action: action) }

    func makeUIView(context: Context) -> PKAddPassButton {
        let button = PKAddPassButton(addPassButtonStyle: .black)
        button.addTarget(context.coordinator, action: #selector(Coordinator.tapped), for: .touchUpInside)
        return button
    }

    func updateUIView(_ button: PKAddPassButton, context: Context) {
        context.coordinator.action = action
    }

    final class Coordinator: NSObject {
        var action: () -> Void

        init(action: @escaping () -> Void) { self.action = action }

        @objc func tapped() { action() }
    }
}

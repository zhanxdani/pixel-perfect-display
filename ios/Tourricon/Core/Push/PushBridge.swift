import Foundation
import UIKit
import UserNotifications

/// What the system tells the app about notifications, handed to the section
/// that owns them («Чаты»). The bridge decides nothing: it keeps what arrived
/// before the section was ready and passes the rest on.
///
/// Another section never asks for the permission itself. After a moment that
/// makes notifications worth having (the first booking sent) it says so:
///
///     PushBridge.shared.suggestPermission(after: .booking)
@MainActor
final class PushBridge: NSObject {
    static let shared = PushBridge()

    /// A moment after which asking for notifications makes sense to a person.
    enum Moment: String, Sendable {
        case booking, message
    }

    /// The payload of a notification as JSON (docs/push.md, «Что приходит на телефон»).
    typealias Payload = Data

    /// The APNs token of this device, in hex, once the system gave one.
    private(set) var deviceToken: String?
    private(set) var registrationError: Error?

    /// The section's handlers. Set once, by `ChatsLaunch.start`.
    var onDeviceToken: ((String) -> Void)? {
        didSet { if let deviceToken { onDeviceToken?(deviceToken) } }
    }

    /// A notification the person tapped. One that came before the handler was
    /// set (the app was started by the tap) is delivered when it is.
    var onTap: ((Payload) -> Void)? {
        didSet {
            guard let onTap, let waiting = waitingTap else { return }
            waitingTap = nil
            onTap(waiting)
        }
    }

    /// A notification that arrived while the app is open: how to show it.
    /// Without a handler it is shown as usual.
    var onForeground: ((Payload) -> UNNotificationPresentationOptions)?

    var onMoment: ((Moment) -> Void)? {
        didSet {
            guard let onMoment, let waiting = waitingMoment else { return }
            waitingMoment = nil
            onMoment(waiting)
        }
    }

    private var waitingTap: Payload?
    private var waitingMoment: Moment?

    /// Asks the system for the device token. Called by the section once the
    /// person has allowed notifications; the answer comes to `onDeviceToken`.
    func requestDeviceToken() {
        UIApplication.shared.registerForRemoteNotifications()
    }

    /// Nobody is signed in: the phone is sent nothing more, also when the
    /// server could not be told. The next person's sign-in asks for a token again.
    func forgetDeviceToken() {
        deviceToken = nil
        UIApplication.shared.unregisterForRemoteNotifications()
    }

    func suggestPermission(after moment: Moment) {
        if let onMoment { onMoment(moment) } else { waitingMoment = moment }
    }

    // MARK: - From the app delegate

    func registered(token: String) {
        deviceToken = token
        registrationError = nil
        onDeviceToken?(token)
    }

    func registrationFailed(_ error: Error) {
        registrationError = error
    }

    fileprivate func tapped(_ payload: Payload) {
        if let onTap { onTap(payload) } else { waitingTap = payload }
    }

    /// The payload without what JSON cannot carry.
    nonisolated static func payload(of userInfo: [AnyHashable: Any]) -> Payload {
        var plain: [String: Any] = [:]
        for (key, value) in userInfo {
            if let key = key as? String, JSONSerialization.isValidJSONObject([key: value]) { plain[key] = value }
        }
        return (try? JSONSerialization.data(withJSONObject: plain)) ?? Data("{}".utf8)
    }
}

extension PushBridge: UNUserNotificationCenterDelegate {
    // The system calls these on a thread of its own choice, so they are not
    // tied to the main actor and hop there themselves.
    nonisolated func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        willPresent notification: UNNotification,
        withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
    ) {
        let payload = PushBridge.payload(of: notification.request.content.userInfo)
        DispatchQueue.main.async {
            MainActor.assumeIsolated {
                completionHandler(PushBridge.shared.onForeground?(payload) ?? [.banner, .list, .sound])
            }
        }
    }

    nonisolated func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        didReceive response: UNNotificationResponse,
        withCompletionHandler completionHandler: @escaping () -> Void
    ) {
        let isTap = response.actionIdentifier == UNNotificationDefaultActionIdentifier
        let payload = PushBridge.payload(of: response.notification.request.content.userInfo)
        DispatchQueue.main.async {
            MainActor.assumeIsolated {
                if isTap { PushBridge.shared.tapped(payload) }
                completionHandler()
            }
        }
    }
}

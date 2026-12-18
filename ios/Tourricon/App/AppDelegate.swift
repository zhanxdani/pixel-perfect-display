import UIKit
import UserNotifications

/// The few things only an app delegate is told: the device's push token and
/// the notifications of the system. All of it goes to `PushBridge`; the
/// «Чаты» section decides what to do with it.
final class AppDelegate: NSObject, UIApplicationDelegate {
    func application(
        _ application: UIApplication,
        didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
    ) -> Bool {
        // Before the launch ends: a notification that started the app is
        // delivered to the delegate set here.
        UNUserNotificationCenter.current().delegate = PushBridge.shared
        return true
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        PushBridge.shared.registered(token: deviceToken.map { String(format: "%02x", $0) }.joined())
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        PushBridge.shared.registrationFailed(error)
    }
}

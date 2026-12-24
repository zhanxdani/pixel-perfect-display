import Foundation
import Observation
import UIKit
import UserNotifications

/// Notifications on this iPhone (docs/push.md, «Приложение iOS (APNs)»): the
/// permission, the device's token on the server, what a tapped notification
/// opens, the badge and the reminders of trips. The system's side comes
/// through `PushBridge` (Core/Push).
@MainActor
@Observable
final class ChatsPush {
    static let shared = ChatsPush()

    /// What the system allows: asked again whenever the app comes to the front.
    private(set) var permission: UNAuthorizationStatus = .notDetermined
    /// «Сообщить, когда ответят?» is on screen: the app's own question before the system's.
    private(set) var offer: PushBridge.Moment?
    /// The server knows this device under the signed-in account.
    private(set) var isRegistered = false

    @ObservationIgnored private weak var navigator: Navigator?
    @ObservationIgnored private var open: Set<ChatKey> = []
    @ObservationIgnored private var registered: (token: String, account: String)?
    @ObservationIgnored private var shownBadge = -1
    @ObservationIgnored private var tripsSetAt: Date?
    @ObservationIgnored private let defaults = UserDefaults.standard

    private static let offeredKey = "tourricon.chats.pushOffered"
    private static let offKey = "tourricon.chats.pushOffHere"

    var isAllowed: Bool {
        permission == .authorized || permission == .provisional || permission == .ephemeral
    }

    /// The person switched notifications off for this iPhone in the app's settings.
    var isOffHere: Bool {
        get { defaults.bool(forKey: Self.offKey) }
        set { defaults.set(newValue, forKey: Self.offKey) }
    }

    var deviceToken: String? { PushBridge.shared.deviceToken }

    // MARK: - Starting

    func start(navigator: Navigator) {
        self.navigator = navigator
        let bridge = PushBridge.shared
        bridge.onDeviceToken = { [weak self] _ in Task { await self?.sync() } }
        bridge.onTap = { [weak self] payload in self?.tapped(payload) }
        bridge.onForeground = { [weak self] payload in self?.arrived(payload) ?? [.banner, .list, .sound] }
        bridge.onMoment = { [weak self] moment in self?.suggest(after: moment) }
        SessionStore.shared.onSignOut { [weak self] in await self?.signingOut() }
        Task { await sync() }
    }

    /// Brings the phone and the server to agree: the system's permission, the
    /// device token, the registration under the account that is signed in now,
    /// the reminders of trips. Safe to call at any time.
    func sync() async {
        permission = await UNUserNotificationCenter.current().notificationSettings().authorizationStatus
        guard isAllowed, !isOffHere else {
            isRegistered = false
            return
        }
        guard let account = SessionStore.shared.user?.id.uuidString.lowercased() else {
            isRegistered = false
            return
        }
        guard let token = deviceToken else {
            // Asked on every launch, as Apple advises: the token can change.
            PushBridge.shared.requestDeviceToken()
            return
        }
        if registered?.token != token || registered?.account != account {
            do {
                _ = try await rpc(RegisterPushDevice(
                    p_token: token,
                    p_environment: PushEnvironment.current,
                    p_app_version: Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String,
                    p_lang: AppConfig.language
                ))
                // Signed out while the server was answering: this phone is nobody's.
                guard PhoneOwner().person == account else { return }
                registered = (token, account)
                isRegistered = true
                tripsSetAt = nil
            } catch {
                isRegistered = false
            }
        }
        // Trips change rarely: set again after a registration, once an hour, and when a booking's notification comes.
        if tripsSetAt.map({ Date().timeIntervalSince($0) > 3600 }) ?? true {
            await scheduleTripReminders()
        }
    }

    /// While the session still answers: the server is told to send this phone nothing more.
    private func signingOut() async {
        if let token = registered?.token ?? deviceToken {
            _ = try? await rpc(UnregisterPushDevice(p_token: token))
        }
    }

    /// The person is not signed in any more (PersonalData): their
    /// notifications leave the screen, and no more come — also when there was
    /// no network to tell the server.
    func forget() {
        registered = nil
        isRegistered = false
        tripsSetAt = nil
        PushBridge.shared.forgetDeviceToken()
        clearTripReminders()
        UNUserNotificationCenter.current().removeAllDeliveredNotifications()
        setIconBadge(0)
    }

    // MARK: - Asking

    /// A moment after which notifications make sense: the first booking sent
    /// (another section says so through PushBridge) or the first message that
    /// left. Never at launch. The app asks in its own words first, once; the
    /// system's question follows only after «Включить».
    func suggest(after moment: PushBridge.Moment) {
        guard !defaults.bool(forKey: Self.offeredKey), offer == nil else { return }
        Task {
            permission = await UNUserNotificationCenter.current().notificationSettings().authorizationStatus
            guard permission == .notDetermined, SessionStore.shared.isSignedIn else { return }
            if moment == .message, !open.isEmpty {
                // The conversation is on screen: it shows the question itself.
                offer = moment
            } else {
                // After a booking there is no screen of this section to ask on: the system asks.
                defaults.set(true, forKey: Self.offeredKey)
                await enable()
            }
        }
    }

    func acceptOffer() async {
        offer = nil
        defaults.set(true, forKey: Self.offeredKey)
        await enable()
    }

    func declineOffer() {
        offer = nil
        defaults.set(true, forKey: Self.offeredKey)
    }

    /// The system's question (once in the app's life), then the registration.
    /// Also «Включить» in the settings. False: the person said no.
    @discardableResult
    func enable() async -> Bool {
        isOffHere = false
        let granted = (try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .badge, .sound])) ?? false
        await sync()
        return granted
    }

    /// «Выключить на этом iPhone» in the settings: the server forgets the device.
    func disableHere() async {
        isOffHere = true
        if let token = registered?.token ?? deviceToken {
            _ = try? await rpc(UnregisterPushDevice(p_token: token))
        }
        registered = nil
        isRegistered = false
        clearTripReminders()
    }

    // MARK: - A notification arrived

    func opened(_ chat: ChatKey) { open.insert(chat) }

    func closed(_ chat: ChatKey) {
        open.remove(chat)
        if open.isEmpty, offer != nil { offer = nil }
    }

    /// While the app is open: the screens ask the server at once, and the
    /// conversation that is already on screen gets no banner over itself.
    private func arrived(_ payload: PushBridge.Payload) -> UNNotificationPresentationOptions {
        let json = ChatJSON.parse(payload)
        let chat = PushRoutes.chat(json)
        NotificationCenter.default.post(name: .chatsChanged, object: chat)
        ChatsCounters.shared.refreshSoon()
        if json["kind"].string?.hasPrefix("booking_") == true { Task { await scheduleTripReminders() } }
        if let chat, open.contains(chat) { return [] }
        return [.banner, .list, .sound]
    }

    private func tapped(_ payload: PushBridge.Payload) {
        switch PushRoutes.target(payload: payload) {
        case .tab(let tab): navigator?.show(tab)
        case .route(let route): navigator?.open(route)
        }
        NotificationCenter.default.post(name: .chatsChanged, object: nil)
        ChatsCounters.shared.refreshSoon()
    }

    // MARK: - The badge

    /// The number on the app's icon: the server sends none, the app counts itself.
    func setIconBadge(_ count: Int) {
        guard count != shownBadge, isAllowed || count == 0 else { return }
        shownBadge = count
        UNUserNotificationCenter.current().setBadgeCount(max(0, count)) { _ in }
    }

    // MARK: - Reminders of trips

    /// Sets the reminders of the accepted trips again: the old ones go, the
    /// ones still ahead are set. Off when the person switched «Поездки» off.
    func scheduleTripReminders() async {
        guard isAllowed, !isOffHere, SessionStore.shared.isSignedIn, let person = PhoneOwner().person else { return }
        let token = deviceToken
        async let status = try? await rpc(MyAppPushStatus(p_token: token))
        async let answer = try? await rpc(MyTripReminders(p_lang: AppConfig.language))
        let (prefs, trips) = await (status, answer)
        // Signed out while the server was answering: their reminders were taken
        // away, and nobody would take away the ones set now. The same below.
        guard PhoneOwner().person == person else { return }
        // «Как прошёл тур?» after a trip is the same kind of reminder and has the same switch.
        await ReviewReminderCenter.refresh(account: person, wanted: prefs?.prefs?.trips != false)
        // No answer: what is set stays. A database without the function: nothing to set.
        guard let trips, PhoneOwner().person == person else { return }
        tripsSetAt = Date()
        let planned = prefs?.prefs?.trips == false ? [] : TripReminders.plan(trips, now: Date())
        let center = UNUserNotificationCenter.current()
        // A request with the id of an old one replaces it, so only the ones no longer planned are removed.
        let keep = Set(planned.map(\.id))
        let old = await center.pendingNotificationRequests().map(\.identifier)
            .filter { $0.hasPrefix(TripReminders.prefix) && !keep.contains($0) }
        center.removePendingNotificationRequests(withIdentifiers: old)
        for reminder in planned {
            guard PhoneOwner().person == person else { return }
            let content = UNMutableNotificationContent()
            content.title = ChatsText.string(reminder.isEve ? "trip.eve.title" : "trip.day.title", ["tour": reminder.tour])
            content.body = reminder.place.map { ChatsText.string("trip.body.place", ["place": $0]) } ?? ChatsText.string("trip.body")
            content.sound = .default
            content.threadIdentifier = "booking:\(reminder.bookingID)"
            content.userInfo = [
                "kind": "trip_reminder",
                "route": ["name": "booking", "booking_id": reminder.bookingID],
                "path": "/account/bookings?id=\(reminder.bookingID)",
            ]
            let trigger = UNCalendarNotificationTrigger(dateMatching: reminder.fire, repeats: false)
            try? await center.add(UNNotificationRequest(identifier: reminder.id, content: content, trigger: trigger))
        }
    }

    private func clearTripReminders() {
        ReviewReminderCenter.clear()
        let center = UNUserNotificationCenter.current()
        center.getPendingNotificationRequests { requests in
            let ours = requests.map(\.identifier).filter { $0.hasPrefix(TripReminders.prefix) }
            UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: ours)
        }
    }
}

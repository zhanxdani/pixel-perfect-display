import SwiftUI
import UserNotifications

/// «Уведомления»: which notifications come to this iPhone (docs/push.md,
/// «Договор с приложением»). Opened from the profile by the route
/// `.notificationSettings`. The switches are the account's, kept on the
/// server; only the kinds the server sends today are shown. Bookings, the chat
/// and trips are on from the start; XP, the battle, contests and new tours off.
struct NotificationSettingsView: View {
    @Environment(SessionStore.self) private var session
    @Environment(\.scenePhase) private var phase
    @Environment(\.openURL) private var openURL

    @State private var push = ChatsPush.shared
    @State private var status: PushStatus?
    @State private var loaded = false
    @State private var problem: String?
    @State private var note: String?
    @State private var busy = false

    /// The kinds in the order of the screen, with what is on before the person chose.
    static let kinds: [(name: String, onByDefault: Bool)] = [
        ("bookings", true), ("chat", true), ("trips", true),
        ("xp", false), ("battle", false), ("contests", false), ("new_tours", false),
    ]

    /// The kinds to show: those the server sends today. Trips are the phone's own reminders, always shown.
    static func shown(sending: [String]?) -> [String] {
        let sent = Set(sending ?? ["bookings", "chat"])
        return kinds.map(\.name).filter { $0 == "trips" || sent.contains($0) }
    }

    /// «Батл и опыт» is off on the site (/account/profile#xp-notify): it sends
    /// nothing of experience and nothing of the battle, whatever is chosen here.
    static func isHeld(_ kind: String, xpMaster: Bool?) -> Bool {
        xpMaster == false && ["xp", "battle"].contains(kind)
    }

    static func isOn(_ kind: String, in prefs: PushStatus.Prefs?) -> Bool {
        let value: Bool? = switch kind {
        case "bookings": prefs?.bookings
        case "chat": prefs?.chat
        case "trips": prefs?.trips
        case "xp": prefs?.xp
        case "battle": prefs?.battle
        case "contests": prefs?.contests
        case "new_tours": prefs?.new_tours
        default: nil
        }
        return value ?? kinds.first { $0.name == kind }?.onByDefault ?? false
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Space.xl) {
                if !session.isSignedIn {
                    ChatsGuest().frame(minHeight: 320)
                } else {
                    device
                    if push.isAllowed, !push.isOffHere { kindsList }
                }
            }
            .padding(Theme.Space.l)
        }
        .background(Theme.background)
        .navigationTitle(Text("settings.title", tableName: ChatsText.table))
        .task(id: session.user?.id) { await load() }
        // Back from the system's settings: the permission may have changed.
        .onChange(of: phase) { _, next in
            if next == .active { Task { await load() } }
        }
    }

    // MARK: - This iPhone

    @ViewBuilder private var device: some View {
        VStack(alignment: .leading, spacing: Theme.Space.s) {
            SectionHeader("settings.device", table: ChatsText.table)
            GlassCard {
                VStack(alignment: .leading, spacing: Theme.Space.m) {
                    Text("settings.intro", tableName: ChatsText.table)
                        .font(.callout)
                        .foregroundStyle(.secondary)
                    if push.permission == .denied {
                        // The system asks once: after a no, only its own settings can allow.
                        ChatNote(text: ChatsText.string("settings.denied"), tone: .caution)
                        Button { openSystemSettings() } label: { Text("settings.openSystem", tableName: ChatsText.table) }
                            .capsuleButton(.primary)
                    } else if push.isAllowed, !push.isOffHere {
                        HStack {
                            StatusPill("settings.on", table: ChatsText.table, tone: .good)
                            Spacer()
                        }
                        if let devices = status?.devices, devices > 0 {
                            Text(verbatim: ChatsText.string("settings.devices", ["n": String(devices)]))
                                .font(.footnote)
                                .foregroundStyle(.secondary)
                        }
                        Button { Task { await test() } } label: { Text("settings.test", tableName: ChatsText.table) }
                            .capsuleButton(.secondary)
                            .disabled(busy)
                        Button(role: .destructive) { Task { await turnOff() } } label: {
                            Text("settings.turnOff", tableName: ChatsText.table)
                        }
                        .frame(minHeight: 44)
                        .disabled(busy)
                    } else {
                        Button { Task { await turnOn() } } label: { Text("settings.turnOn", tableName: ChatsText.table) }
                            .capsuleButton(.primary)
                            .disabled(busy)
                    }
                    if let note { ChatNote(text: note) }
                    if let problem { ChatNote(text: problem, tone: .problem) }
                }
            }
        }
    }

    // MARK: - What to tell about

    @ViewBuilder private var kindsList: some View {
        VStack(alignment: .leading, spacing: Theme.Space.s) {
            SectionHeader("settings.kinds", table: ChatsText.table)
            if !loaded {
                LoadingState().frame(minHeight: 120)
            } else {
                let shown = Self.shown(sending: status?.sending)
                RowGroup {
                    ForEach(Array(shown.enumerated()), id: \.element) { index, kind in
                        if index > 0 { Divider() }
                        Toggle(isOn: Binding(
                            get: { Self.isOn(kind, in: status?.prefs) },
                            set: { value in Task { await set(kind, to: value) } }
                        )) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(verbatim: ChatsText.string("settings.kind.\(kind)")).font(.body)
                                Text(verbatim: ChatsText.string("settings.kind.\(kind).text"))
                                    .font(.footnote)
                                    .foregroundStyle(.secondary)
                            }
                        }
                        .frame(minHeight: 44)
                        .padding(.vertical, Theme.Space.xs)
                        .disabled(Self.isHeld(kind, xpMaster: status?.xp_master))
                    }
                }
                if shown.contains(where: { Self.isHeld($0, xpMaster: status?.xp_master) }) {
                    Text("settings.xpMaster", tableName: ChatsText.table)
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                        .padding(.horizontal, Theme.Space.xs)
                }
            }
        }
    }

    // MARK: - Actions

    private func load() async {
        guard session.isSignedIn else { return }
        await push.sync()
        do {
            status = try await rpc(MyAppPushStatus(p_token: push.deviceToken))
            problem = nil
        } catch {
            if status == nil { problem = ChatsText.string(RpcFailure.isOffline(error) ? "error.offline" : "settings.unavailable") }
        }
        loaded = true
    }

    private func turnOn() async {
        busy = true
        defer { busy = false }
        note = nil
        problem = nil
        let granted = await push.enable()
        await load()
        if !granted, push.permission != .denied { problem = ChatsText.string("settings.failed") }
    }

    private func turnOff() async {
        busy = true
        defer { busy = false }
        note = nil
        await push.disableHere()
        await load()
    }

    private func test() async {
        busy = true
        defer { busy = false }
        note = nil
        problem = nil
        do {
            status = try await rpc(SendTestPush()) ?? status
            ChatKicks.afterChatAction()
            note = ChatsText.string("settings.testSent")
        } catch {
            problem = ChatsText.string(RpcFailure.isOffline(error) ? "error.offline" : "settings.testFailed")
        }
    }

    private func set(_ kind: String, to value: Bool) async {
        var call = SetAppPushPrefs()
        switch kind {
        case "bookings": call.p_bookings = value
        case "chat": call.p_chat = value
        case "trips": call.p_trips = value
        case "xp": call.p_xp = value
        case "battle": call.p_battle = value
        case "contests": call.p_contests = value
        case "new_tours": call.p_new_tours = value
        default: return
        }
        problem = nil
        do {
            status = try await rpc(call) ?? status
            if kind == "trips" { await push.scheduleTripReminders() }
        } catch {
            problem = ChatsText.string(RpcFailure.isOffline(error) ? "error.offline" : "settings.saveFailed")
        }
    }

    private func openSystemSettings() {
        if let url = URL(string: UIApplication.openNotificationSettingsURLString) { openURL(url) }
    }
}

#Preview("Настройки уведомлений") {
    NavigationStack { NotificationSettingsView() }
        .chatsPreview()
}

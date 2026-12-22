import Observation
import SwiftUI

/// Telegram and WhatsApp of the account (TelegramSection and WhatsAppSection
/// of the site, docs/telegram.md): the bot, what it writes about, unlinking.
@MainActor
@Observable
final class MessengersModel {
    private(set) var telegram: TelegramStatus?
    /// nil: the site has no sign-in with WhatsApp, or it has not answered.
    private(set) var whatsapp: WhatsAppStatus?
    /// nil while there is something to show; true: no network.
    private(set) var failure: Bool?
    /// «Start» is about to be pressed in Telegram.
    private(set) var isWaiting = false
    private(set) var isBusy = false
    private(set) var problem: String?
    private(set) var note: String?

    @ObservationIgnored private let isSample: Bool

    init() { isSample = false }

    /// For previews.
    init(telegram: TelegramStatus, whatsapp: WhatsAppStatus? = nil) {
        self.telegram = telegram
        self.whatsapp = whatsapp
        isSample = true
    }

    /// The switches of the screen, each with its function.
    enum Channel: String, CaseIterable { case bookings, email, social, ops }

    nonisolated static func isOn(_ channel: Channel, in status: TelegramStatus) -> Bool? {
        switch channel {
        case .bookings: status.notify_bookings
        case .email: status.notify_email
        case .social: status.notify_social
        case .ops: status.notify_ops
        }
    }

    /// The bot must be able to write; a letter needs an address of the person's own.
    nonisolated static func isAvailable(_ channel: Channel, in status: TelegramStatus) -> Bool {
        channel == .email ? status.telegram_only_login != true : status.connected
    }

    func load() async {
        guard !isSample else { return }
        do {
            let status = try await rpc(MyTelegramStatus())
            if status.connected, isWaiting { note = AccountText.s("telegram.connected") }
            if status.connected { isWaiting = false }
            telegram = status
            failure = nil
        } catch {
            if telegram == nil { failure = RpcFailure.isOffline(error) }
        }
        whatsapp = (try? await rpc(MyWhatsAppStatus())) ?? whatsapp
    }

    /// Asks again every four seconds while the person is in Telegram, for ten minutes at most.
    func wait() async {
        guard isWaiting else { return }
        for _ in 0..<150 {
            try? await Task.sleep(for: .seconds(4))
            guard !Task.isCancelled, isWaiting else { return }
            await load()
        }
        isWaiting = false
    }

    /// The address that opens the bot; nil: it said why.
    func connect() async -> URL? {
        problem = nil
        note = nil
        guard let bot = telegram?.bot_username, !bot.isEmpty else {
            problem = AccountText.s("telegram.noBot")
            return nil
        }
        isBusy = true
        defer { isBusy = false }
        do {
            let token = try await rpc(CreateTelegramLinkToken())
            isWaiting = true
            return TravellerRules.botLink(bot, token: token)
        } catch {
            problem = AccountText.failure(error)
            return nil
        }
    }

    func set(_ channel: Channel, to value: Bool) async {
        guard let before = telegram else { return }
        switch channel {
        case .bookings: telegram?.notify_bookings = value
        case .email: telegram?.notify_email = value
        case .social: telegram?.notify_social = value
        case .ops: telegram?.notify_ops = value
        }
        let done = await run {
            switch channel {
            case .bookings: _ = try await rpc(SetTelegramNotifications(enabled: value))
            case .email: _ = try await rpc(SetEmailNotifications(enabled: value))
            case .social: _ = try await rpc(SetTelegramSocialNotifications(enabled: value))
            case .ops: _ = try await rpc(SetTelegramOpsNotifications(enabled: value))
            }
        }
        if !done { telegram = before }
    }

    func test() async {
        guard await run({ _ = try await rpc(QueueTelegramTestMessage()) }) else { return }
        ChatKicks.afterChatAction()
        note = AccountText.s("telegram.testSent")
    }

    func unlinkTelegram() async {
        guard await run({ _ = try await rpc(UnlinkTelegram()) }) else { return }
        note = AccountText.s("telegram.unlinked")
        await load()
    }

    func unlinkWhatsApp() async {
        guard await run({ _ = try await rpc(UnlinkWhatsApp()) }) else { return }
        whatsapp = nil
        note = AccountText.s("whatsapp.unlinked")
        await load()
    }

    /// True: done.
    private func run(_ work: () async throws -> Void) async -> Bool {
        guard !isBusy else { return false }
        isBusy = true
        defer { isBusy = false }
        problem = nil
        note = nil
        guard !isSample else { return true }
        do {
            try await work()
            return true
        } catch {
            problem = AccountText.failure(error)
            return false
        }
    }
}

struct MessengersScreen: View {
    @Environment(SessionStore.self) private var session
    @Environment(\.openURL) private var openURL
    @Environment(\.scenePhase) private var scenePhase

    @State private var model: MessengersModel
    @State private var asksTelegram = false
    @State private var asksWhatsApp = false

    init(model: MessengersModel? = nil) { _model = State(initialValue: model ?? MessengersModel()) }

    var body: some View {
        Group {
            if let status = model.telegram {
                content(status)
            } else if let offline = model.failure {
                AccountFailure(offline: offline) { Task { await model.load() } }
            } else {
                LoadingState()
            }
        }
        .background(Theme.background.ignoresSafeArea())
        .navigationTitle(Text(verbatim: AccountText.s("telegram.title")))
        .navigationBarTitleDisplayMode(.inline)
        .task(id: session.user?.id) { await model.load() }
        .task(id: model.isWaiting) { await model.wait() }
        // Back from Telegram: the answer is likely there already.
        .onChange(of: scenePhase) { _, next in
            if next == .active { Task { await model.load() } }
        }
    }

    private func content(_ status: TelegramStatus) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Space.l) {
                if let problem = model.problem { AccountNote(text: problem, isProblem: true) }
                if let note = model.note { AccountNote(text: note) }
                bot(status)
                if status.linked { channels(status) }
                if let whatsapp = model.whatsapp, whatsapp.linked { number(whatsapp) }
            }
            .padding(Theme.Space.l)
        }
        .refreshable { await model.load() }
    }

    // MARK: - The bot

    private func bot(_ status: TelegramStatus) -> some View {
        GlassCard {
            VStack(alignment: .leading, spacing: Theme.Space.m) {
                HStack(spacing: Theme.Space.s) {
                    Text(verbatim: "Telegram").font(.headline)
                    if status.linked, let name = status.telegram_username, !name.isEmpty {
                        Text(verbatim: "@" + name).font(.subheadline).foregroundStyle(.secondary)
                    }
                    Spacer(minLength: Theme.Space.s)
                    if status.connected {
                        StatusPill(text: AccountText.s("telegram.on"), tone: .good)
                    } else if status.linked {
                        StatusPill(text: AccountText.s("telegram.attention"), tone: .warning)
                    }
                }
                Text(verbatim: AccountText.s(status.connected ? "telegram.connected" : !status.linked ? "telegram.notLinked"
                    : status.bot_blocked ? "telegram.blocked" : "telegram.start"))
                    .font(.callout)
                    .foregroundStyle(.secondary)
                if status.connected {
                    Button { Task { await model.test() } } label: { Text(verbatim: AccountText.s("telegram.test")) }
                        .capsuleButton(.secondary)
                        .disabled(model.isBusy)
                } else {
                    Button {
                        Task { if let url = await model.connect() { openURL(url) } }
                    } label: {
                        Text(verbatim: AccountText.s("telegram.connect"))
                    }
                    .capsuleButton(.primary)
                    .disabled(model.isBusy)
                    if model.isWaiting {
                        HStack(spacing: Theme.Space.s) {
                            ProgressView()
                            Text(verbatim: AccountText.s("telegram.waiting")).font(.footnote).foregroundStyle(.secondary)
                        }
                    }
                }
                if status.linked {
                    if status.telegram_only_login == true {
                        Text(verbatim: AccountText.s("telegram.only")).font(.footnote).foregroundStyle(.secondary)
                    } else {
                        Button(role: .destructive) { asksTelegram = true } label: { Text(verbatim: AccountText.s("unlink")) }
                            .frame(minHeight: 44)
                            .disabled(model.isBusy)
                            .confirmationDialog(
                                Text(verbatim: AccountText.s("telegram.unlink.question")), isPresented: $asksTelegram,
                                titleVisibility: .visible
                            ) {
                                Button(AccountText.s("unlink"), role: .destructive) { Task { await model.unlinkTelegram() } }
                            }
                    }
                }
            }
        }
    }

    // MARK: - What it writes about

    private func channels(_ status: TelegramStatus) -> some View {
        let shown = MessengersModel.Channel.allCases.filter { MessengersModel.isOn($0, in: status) != nil }
        return VStack(alignment: .leading, spacing: Theme.Space.s) {
            SectionHeader("telegram.channels", table: AccountText.table)
            RowGroup {
                ForEach(shown, id: \.self) { channel in
                    if channel != shown.first { Divider() }
                    Toggle(isOn: Binding(
                        get: { MessengersModel.isOn(channel, in: model.telegram ?? status) ?? false },
                        set: { value in Task { await model.set(channel, to: value) } }
                    )) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(verbatim: AccountText.s("telegram.channel.\(channel.rawValue)")).font(.body)
                            Text(verbatim: AccountText.s("telegram.channel.\(channel.rawValue).text"))
                                .font(.footnote)
                                .foregroundStyle(.secondary)
                        }
                    }
                    .padding(.vertical, Theme.Space.s)
                    .frame(minHeight: 44)
                    .disabled(!MessengersModel.isAvailable(channel, in: status) || model.isBusy)
                }
            }
        }
    }

    // MARK: - WhatsApp

    private func number(_ status: WhatsAppStatus) -> some View {
        GlassCard {
            VStack(alignment: .leading, spacing: Theme.Space.m) {
                Text(verbatim: "WhatsApp").font(.headline)
                Text(verbatim: status.phone.map { AccountText.s("whatsapp.linked", ["phone": $0.hasPrefix("+") ? $0 : "+" + $0]) }
                    ?? AccountText.s("whatsapp.hidden"))
                    .font(.callout)
                    .foregroundStyle(.secondary)
                if status.whatsapp_only_login == true {
                    Text(verbatim: AccountText.s("whatsapp.only")).font(.footnote).foregroundStyle(.secondary)
                } else {
                    Button(role: .destructive) { asksWhatsApp = true } label: { Text(verbatim: AccountText.s("unlink")) }
                        .frame(minHeight: 44)
                        .disabled(model.isBusy)
                        .confirmationDialog(
                            Text(verbatim: AccountText.s("whatsapp.unlink.question")), isPresented: $asksWhatsApp,
                            titleVisibility: .visible
                        ) {
                            Button(AccountText.s("unlink"), role: .destructive) { Task { await model.unlinkWhatsApp() } }
                        }
                }
            }
        }
    }
}

#Preview("Telegram") {
    NavigationStack {
        MessengersScreen(model: MessengersModel(telegram: TelegramStatus(
            linked: true, bot_can_message: true, bot_blocked: false, telegram_username: "aigul", notify_bookings: true,
            notify_social: false, notify_email: true, bot_username: "TourriconBot"
        )))
    }
    .environment(SessionStore.shared)
}

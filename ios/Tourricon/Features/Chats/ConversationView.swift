import SwiftUI

/// A conversation: the chat of a booking, the messages with a friend or the
/// chat with the team. The same rules and words as the site's chat
/// (src/components/chat/ChatThread.tsx); the rules live in the database.
struct ConversationView: View {
    let key: ChatKey

    @Environment(SessionStore.self) private var session
    @Environment(Reachability.self) private var network
    @Environment(Outbox.self) private var outbox
    @Environment(Navigator.self) private var navigator

    @State private var model: ConversationModel
    /// A preview: the conversation is given, nobody is asked.
    private let isSample: Bool
    @State private var reporting = false
    @State private var push = ChatsPush.shared
    @FocusState private var writing: Bool

    init(key: ChatKey) {
        self.key = key
        _model = State(initialValue: ConversationModel(key: key))
        isSample = false
    }

    /// For previews: a conversation that is already there.
    init(sample: ConversationModel) {
        key = sample.key
        _model = State(initialValue: sample)
        isSample = true
    }

    private var account: String? { session.user?.id.uuidString.lowercased() }

    var body: some View {
        Group {
            if !isSample, !session.isReady {
                LoadingState()
            } else if !isSample, !session.isSignedIn {
                ChatsGuest()
            } else if let thread = model.thread {
                conversation(thread)
            } else if let problem = model.problem {
                failed(problem)
            } else {
                LoadingState()
            }
        }
        .background(Theme.background)
        .navigationTitle(Text(verbatim: title))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { toolbar }
        .task(id: account) { model.open(as: account) }
        .polling(model.poller)
        .onReceive(NotificationCenter.default.publisher(for: .chatsChanged)) { note in
            if let about = note.object as? ChatKey, about != key { return }
            model.poller.now()
        }
        .onAppear { push.opened(key) }
        .onDisappear { push.closed(key) }
        .sheet(isPresented: $reporting) {
            ChatReportSheet(
                chat: key,
                name: model.thread?.title ?? ChatsText.string("chat.title.booking"),
                blockID: key.kind == .friend ? model.thread?.otherID : nil,
                reportsFrom: model.safety?.reports_from,
                onBlocked: {
                    NotificationCenter.default.post(name: .chatsChanged, object: nil)
                    navigator.back()
                }
            )
        }
    }

    private var title: String {
        switch key.kind {
        case .team: ChatsText.string("team.name")
        case .booking: model.thread?.title ?? ChatsText.string("chat.title.booking")
        case .friend: model.thread?.title ?? "@" + key.ref
        }
    }

    @ToolbarContentBuilder private var toolbar: some ToolbarContent {
        // The team is not reported; reporting needs the database's step 2.
        if key.kind != .team, model.thread != nil, model.safety != nil {
            ToolbarItem(placement: .topBarTrailing) {
                Button { reporting = true } label: {
                    Image(systemName: "flag")
                }
                .accessibilityLabel(Text("report.button", tableName: ChatsText.table))
            }
        }
    }

    // MARK: - The conversation

    private func conversation(_ thread: ChatThread) -> some View {
        // Read here so that the screen follows the queue (its counts are observed).
        let _ = (outbox.pending[ChatOutbox.kind], outbox.rejected[ChatOutbox.kind])
        let pending = model.pending(in: outbox)
        return ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: Theme.Space.s) {
                    ChatNote(
                        text: ChatsText.string(ChatSafety.line(for: key.kind)),
                        title: ChatsText.string(key.kind == .team ? "team.badge" : "safety.label"),
                        tone: key.kind == .team ? .info : .caution
                    )
                    if model.isStale {
                        ChatNote(text: ChatsText.string(network.isOnline ? "chat.stale" : "chat.offline"))
                    }
                    if thread.messages.isEmpty, pending.isEmpty {
                        Text(verbatim: ChatsText.string(emptyKey(thread)))
                            .font(.callout)
                            .foregroundStyle(.secondary)
                            .frame(maxWidth: .infinity, alignment: .center)
                            .multilineTextAlignment(.center)
                            .padding(.vertical, Theme.Space.xl)
                    }
                    ForEach(MessageDay.split(thread.messages)) { day in
                        Text(verbatim: ChatsText.dayHeader(day.date))
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(.secondary)
                            .frame(maxWidth: .infinity)
                            .padding(.top, Theme.Space.s)
                            .accessibilityAddTraits(.isHeader)
                        ForEach(day.messages) { message in
                            MessageBubble(message: message, kind: key.kind, otherName: thread.title)
                        }
                    }
                    if thread.isLastMineRead, pending.isEmpty {
                        Text("chat.read", tableName: ChatsText.table)
                            .font(.caption)
                            .foregroundStyle(.secondary)
                            .frame(maxWidth: .infinity, alignment: .trailing)
                    }
                    ForEach(pending) { message in
                        PendingBubble(
                            message: message,
                            kind: key.kind,
                            online: network.isOnline,
                            retry: { ChatOutbox.retry(message, in: outbox) },
                            remove: { outbox.remove(message.id) }
                        )
                        .onAppear { if message.refusal != nil { model.refusalSeen() } }
                    }
                    Color.clear.frame(height: 1).id(Self.bottom)
                }
                .padding(.horizontal, Theme.Space.l)
                .padding(.vertical, Theme.Space.m)
            }
            .defaultScrollAnchor(.bottom)
            .scrollDismissesKeyboard(.interactively)
            .onChange(of: thread.messages.count + pending.count) { _, _ in
                withAnimation(.easeOut(duration: 0.2)) { proxy.scrollTo(Self.bottom, anchor: .bottom) }
            }
            .onChange(of: writing) { _, isWriting in
                if isWriting { proxy.scrollTo(Self.bottom, anchor: .bottom) }
            }
        }
        // The input rides on the keyboard: the system moves the safe area.
        .safeAreaInset(edge: .bottom, spacing: 0) { footer(thread) }
    }

    private static let bottom = "bottom"

    private func emptyKey(_ thread: ChatThread) -> String {
        switch key.kind {
        case .team: "team.empty"
        case .friend: "chat.empty.friend"
        case .booking: thread.role == "organizer" ? "chat.empty.organizer" : "chat.empty.tourist"
        }
    }

    // MARK: - Under the messages

    @ViewBuilder private func footer(_ thread: ChatThread) -> some View {
        VStack(spacing: Theme.Space.s) {
            if push.offer != nil {
                PushOffer(
                    enable: { Task { await push.acceptOffer() } },
                    later: { push.declineOffer() }
                )
            }
            if let closed = thread.closed {
                ChatNote(text: ChatsText.string("closed.\(closed.rawValue)"))
            } else {
                if let notice = model.notice {
                    ChatNote(text: notice.text, tone: notice.blocksSending ? .problem : .caution)
                }
                if model.couldNotKeep {
                    ChatNote(text: ChatsText.string("error.generic"), tone: .problem)
                }
                if model.isTooLong {
                    ChatNote(text: ChatsText.string("error.invalidText"), tone: .problem)
                }
                if model.notice?.blocksSending != true { input }
            }
        }
        .padding(.horizontal, Theme.Space.l)
        .padding(.vertical, Theme.Space.s)
        .background(.bar)
    }

    private var input: some View {
        HStack(alignment: .bottom, spacing: Theme.Space.s) {
            TextField(
                text: $model.draft,
                prompt: Text(key.kind == .team ? "team.placeholder" : "chat.placeholder", tableName: ChatsText.table),
                axis: .vertical
            ) {
                Text(key.kind == .team ? "team.placeholder" : "chat.placeholder", tableName: ChatsText.table)
            }
            .lineLimit(1 ... 5)
            .focused($writing)
            .padding(.horizontal, Theme.Space.m)
            .padding(.vertical, 10)
            .frame(minHeight: 44)
            .background(Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 22, style: .continuous))

            Button { model.send(in: outbox) } label: {
                Image(systemName: "arrow.up")
                    .font(.body.weight(.bold))
                    .foregroundStyle(model.canSend ? Theme.onAccent : Color.white)
                    .frame(width: 44, height: 44)
                    .background(model.canSend ? Color.accentColor : Color.secondary.opacity(0.4), in: Circle())
            }
            .disabled(!model.canSend)
            .accessibilityLabel(Text("chat.send", tableName: ChatsText.table))
        }
    }

    @ViewBuilder private func failed(_ problem: ConversationModel.Problem) -> some View {
        switch problem {
        case .offline:
            ErrorState(title: "chat.offline.title", message: "chat.offline.empty", symbol: "wifi.slash", table: ChatsText.table) {
                model.poller.now()
            }
        case .notFound:
            ErrorState(
                title: key.kind == .booking ? "error.notFound.booking" : "error.notFound",
                symbol: "bubble.left.and.exclamationmark.bubble.right",
                table: ChatsText.table
            )
        case .generic:
            ErrorState(title: "error.load", table: ChatsText.table) { model.poller.now() }
        }
    }
}

/// The messages of one day, under its header.
struct MessageDay: Identifiable {
    let date: Date
    var messages: [ChatMessage]

    var id: Date { date }

    static func split(_ messages: [ChatMessage], calendar: Calendar = .current) -> [MessageDay] {
        var days: [MessageDay] = []
        for message in messages {
            let day = calendar.startOfDay(for: message.date ?? .distantPast)
            if days.last?.date == day {
                days[days.count - 1].messages.append(message)
            } else {
                days.append(MessageDay(date: day, messages: [message]))
            }
        }
        return days
    }
}

/// One message, with the warnings the database asked for under a risky one.
private struct MessageBubble: View {
    let message: ChatMessage
    let kind: ChatKey.Kind
    let otherName: String?

    var body: some View {
        VStack(alignment: message.mine ? .trailing : .leading, spacing: Theme.Space.xs) {
            VStack(alignment: .trailing, spacing: 2) {
                // Plain text: a link in a message is never made tappable (docs/chat-safety.md).
                Text(verbatim: message.body)
                    .font(.body)
                    .multilineTextAlignment(.leading)
                    .textSelection(.enabled)
                Text(verbatim: ChatsText.clock(message.date))
                    .font(.caption2)
                    .opacity(0.7)
            }
            .padding(.horizontal, Theme.Space.m)
            .padding(.vertical, Theme.Space.s)
            .foregroundStyle(message.mine ? Theme.onAccent : Color.primary)
            .background(
                message.mine ? Color.accentColor : Color(.secondarySystemBackground),
                in: RoundedRectangle(cornerRadius: 18, style: .continuous)
            )
            .frame(maxWidth: 300, alignment: message.mine ? .trailing : .leading)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(Text(verbatim: spoken))

            if !message.mine {
                ForEach(ChatSafety.warnings(flags: message.flags, in: kind), id: \.self) { warning in
                    ChatNote(text: ChatsText.string(warning), tone: .caution)
                        .frame(maxWidth: 300, alignment: .leading)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: message.mine ? .trailing : .leading)
    }

    private var spoken: String {
        let who: String
        if message.mine {
            who = ChatsText.string("chat.you")
        } else if kind == .team {
            who = ChatsText.string("team.name")
        } else {
            who = otherName ?? ""
        }
        return [who, message.body, ChatsText.clock(message.date)].filter { !$0.isEmpty }.joined(separator: ". ")
    }
}

/// A message that has not left the phone: waiting for a network, on its way,
/// or refused by the server, with «Повторить» and «Удалить».
private struct PendingBubble: View {
    let message: PendingMessage
    let kind: ChatKey.Kind
    let online: Bool
    let retry: () -> Void
    let remove: () -> Void

    var body: some View {
        VStack(alignment: .trailing, spacing: Theme.Space.xs) {
            Text(verbatim: message.draft.body)
                .font(.body)
                .padding(.horizontal, Theme.Space.m)
                .padding(.vertical, Theme.Space.s)
                .foregroundStyle(.primary)
                .background(
                    Color.accentColor.opacity(message.refusal == nil ? 0.35 : 0.2),
                    in: RoundedRectangle(cornerRadius: 18, style: .continuous)
                )
                .frame(maxWidth: 300, alignment: .trailing)

            if let refusal = message.refusal {
                Label {
                    Text(verbatim: ChatSafety.sendError(code: refusal, in: kind))
                } icon: {
                    Image(systemName: "exclamationmark.circle.fill")
                }
                .font(.footnote)
                .foregroundStyle(.red)
                .multilineTextAlignment(.trailing)
                .frame(maxWidth: 300, alignment: .trailing)
                HStack(spacing: Theme.Space.s) {
                    Button(action: retry) { Text("pending.retry", tableName: ChatsText.table) }
                        .buttonStyle(.bordered)
                    Button(role: .destructive, action: remove) { Text("pending.delete", tableName: ChatsText.table) }
                        .buttonStyle(.bordered)
                }
                .controlSize(.regular)
                .frame(minHeight: 44)
            } else {
                HStack(spacing: Theme.Space.xs) {
                    Image(systemName: online ? "arrow.up.circle" : "clock")
                        .accessibilityHidden(true)
                    Text(online ? "pending.sending" : "pending.waiting", tableName: ChatsText.table)
                    if !online {
                        Button(role: .destructive, action: remove) {
                            Image(systemName: "trash")
                                .frame(width: 44, height: 44)
                                .contentShape(Rectangle())
                        }
                        .accessibilityLabel(Text("pending.delete", tableName: ChatsText.table))
                    }
                }
                .font(.footnote)
                .foregroundStyle(online ? Color.secondary : Color.orange)
            }
        }
        .frame(maxWidth: .infinity, alignment: .trailing)
    }
}

/// «Сообщить, когда ответят?»: shown once, after the first message has left,
/// before the system's own question (docs/push.md).
private struct PushOffer: View {
    let enable: () -> Void
    let later: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: Theme.Space.s) {
            Text("push.offer.title", tableName: ChatsText.table).font(.subheadline.weight(.semibold))
            Text("push.offer.text", tableName: ChatsText.table).font(.footnote).foregroundStyle(.secondary)
            HStack(spacing: Theme.Space.s) {
                Button(action: enable) { Text("push.offer.enable", tableName: ChatsText.table) }
                    .buttonStyle(.borderedProminent)
                Button(action: later) { Text("push.offer.later", tableName: ChatsText.table) }
                    .buttonStyle(.bordered)
            }
            .frame(minHeight: 44)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(Theme.Space.m)
        .background(Color.accentColor.opacity(0.1), in: RoundedRectangle(cornerRadius: Theme.Radius.control, style: .continuous))
    }
}

#Preview("Чат заявки") {
    NavigationStack {
        ConversationView(sample: ConversationModel(sample: ChatSamples.bookingThread))
    }
    .chatsPreview()
}

#Preview("Команда") {
    NavigationStack {
        ConversationView(sample: ConversationModel(sample: ChatSamples.teamThread))
    }
    .chatsPreview()
}

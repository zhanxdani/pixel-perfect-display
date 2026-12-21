import SwiftUI

/// The «Чаты» tab: «Сообщения | Уведомления». Messages are the conversations
/// of the account (the team, bookings, friends); notifications are the site's
/// bell. Words: Chats.strings.
struct ChatsRoot: View {
    enum Part: Hashable {
        case messages, notifications
    }

    @Environment(Navigator.self) private var navigator
    @Environment(SessionStore.self) private var session

    @State private var part = Part.messages
    @State private var list = ChatListModel()
    @State private var feed = FeedModel()
    @State private var counters = ChatsCounters.shared

    private var account: String? { session.user?.id.uuidString.lowercased() }

    var body: some View {
        Group {
            if !session.isReady {
                LoadingState()
            } else if !session.isSignedIn {
                ChatsGuest()
            } else {
                VStack(spacing: 0) {
                    Picker(selection: $part) {
                        Text("tab.messages", tableName: ChatsText.table).tag(Part.messages)
                        Text(verbatim: bellTitle).tag(Part.notifications)
                    } label: {
                        Text("root.title", tableName: ChatsText.table)
                    }
                    .pickerStyle(.segmented)
                    .padding(.horizontal, Theme.Space.l)
                    .padding(.vertical, Theme.Space.s)

                    switch part {
                    case .messages: ChatListView(model: list)
                    case .notifications: FeedView(model: feed)
                    }
                }
            }
        }
        .background(Theme.background)
        .navigationTitle(Text("root.title", tableName: ChatsText.table))
        .task(id: account) {
            list.open(as: account)
            feed.open(as: account)
            await ChatsPush.shared.sync()
            await counters.refresh()
        }
        // A tap on the tab that is already open returns it to the messages.
        .onChange(of: navigator.reselectCount(.chats)) { _, _ in part = .messages }
    }

    /// «Уведомления · 2», as in the prototype.
    private var bellTitle: String {
        let title = ChatsText.string("tab.notifications")
        return counters.bell > 0 ? "\(title) · \(counters.bell > 99 ? "99+" : String(counters.bell))" : title
    }
}

/// The list of conversations.
struct ChatListView: View {
    let model: ChatListModel

    @Environment(Navigator.self) private var navigator
    @Environment(SessionStore.self) private var session
    @Environment(Reachability.self) private var network
    @Environment(Outbox.self) private var outbox

    var body: some View {
        // Read here so that the rows follow the queue.
        let _ = outbox.pending[ChatOutbox.kind]
        let waiting = Set(ChatOutbox.pending(author: session.user?.id.uuidString.lowercased(), in: outbox)
            .filter { $0.refusal == nil }.map(\.draft.chat))
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Space.l) {
                if !model.isLoaded {
                    LoadingState().frame(minHeight: 240)
                } else {
                    if model.isStale || model.isOffline {
                        ChatNote(text: ChatsText.string(network.isOnline ? "chat.stale" : "list.offline"))
                    }
                    if model.rows.isEmpty {
                        EmptyState(title: "list.empty.title", message: "list.empty", symbol: "bubble.left.and.bubble.right", table: ChatsText.table)
                            .frame(minHeight: 240)
                    } else {
                        GlassCard(padding: 0) {
                            VStack(spacing: 0) {
                                ForEach(Array(model.rows.enumerated()), id: \.element.id) { index, row in
                                    if index > 0 { Divider().padding(.leading, 72) }
                                    Button { open(row) } label: {
                                        ChatRowView(row: row, waiting: waiting.contains(row.key))
                                    }
                                    .buttonStyle(.plain)
                                }
                            }
                        }
                        if model.rows.allSatisfy({ $0.key.kind == .team }) {
                            Text("list.empty", tableName: ChatsText.table)
                                .font(.callout)
                                .foregroundStyle(.secondary)
                                .padding(.horizontal, Theme.Space.xs)
                        }
                    }
                    TripReminderCard()
                }
            }
            .padding(Theme.Space.l)
        }
        .refreshable { await model.refresh() }
        .polling(model.poller)
        .onReceive(NotificationCenter.default.publisher(for: .chatsChanged)) { _ in model.poller.now() }
    }

    /// Another screen is reached only through a route (docs/ios-native-plan.md, rule 5).
    private func open(_ row: ChatRow) {
        switch row.key.kind {
        case .booking: navigator.open(.bookingChat(id: row.key.ref, organizer: row.organizerSide))
        case .friend, .team: navigator.open(.chat(id: row.key.ref))
        }
    }
}

/// One conversation in the list: who, when, the last message, how many unread.
struct ChatRowView: View {
    let row: ChatRow
    /// A message written here has not left the phone yet.
    var waiting = false

    private var isTeam: Bool { row.key.kind == .team }

    private var name: String {
        if isTeam { return ChatsText.string("team.name") }
        return row.title ?? ChatsText.string(row.key.kind == .booking ? "chat.title.booking" : "list.noName")
    }

    private var preview: String {
        guard let text = row.preview, !text.isEmpty else {
            return isTeam ? ChatsText.string("team.rowHint") : ChatsText.string("list.noMessages")
        }
        return (row.previewMine ? ChatsText.string("list.you") : "") + text
    }

    var body: some View {
        HStack(alignment: .top, spacing: Theme.Space.m) {
            ChatAvatar(url: row.avatar, name: row.title, isTeam: isTeam)
            VStack(alignment: .leading, spacing: 3) {
                HStack(alignment: .firstTextBaseline, spacing: Theme.Space.s) {
                    Text(verbatim: name)
                        .font(.subheadline.weight(.bold))
                        .lineLimit(1)
                    if isTeam {
                        StatusPill("team.badge", table: ChatsText.table, tone: .warning)
                    }
                    Spacer(minLength: Theme.Space.s)
                    Text(verbatim: ChatsText.rowTime(row.lastDate))
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
                if let tour = row.subtitle, !tour.isEmpty {
                    Text(verbatim: tour)
                        .font(.caption)
                        .foregroundStyle(Color.accentColor)
                        .lineLimit(1)
                }
                HStack(alignment: .center, spacing: Theme.Space.s) {
                    Text(verbatim: preview)
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                        .lineLimit(2)
                    Spacer(minLength: Theme.Space.s)
                    UnreadBadge(count: row.unread)
                }
                if waiting {
                    Text("list.waiting", tableName: ChatsText.table)
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(.orange)
                }
            }
        }
        .padding(.horizontal, Theme.Space.l)
        .padding(.vertical, Theme.Space.m)
        .frame(minHeight: 44)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isButton)
    }
}

/// «Напоминание о туре»: says what the app does by itself, and offers to
/// allow notifications when they are not allowed yet.
private struct TripReminderCard: View {
    @State private var push = ChatsPush.shared
    @Environment(Navigator.self) private var navigator

    var body: some View {
        VStack(alignment: .leading, spacing: Theme.Space.xs) {
            Text("trip.card.title", tableName: ChatsText.table)
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(Color.accentColor)
            Text("trip.card.text", tableName: ChatsText.table)
                .font(.subheadline)
            if !push.isAllowed || push.isOffHere {
                Button { navigator.open(.notificationSettings) } label: {
                    Text("trip.card.enable", tableName: ChatsText.table).font(.subheadline.weight(.semibold))
                }
                .frame(minHeight: 44)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(Theme.Space.l)
        .background(Color.accentColor.opacity(0.12), in: RoundedRectangle(cornerRadius: Theme.Radius.card, style: .continuous))
    }
}

#Preview("Сообщения") {
    NavigationStack {
        ChatListView(model: ChatListModel(sample: ChatSamples.rows))
            .background(Theme.background)
            .navigationTitle(Text(verbatim: "Чаты"))
    }
    .chatsPreview()
}

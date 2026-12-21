import SwiftUI

/// «Пожаловаться на переписку» (docs/chat-safety.md, шаг 2): a reason, a
/// comment, and the note that a moderator will see the last 50 messages. After
/// a report on a friend's messages the person may block them. The same
/// function and the same words as the site's dialog
/// (src/components/chat/ChatReportDialog.tsx).
struct ChatReportSheet: View {
    let chat: ChatKey
    /// The other side's name: «Можно также заблокировать {name}».
    let name: String
    /// Between friends: their account, to block them after reporting.
    let blockID: String?
    let reportsFrom: String?
    let onBlocked: () -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var reason = ChatSafety.reportReasons[0]
    @State private var comment = ""
    @State private var busy = false
    @State private var sent = false
    @State private var problem: String?
    @FocusState private var writing: Bool

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: Theme.Space.l) {
                    if sent { done } else { form }
                }
                .padding(Theme.Space.l)
            }
            .scrollDismissesKeyboard(.interactively)
            .background(Theme.background)
            .navigationTitle(Text("report.title", tableName: ChatsText.table))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button { dismiss() } label: { Text(sent ? "report.done" : "report.cancel", tableName: ChatsText.table) }
                }
            }
        }
        .presentationDetents([.large])
    }

    @ViewBuilder private var form: some View {
        Text("report.text", tableName: ChatsText.table)
            .font(.callout)
            .foregroundStyle(.secondary)
        RowGroup {
            ForEach(Array(ChatSafety.reportReasons.enumerated()), id: \.element) { index, option in
                if index > 0 { Divider() }
                Button { reason = option } label: {
                    HStack(spacing: Theme.Space.m) {
                        Image(systemName: reason == option ? "largecircle.fill.circle" : "circle")
                            .foregroundStyle(reason == option ? Color.accentColor : Color.secondary)
                            .accessibilityHidden(true)
                        Text(verbatim: ChatsText.string("report.reason.\(option)"))
                            .font(.body)
                            .foregroundStyle(.primary)
                            .multilineTextAlignment(.leading)
                        Spacer(minLength: 0)
                    }
                    .frame(minHeight: 44)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(reason == option ? .isSelected : [])
            }
        }
        VStack(alignment: .leading, spacing: Theme.Space.s) {
            Text("report.comment", tableName: ChatsText.table).font(.subheadline.weight(.semibold))
            TextField(text: $comment, axis: .vertical) {
                Text("report.comment", tableName: ChatsText.table)
            }
            .lineLimit(3 ... 8)
            .focused($writing)
            .padding(Theme.Space.m)
            .background(Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: Theme.Radius.control, style: .continuous))
        }
        Text("report.consent", tableName: ChatsText.table)
            .font(.footnote)
            .foregroundStyle(.secondary)
        if let problem {
            ChatNote(text: problem, tone: .problem)
        }
        Button { Task { await send() } } label: {
            if busy { ProgressView() } else { Text("report.send", tableName: ChatsText.table) }
        }
        .capsuleButton(.primary)
        .disabled(busy)
    }

    @ViewBuilder private var done: some View {
        ChatNote(text: ChatsText.string("report.sent"))
        if let blockID {
            Text(verbatim: ChatsText.string("report.blockText", ["name": name]))
                .font(.callout)
                .foregroundStyle(.secondary)
            if let problem {
                ChatNote(text: problem, tone: .problem)
            }
            Button(role: .destructive) { Task { await block(blockID) } } label: {
                if busy { ProgressView() } else { Text("report.block", tableName: ChatsText.table) }
            }
            .capsuleButton(.destructive)
            .disabled(busy)
        }
        Button { dismiss() } label: { Text("report.done", tableName: ChatsText.table) }
            .capsuleButton(.secondary)
    }

    private func send() async {
        busy = true
        problem = nil
        defer { busy = false }
        let text = comment.trimmingCharacters(in: .whitespacesAndNewlines)
        do {
            _ = try await rpc(ReportChat(
                p_kind: chat.kind == .booking ? "booking" : "friend",
                p_ref: chat.ref,
                p_reason: reason,
                p_comment: text.isEmpty ? nil : text
            ))
            writing = false
            sent = true
            ChatKicks.afterChatAction()
        } catch {
            problem = RpcFailure.isOffline(error)
                ? ChatsText.string("error.offline")
                : ChatSafety.reportError(code: ChatFailure.code(of: error), reportsFrom: reportsFrom)
        }
    }

    private func block(_ id: String) async {
        busy = true
        problem = nil
        defer { busy = false }
        do {
            _ = try await rpc(BlockUser(other: id))
            dismiss()
            onBlocked()
        } catch {
            problem = ChatsText.string(RpcFailure.isOffline(error) ? "error.offline" : "report.error.generic")
        }
    }
}

#Preview {
    ChatReportSheet(chat: .friend("aizhan"), name: "Айжан", blockID: "1", reportsFrom: nil, onBlocked: {})
}

import SwiftUI

/// A contest entry: the photo, the author, the story, the like, the comments
/// and «Пожаловаться» (get_contest_entry, toggle_contest_like, …). Guests see
/// everything; a like, a comment or a report asks to sign in. Whether one may
/// vote — not for one's own entry, a young account, the limit of likes, the
/// Instagram handle — is the database's answer, shown as it came.
struct EntryScreen: View {
    let entryID: String
    let sort: String
    let seed: Int

    @Environment(SessionStore.self) private var session
    @Environment(SignInGate.self) private var gate
    @State private var page: Loadable<ContestEntryPage> = .loading
    @State private var comments: [ContestComment] = []
    @State private var commentsTotal = 0
    @State private var liking = false
    @State private var problem: String?
    @State private var draft = ""
    @State private var sending = false
    @State private var editing: ContestComment?
    @State private var report: ReportTarget?
    @State private var instagram = false
    @State private var notice: String?

    static let commentMax = 1000

    var body: some View {
        ScrollView {
            switch page {
            case .loading:
                BattleLoading()
            case .failed(let text):
                BattleNotice(title: BT.s("entry.failed"), text: text, actionTitle: BT.s("action.retry")) { Task { await load() } }
            case .loaded(let found):
                content(found)
            }
        }
        .scrollDismissesKeyboard(.interactively)
        .refreshable { await load() }
        .navigationTitle(page.value?.contest.title ?? "")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if let found = page.value, found.entry.is_mine != true {
                ToolbarItem(placement: .primaryAction) {
                    Button {
                        gate.require(nil) { report = ReportTarget(type: "entry", id: found.entry.id) }
                    } label: {
                        Label(BT.s("report.title"), systemImage: "flag")
                    }
                }
            }
        }
        .battleScreen()
        .task(id: session.user?.id) { await load() }
        .sheet(item: $report) { target in
            ReportSheet(target: target) { notice = BT.s("report.sent") }
        }
        .sheet(item: $editing) { comment in
            EditCommentSheet(comment: comment) { await loadComments(reset: true) }
        }
        .sheet(isPresented: $instagram) { InstagramSheet(current: nil) {} }
        .alert(notice ?? "", isPresented: Binding(get: { notice != nil }, set: { if !$0 { notice = nil } })) {
            Button("OK", role: .cancel) {}
        }
    }

    @ViewBuilder private func content(_ found: ContestEntryPage) -> some View {
        let entry = found.entry
        VStack(alignment: .leading, spacing: Theme.Space.l) {
            Color.clear
                .aspectRatio(entry.aspect, contentMode: .fit)
                .overlay { RemotePhoto(url: entry.photoURL, label: entry.title ?? BT.s("photo.label")) }
                .clipShape(RoundedRectangle(cornerRadius: Theme.Radius.card, style: .continuous))

            VStack(alignment: .leading, spacing: Theme.Space.xs) {
                if let place = entry.place {
                    Text(BT.f("entry.place", String(place))).font(.subheadline.weight(.bold)).foregroundStyle(BattleTheme.gold)
                }
                if entry.is_audience_award == true {
                    Text(BT.s("entry.audienceAward")).font(.subheadline.weight(.bold)).foregroundStyle(BattleTheme.gold)
                }
                Text(entry.title ?? BT.s("entry.untitled")).font(.title3.weight(.bold)).accessibilityAddTraits(.isHeader)
                Text([entry.author?.name, entry.instagram_handle.map { "@" + $0 }, entry.location?.name].compactMap { $0 }.joined(separator: " · "))
                    .font(.footnote).foregroundStyle(BattleTheme.secondaryText)
            }

            likeRow(found)
            BattleProblem(text: problem)
            if problem != nil, instagramNeeded {
                Button(BT.s("instagram.cta")) { instagram = true }.capsuleButton(.secondary)
            }

            if let story = entry.story, !story.isEmpty { Text(story).font(.body) }

            HStack(spacing: Theme.Space.m) {
                if let id = found.prev_id {
                    NavigationLink { EntryScreen(entryID: id, sort: sort, seed: seed) } label: {
                        Label(BT.s("entry.prev"), systemImage: "chevron.left").frame(maxWidth: .infinity, minHeight: 44)
                    }
                }
                if let id = found.next_id {
                    NavigationLink { EntryScreen(entryID: id, sort: sort, seed: seed) } label: {
                        Label(BT.s("entry.next"), systemImage: "chevron.right").labelStyle(TrailingIcon()).frame(maxWidth: .infinity, minHeight: 44)
                    }
                }
            }

            if found.contest.comments_enabled != false { commentsBlock(found) }
        }
        .padding(Theme.Space.l)
    }

    @State private var instagramNeeded = false

    // MARK: - The like

    @ViewBuilder private func likeRow(_ found: ContestEntryPage) -> some View {
        let entry = found.entry
        let liked = entry.liked_by_me == true
        let count = entry.likes_count.map { BT.number($0) }
        if entry.is_mine == true || found.contest.voting_open != true {
            // One's own entry and a contest that is not voted in: the count only.
            if let count {
                Label(count, systemImage: "heart").font(.headline).foregroundStyle(BattleTheme.secondaryText)
                    .accessibilityLabel(BT.f("entry.likes", count))
            }
            if entry.is_mine == true, found.contest.voting_open == true {
                Text(BT.s("entry.own")).font(.footnote).foregroundStyle(BattleTheme.secondaryText)
            }
        } else {
            Button {
                gate.require("auth.reason.vote") { like() }
            } label: {
                Label(count ?? BT.s("entry.like"), systemImage: liked ? "heart.fill" : "heart")
                    .font(.headline)
                    .frame(minWidth: 88, minHeight: 48)
                    .padding(.horizontal, Theme.Space.m)
                    .foregroundStyle(liked ? BattleTheme.background : .white)
                    .background(liked ? BattleTheme.gold : BattleTheme.card, in: Capsule())
            }
            .buttonStyle(.plain)
            .disabled(liking)
            .accessibilityLabel(BT.s(liked ? "entry.unlike" : "entry.like"))
            .accessibilityValue(count ?? "")
        }
    }

    private func like() {
        guard !liking, case .loaded(var found) = page else { return }
        liking = true
        problem = nil
        instagramNeeded = false
        let before = found
        // Shown at once, put back if the database says no.
        let liked = !(found.entry.liked_by_me ?? false)
        found.entry.liked_by_me = liked
        if let count = found.entry.likes_count { found.entry.likes_count = max(0, count + (liked ? 1 : -1)) }
        page = .loaded(found)
        Task {
            defer { liking = false }
            do {
                let answer = try await rpc(ToggleContestLike(p_entry_id: entryID))
                found.entry.liked_by_me = answer.liked
                found.entry.likes_count = answer.likes_count
                page = .loaded(found)
            } catch {
                page = .loaded(before)
                instagramNeeded = BattleError.code(error) == "contest_instagram_required"
                problem = BattleError.text(error)
            }
        }
    }

    // MARK: - Comments

    @ViewBuilder private func commentsBlock(_ found: ContestEntryPage) -> some View {
        BattleHeader(key: "comments.title")
        if !["finished", "cancelled"].contains(found.contest.status) {
            BattleField(label: BT.s("comments.add"), hint: BT.s("comments.hint")) {
                TextField(BT.s("comments.placeholder"), text: $draft, axis: .vertical)
                    .lineLimit(1...5)
                    .padding(.vertical, Theme.Space.s)
                    .onChange(of: draft) { _, typed in
                        if typed.count > Self.commentMax { draft = String(typed.prefix(Self.commentMax)) }
                    }
            }
            Button {
                gate.require(nil) { addComment() }
            } label: {
                if sending { ProgressView() } else { Text(BT.s("comments.send")) }
            }
            .capsuleButton(.secondary)
            .disabled(sending || draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
        }
        if comments.isEmpty {
            Text(BT.s("comments.empty")).font(.callout).foregroundStyle(BattleTheme.secondaryText)
        }
        ForEach(comments) { comment in
            CommentRow(
                comment: comment,
                onEdit: { editing = comment },
                onDelete: { delete(comment) },
                onReport: { gate.require(nil) { report = ReportTarget(type: "comment", id: comment.id) } }
            )
        }
        if comments.count < commentsTotal {
            Button(BT.s("comments.more")) { Task { await loadComments(reset: false) } }
                .frame(maxWidth: .infinity, minHeight: 44)
        }
    }

    private func addComment() {
        let text = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty, !sending else { return }
        sending = true
        problem = nil
        instagramNeeded = false
        Task {
            defer { sending = false }
            do {
                _ = try await rpc(AddContestComment(p_entry_id: entryID, p_text: text))
                draft = ""
                await loadComments(reset: true)
            } catch {
                instagramNeeded = BattleError.code(error) == "contest_instagram_required"
                problem = BattleError.text(error)
            }
        }
    }

    private func delete(_ comment: ContestComment) {
        Task {
            do {
                _ = try await rpc(DeleteContestComment(p_comment_id: comment.id))
                await loadComments(reset: true)
            } catch {
                problem = BattleError.text(error)
            }
        }
    }

    // MARK: - Loading

    private func load() async {
        do {
            guard let found = try await rpc(GetContestEntry(p_entry_id: entryID, p_lang: AppConfig.language, p_sort: sort, p_seed: seed)) else {
                page = .failed(BT.s("entry.notFound"))
                return
            }
            page = .loaded(found)
            if found.contest.comments_enabled != false { await loadComments(reset: true) }
        } catch {
            if page.value == nil { page = .failed(BattleError.text(error)) }
        }
    }

    private func loadComments(reset: Bool) async {
        guard let found = (try? await rpc(GetEntryComments(p_entry_id: entryID, p_limit: ContestRules.commentsPage, p_offset: reset ? 0 : comments.count))) ?? nil else { return }
        let known = Set(reset ? [] : comments.map(\.id))
        comments = (reset ? [] : comments) + found.comments.filter { !known.contains($0.id) }
        commentsTotal = found.total
    }
}

private struct TrailingIcon: LabelStyle {
    func makeBody(configuration: Configuration) -> some View {
        HStack(spacing: Theme.Space.xs) { configuration.title; configuration.icon }
    }
}

struct ReportTarget: Identifiable, Equatable {
    let type: String
    let id: String
}

private struct CommentRow: View {
    let comment: ContestComment
    let onEdit: () -> Void
    let onDelete: () -> Void
    let onReport: () -> Void

    var body: some View {
        BattleCard(padding: Theme.Space.m) {
            VStack(alignment: .leading, spacing: Theme.Space.xs) {
                HStack {
                    Text(comment.author?.name ?? BT.s("comments.anonymous")).font(.subheadline.weight(.semibold))
                    if comment.status == "pending" { BattlePill(text: BT.s("comments.pending"), color: BattleTheme.gold) }
                    Spacer(minLength: 0)
                    Text(BT.ago(comment.created_at)).font(.caption).foregroundStyle(BattleTheme.secondaryText)
                    Menu {
                        if comment.can_edit == true { Button(BT.s("comments.edit"), systemImage: "pencil", action: onEdit) }
                        if comment.is_mine == true {
                            Button(BT.s("comments.delete"), systemImage: "trash", role: .destructive, action: onDelete)
                        } else if comment.status == "published" {
                            Button(BT.s("report.title"), systemImage: "flag", action: onReport)
                        }
                    } label: {
                        Image(systemName: "ellipsis").frame(width: 44, height: 44).contentShape(Rectangle())
                    }
                    .accessibilityLabel(BT.s("comments.actions"))
                }
                Text(comment.text).font(.callout)
                if comment.edited_at != nil {
                    Text(BT.s("comments.edited")).font(.caption).foregroundStyle(BattleTheme.secondaryText)
                }
            }
        }
    }
}

private struct EditCommentSheet: View {
    let comment: ContestComment
    let onSaved: () async -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var text = ""
    @State private var busy = false
    @State private var problem: String?

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: Theme.Space.l) {
                    BattleField(label: BT.s("comments.edit")) {
                        TextField(BT.s("comments.placeholder"), text: $text, axis: .vertical)
                            .lineLimit(3...8)
                            .padding(.vertical, Theme.Space.s)
                    }
                    BattleProblem(text: problem)
                    Button {
                        busy = true
                        Task {
                            defer { busy = false }
                            do {
                                _ = try await rpc(EditContestComment(p_comment_id: comment.id, p_text: String(text.trimmingCharacters(in: .whitespacesAndNewlines).prefix(EntryScreen.commentMax))))
                                await onSaved()
                                dismiss()
                            } catch {
                                problem = BattleError.text(error)
                            }
                        }
                    } label: {
                        if busy { ProgressView() } else { Text(BT.s("comments.save")) }
                    }
                    .capsuleButton(.primary).tint(BattleTheme.button)
                    .disabled(busy || text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }
                .padding(Theme.Space.l)
            }
            .navigationTitle(BT.s("comments.edit"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button(BT.s("action.cancel")) { dismiss() } } }
            .battleScreen()
        }
        .presentationDetents([.medium, .large])
        .onAppear { text = comment.text }
    }
}

/// «Пожаловаться» on an entry or a comment (report_contest_content).
private struct ReportSheet: View {
    let target: ReportTarget
    let onSent: () -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var reason = "spam"
    @State private var comment = ""
    @State private var busy = false
    @State private var problem: String?

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: Theme.Space.l) {
                    BattleField(label: BT.s("report.reason")) {
                        Picker(BT.s("report.reason"), selection: $reason) {
                            ForEach(ContestRules.reportReasons, id: \.self) { Text(BT.s("report.reason.\($0)")).tag($0) }
                        }
                        .pickerStyle(.menu)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    BattleField(label: BT.s("report.comment")) {
                        TextField(BT.s("report.comment"), text: $comment, axis: .vertical)
                            .lineLimit(2...6)
                            .padding(.vertical, Theme.Space.s)
                    }
                    BattleProblem(text: problem)
                    Button {
                        busy = true
                        let note = comment.trimmingCharacters(in: .whitespacesAndNewlines)
                        Task {
                            defer { busy = false }
                            do {
                                _ = try await rpc(ReportContestContent(p_target_type: target.type, p_target_id: target.id, p_reason: reason, p_comment: note.isEmpty ? nil : String(note.prefix(500))))
                                dismiss()
                                onSent()
                            } catch {
                                problem = BattleError.text(error)
                            }
                        }
                    } label: {
                        if busy { ProgressView() } else { Text(BT.s("report.send")) }
                    }
                    .capsuleButton(.primary).tint(BattleTheme.button)
                    .disabled(busy)
                }
                .padding(Theme.Space.l)
            }
            .navigationTitle(BT.s("report.title"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button(BT.s("action.cancel")) { dismiss() } } }
            .battleScreen()
        }
        .presentationDetents([.medium, .large])
    }
}

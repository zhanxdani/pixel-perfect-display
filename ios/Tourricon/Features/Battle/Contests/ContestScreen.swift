import SwiftUI

/// A contest: what it is about, the dates, the prizes and the rules, «Подать
/// фото», the winners and the gallery (get_contest_page, get_contest_entries).
struct ContestScreen: View {
    let slug: String

    @Environment(SessionStore.self) private var session
    @Environment(SignInGate.self) private var gate
    @State private var page: Loadable<ContestPage> = .loading
    @State private var sort = "random"
    @State private var entries: [ContestEntry] = []
    @State private var total = 0
    @State private var loadingMore = false
    @State private var galleryProblem: String?
    @State private var submitting = false
    @State private var instagram = false

    var body: some View {
        ScrollView {
            switch page {
            case .loading:
                BattleLoading()
            case .failed(let text):
                BattleNotice(title: BT.s("contest.failed"), text: text, actionTitle: BT.s("action.retry")) { Task { await load() } }
            case .loaded(let found):
                content(found)
            }
        }
        .refreshable { await load() }
        .navigationTitle(page.value?.contest.title ?? BT.s("contests.one"))
        .navigationBarTitleDisplayMode(.inline)
        .battleScreen()
        .task(id: session.user?.id) { await load() }
        .sheet(isPresented: $submitting) {
            if let found = page.value {
                SubmitEntrySheet(contest: found.contest) { await load() }
            }
        }
        .sheet(isPresented: $instagram) {
            InstagramSheet(current: page.value?.me.instagram_handle) { await load() }
        }
    }

    @ViewBuilder private func content(_ found: ContestPage) -> some View {
        let contest = found.contest
        VStack(alignment: .leading, spacing: Theme.Space.l) {
            if let cover = contest.cover_url.flatMap(URL.init(string:)) {
                RemotePhoto(url: cover).frame(maxWidth: .infinity).frame(height: 190)
                    .clipShape(RoundedRectangle(cornerRadius: Theme.Radius.card, style: .continuous))
            }
            VStack(alignment: .leading, spacing: Theme.Space.s) {
                BattlePill(text: BT.s("contest.status.\(contest.status)"), color: BattleTheme.gold)
                Text(contest.title).font(.title2.weight(.bold)).accessibilityAddTraits(.isHeader)
                if let line = ContestDates.line(contest.card) {
                    Text(line).font(.callout).foregroundStyle(BattleTheme.secondaryText)
                }
                if let text = contest.short_description, !text.isEmpty { Text(text).font(.body) }
            }

            submitBlock(found)

            if let winners = found.winners, !winners.isEmpty {
                BattleHeader(key: "contest.winners")
                ForEach(winners) { entry in
                    NavigationLink { EntryScreen(entryID: entry.id, sort: "popular", seed: 0) } label: { WinnerRow(entry: entry) }
                        .buttonStyle(.plain)
                }
            }

            if let prizes = contest.prizes ?? contest.prizes_summary, !prizes.isEmpty {
                textBlock("contest.prizes", prizes)
            }
            if let rules = contest.rules, !rules.isEmpty {
                DisclosureGroup(BT.s("contest.rules")) {
                    Text(rules).font(.callout).frame(maxWidth: .infinity, alignment: .leading).padding(.top, Theme.Space.s)
                }
                .font(.headline)
                .padding(Theme.Space.l)
                .background(BattleTheme.card, in: RoundedRectangle(cornerRadius: Theme.Radius.card, style: .continuous))
            }

            ContestAppleNote()

            gallery(found)
        }
        .padding(Theme.Space.l)
    }

    private func textBlock(_ key: String, _ text: String) -> some View {
        BattleCard {
            VStack(alignment: .leading, spacing: Theme.Space.s) {
                Text(BT.s(key)).font(.headline)
                Text(text).font(.callout)
            }
        }
    }

    // MARK: - «Подать фото»

    @ViewBuilder private func submitBlock(_ found: ContestPage) -> some View {
        let me = found.me
        if found.contest.entries_open == true || found.contest.status == "accepting" {
            BattleCard(highlighted: true) {
                VStack(alignment: .leading, spacing: Theme.Space.m) {
                    Text(BT.s("contest.submit.title")).font(.headline)
                    if me.can_submit || !me.signed_in {
                        Text(BT.s("contest.submit.text")).font(.callout).foregroundStyle(BattleTheme.secondaryText)
                        Button(BT.s("contest.submit.cta")) {
                            gate.require(nil) { submitting = true }
                        }
                        .capsuleButton(.primary).tint(BattleTheme.button)
                    } else if me.submit_reason == "contest_instagram_required" {
                        Text(BT.s("contest.reason.contest_instagram_required")).font(.callout)
                        Button(BT.s("instagram.cta")) { instagram = true }.capsuleButton(.primary).tint(BattleTheme.button)
                    } else if let reason = me.submit_reason {
                        Text(BT.has("contest.reason.\(reason)") ? BT.s("contest.reason.\(reason)") : reason).font(.callout)
                    }
                }
            }
        }
        if found.contest.voting_open == true, let left = me.likes_left {
            Text(BT.f("contest.likesLeft", String(left))).font(.footnote).foregroundStyle(BattleTheme.secondaryText)
        }
    }

    // MARK: - The gallery

    @ViewBuilder private func gallery(_ found: ContestPage) -> some View {
        if !["announced", "cancelled"].contains(found.contest.status) {
            BattleHeader(key: "contest.gallery")
            Picker(BT.s("contest.sort"), selection: $sort) {
                ForEach(["random", "popular", "new"], id: \.self) { Text(BT.s("contest.sort.\($0)")).tag($0) }
            }
            .pickerStyle(.segmented)
            .onChange(of: sort) { _, _ in Task { await loadEntries(found.contest.id, reset: true) } }

            if entries.isEmpty, !loadingMore {
                Text(BT.s(galleryProblem == nil ? "contest.gallery.empty" : "contest.gallery.failed"))
                    .font(.callout).foregroundStyle(BattleTheme.secondaryText)
            }
            LazyVGrid(columns: [GridItem(.flexible(), spacing: Theme.Space.s), GridItem(.flexible())], spacing: Theme.Space.s) {
                ForEach(entries) { entry in
                    NavigationLink {
                        EntryScreen(entryID: entry.id, sort: sort, seed: ContestRules.seed(for: found.contest.id))
                    } label: {
                        EntryTile(entry: entry)
                    }
                    .buttonStyle(.plain)
                    .onAppear {
                        if entry.id == entries.last?.id, entries.count < total {
                            Task { await loadEntries(found.contest.id, reset: false) }
                        }
                    }
                }
            }
            if loadingMore { ProgressView().frame(maxWidth: .infinity) }
        }
    }

    // MARK: - Loading

    private func load() async {
        do {
            guard let found = try await rpc(GetContestPage(p_slug: slug, p_lang: AppConfig.language)) else {
                page = .failed(BT.s("contest.notFound"))
                return
            }
            page = .loaded(found)
            await loadEntries(found.contest.id, reset: true)
        } catch {
            if page.value == nil { page = .failed(BattleError.text(error)) }
        }
    }

    private func loadEntries(_ contestID: String, reset: Bool) async {
        guard !loadingMore || reset else { return }
        loadingMore = true
        defer { loadingMore = false }
        let asked = sort
        do {
            let found = try await rpc(GetContestEntries(
                p_contest_id: contestID, p_sort: asked, p_seed: ContestRules.seed(for: contestID),
                p_limit: ContestRules.pageSize, p_offset: reset ? 0 : entries.count, p_lang: AppConfig.language
            ))
            guard asked == sort else { return }
            let known = Set(reset ? [] : entries.map(\.id))
            entries = (reset ? [] : entries) + found.entries.filter { !known.contains($0.id) }
            total = found.total
            galleryProblem = nil
        } catch {
            galleryProblem = BattleError.text(error)
        }
    }
}

struct EntryTile: View {
    let entry: ContestEntry

    var body: some View {
        VStack(alignment: .leading, spacing: Theme.Space.xs) {
            Color.clear
                .aspectRatio(1, contentMode: .fit)
                .overlay { RemotePhoto(url: entry.photoURL) }
                .clipShape(RoundedRectangle(cornerRadius: Theme.Radius.control, style: .continuous))
            HStack(spacing: Theme.Space.xs) {
                Text(entry.title ?? entry.author?.name ?? "").font(.footnote).lineLimit(1)
                Spacer(minLength: 0)
                if let likes = entry.likes_count {
                    Label(BT.number(likes), systemImage: entry.liked_by_me == true ? "heart.fill" : "heart")
                        .font(.footnote.monospacedDigit())
                        .foregroundStyle(entry.liked_by_me == true ? BattleTheme.gold : BattleTheme.secondaryText)
                }
            }
        }
        .accessibilityElement(children: .combine)
        .accessibilityLabel([entry.title, entry.author?.name, entry.likes_count.map { BT.f("entry.likes", String($0)) }].compactMap { $0 }.joined(separator: ", "))
        .accessibilityAddTraits(.isButton)
    }
}

private struct WinnerRow: View {
    let entry: ContestEntry

    var body: some View {
        BattleCard(padding: Theme.Space.m) {
            HStack(spacing: Theme.Space.m) {
                RemotePhoto(url: entry.photoURL)
                    .frame(width: 72, height: 72)
                    .clipShape(RoundedRectangle(cornerRadius: Theme.Radius.control, style: .continuous))
                VStack(alignment: .leading, spacing: 2) {
                    if let place = entry.place {
                        Text(BT.f("entry.place", String(place))).font(.footnote.weight(.bold)).foregroundStyle(BattleTheme.gold)
                    } else if entry.is_audience_award == true {
                        Text(BT.s("entry.audienceAward")).font(.footnote.weight(.bold)).foregroundStyle(BattleTheme.gold)
                    }
                    Text(entry.title ?? BT.s("entry.untitled")).font(.headline)
                    if let name = entry.author?.name { Text(name).font(.footnote).foregroundStyle(BattleTheme.secondaryText) }
                }
                Spacer(minLength: 0)
                Image(systemName: "chevron.right").foregroundStyle(BattleTheme.secondaryText).accessibilityHidden(true)
            }
        }
        .accessibilityElement(children: .combine)
    }
}

/// The Instagram handle a contest asks for (set_instagram_handle).
struct InstagramSheet: View {
    var current: String?
    let onSaved: () async -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var handle = ""
    @State private var busy = false
    @State private var problem: String?

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: Theme.Space.l) {
                    Text(BT.s("instagram.text")).font(.callout).foregroundStyle(BattleTheme.secondaryText)
                    BattleField(label: BT.s("instagram.label"), hint: BT.s("instagram.hint")) {
                        TextField("@name", text: $handle)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .keyboardType(.twitter)
                    }
                    BattleProblem(text: problem)
                    Button(action: save) {
                        if busy { ProgressView() } else { Text(BT.s("instagram.save")) }
                    }
                    .capsuleButton(.primary).tint(BattleTheme.button)
                    .disabled(busy || handle.trimmingCharacters(in: .whitespaces).isEmpty)
                }
                .padding(Theme.Space.l)
            }
            .navigationTitle(BT.s("instagram.title"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button(BT.s("action.cancel")) { dismiss() } } }
            .battleScreen()
        }
        .presentationDetents([.medium, .large])
        .onAppear { handle = current.map { "@" + $0 } ?? "" }
    }

    private func save() {
        guard let clean = ContestRules.instagramHandle(handle) else {
            problem = BT.s("instagram.invalid")
            return
        }
        busy = true
        problem = nil
        Task {
            defer { busy = false }
            do {
                _ = try await rpc(SetInstagramHandle(p_handle: clean))
                await onSaved()
                dismiss()
            } catch {
                problem = BattleError.text(error)
            }
        }
    }
}

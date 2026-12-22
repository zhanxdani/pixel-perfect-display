import SwiftUI

/// «Фотоконкурсы»: the list by the site's three tabs (get_contests) and one's
/// own entries. Guests browse everything.
struct ContestListScreen: View {
    @Environment(SessionStore.self) private var session
    @State private var filter = "active"
    @State private var lists: [String: Loadable<[ContestCard]>] = [:]

    private static let filters = ["active", "upcoming", "finished"]

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Space.l) {
                Picker(BT.s("contests.filter"), selection: $filter) {
                    ForEach(Self.filters, id: \.self) { Text(BT.s("contests.filter.\($0)")).tag($0) }
                }
                .pickerStyle(.segmented)

                if session.isSignedIn {
                    NavigationLink { MyEntriesScreen() } label: {
                        BattleCard(padding: Theme.Space.m) { BattleLinkRow(symbol: "person.crop.square", title: BT.s("entries.mine")) }
                    }
                    .buttonStyle(.plain)
                }

                switch lists[filter] ?? .loading {
                case .loading:
                    BattleLoading()
                case .failed(let text):
                    BattleNotice(title: BT.s("contests.failed"), text: text, actionTitle: BT.s("action.retry")) { Task { await load(filter) } }
                case .loaded(let list):
                    if list.isEmpty {
                        BattleNotice(symbol: "photo.on.rectangle.angled", title: BT.s("contests.empty.\(filter)"))
                    }
                    ForEach(list) { contest in
                        NavigationLink { ContestScreen(slug: contest.slug) } label: { ContestCardView(contest: contest) }
                            .buttonStyle(.plain)
                    }
                }
            }
            .padding(Theme.Space.l)
        }
        .refreshable { await load(filter) }
        .navigationTitle(BT.s("contests.title"))
        .navigationBarTitleDisplayMode(.inline)
        .battleScreen()
        .task(id: filter) { await load(filter) }
    }

    private func load(_ filter: String) async {
        do {
            lists[filter] = .loaded(try await rpc(GetContests(p_lang: AppConfig.language, p_filter: filter)) ?? [])
        } catch {
            if lists[filter]?.value == nil { lists[filter] = .failed(BattleError.text(error)) }
        }
    }
}

/// Who runs the contest. The App Store asks an app to say that Apple does not
/// (App Review 5.3.2), beside the rules and where a photo is sent.
struct ContestAppleNote: View {
    var body: some View {
        Text(BT.s("contest.apple"))
            .font(.footnote)
            .foregroundStyle(BattleTheme.secondaryText)
            .frame(maxWidth: .infinity, alignment: .leading)
    }
}

struct ContestCardView: View {
    let contest: ContestCard

    var body: some View {
        BattleCard(padding: 0) {
            VStack(alignment: .leading, spacing: 0) {
                if let cover = contest.cover_url.flatMap(URL.init(string:)) {
                    RemotePhoto(url: cover).frame(maxWidth: .infinity).frame(height: 150).clipped()
                }
                VStack(alignment: .leading, spacing: Theme.Space.xs) {
                    BattlePill(text: BT.s("contest.status.\(contest.status)"), color: BattleTheme.gold)
                    Text(contest.title).font(.headline).multilineTextAlignment(.leading)
                    if let text = contest.short_description, !text.isEmpty {
                        Text(text).font(.callout).foregroundStyle(BattleTheme.secondaryText).multilineTextAlignment(.leading).lineLimit(3)
                    }
                    if let line = ContestDates.line(contest) {
                        Text(line).font(.footnote).foregroundStyle(BattleTheme.secondaryText)
                    }
                    if let count = contest.entries_count, count > 0 {
                        Text(BT.f("contest.entriesCount", BT.number(count))).font(.footnote).foregroundStyle(BattleTheme.secondaryText)
                    }
                }
                .padding(Theme.Space.l)
            }
            .clipShape(RoundedRectangle(cornerRadius: Theme.Radius.card, style: .continuous))
        }
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isButton)
    }
}

/// «Мои работы»: one's entries in every contest, with the status, the
/// moderator's reason and the withdrawal (get_my_contest_entries).
struct MyEntriesScreen: View {
    @State private var entries: Loadable<[MyContestEntry]> = .loading
    @State private var withdrawing: MyContestEntry?
    @State private var problem: String?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Space.l) {
                BattleProblem(text: problem)
                switch entries {
                case .loading:
                    BattleLoading()
                case .failed(let text):
                    BattleNotice(title: BT.s("entries.failed"), text: text, actionTitle: BT.s("action.retry")) { Task { await load() } }
                case .loaded(let list):
                    if list.isEmpty {
                        BattleNotice(symbol: "photo", title: BT.s("entries.empty.title"), text: BT.s("entries.empty.text"))
                    }
                    ForEach(list) { item in
                        MyEntryCard(item: item) { withdrawing = item }
                    }
                }
            }
            .padding(Theme.Space.l)
        }
        .refreshable { await load() }
        .navigationTitle(BT.s("entries.mine"))
        .navigationBarTitleDisplayMode(.inline)
        .battleScreen()
        .task { await load() }
        .confirmationDialog(
            BT.s("entries.withdraw.ask"),
            isPresented: Binding(get: { withdrawing != nil }, set: { if !$0 { withdrawing = nil } }),
            titleVisibility: .visible
        ) {
            Button(BT.s("entries.withdraw"), role: .destructive) {
                if let item = withdrawing { withdraw(item) }
            }
            Button(BT.s("action.cancel"), role: .cancel) {}
        } message: {
            Text(BT.s("entries.withdraw.text"))
        }
    }

    private func load() async {
        do {
            entries = .loaded(try await rpc(GetMyContestEntries(p_lang: AppConfig.language)) ?? [])
        } catch {
            if entries.value == nil { entries = .failed(BattleError.text(error)) }
        }
    }

    private func withdraw(_ item: MyContestEntry) {
        problem = nil
        Task {
            do {
                _ = try await rpc(WithdrawContestEntry(p_entry_id: item.entry.id))
            } catch {
                problem = BattleError.text(error)
            }
            await load()
        }
    }
}

private struct MyEntryCard: View {
    let item: MyContestEntry
    let onWithdraw: () -> Void

    private var canWithdraw: Bool {
        ["pending", "approved"].contains(item.entry.status) && !["judging", "finished", "cancelled"].contains(item.contest.status)
    }

    var body: some View {
        BattleCard {
            VStack(alignment: .leading, spacing: Theme.Space.m) {
                HStack(alignment: .top, spacing: Theme.Space.m) {
                    RemotePhoto(url: item.entry.photoURL, label: item.entry.title)
                        .frame(width: 88, height: 88)
                        .clipShape(RoundedRectangle(cornerRadius: Theme.Radius.control, style: .continuous))
                    VStack(alignment: .leading, spacing: Theme.Space.xs) {
                        Text(item.entry.title ?? BT.s("entry.untitled")).font(.headline)
                        Text(item.contest.title).font(.footnote).foregroundStyle(BattleTheme.secondaryText)
                        BattlePill(text: BT.s("entry.status.\(item.entry.status)"), color: color)
                        if let place = item.entry.place {
                            Text(BT.f("entry.place", String(place))).font(.footnote.weight(.semibold)).foregroundStyle(BattleTheme.gold)
                        }
                    }
                }
                if let reason = item.entry.rejection_reason, !reason.isEmpty {
                    Text(BT.f("entry.reason", reason)).font(.callout)
                }
                if item.entry.status == "approved" {
                    NavigationLink { EntryScreen(entryID: item.entry.id, sort: "new", seed: 0) } label: {
                        Text(BT.s("entry.open")).frame(maxWidth: .infinity, minHeight: 44)
                    }
                }
                if canWithdraw {
                    Button(BT.s("entries.withdraw"), action: onWithdraw).capsuleButton(.secondary)
                }
            }
        }
    }

    private var color: Color {
        switch item.entry.status {
        case "approved": .green
        case "rejected", "disqualified": Color(red: 1, green: 0.55, blue: 0.5)
        case "pending": BattleTheme.gold
        default: BattleTheme.secondaryText
        }
    }
}

#Preview("Карточка конкурса") {
    ScrollView { ContestCardView(contest: BattleSamples.contest).padding() }.battleScreen()
}

import SwiftUI

/// «Опыт и награды»: the league's medal, the total, the way to the next league, the
/// achievements with «Поделиться» and how experience is earned — the site's
/// /account/xp. The site shows a traveller the total and never the ledger of
/// accruals (only the staff has it), so the app has none either. Discounts
/// and eSIM rewards are the site's: the app sells nothing.
struct XpScreen: View {
    @Environment(SessionStore.self) private var session
    @State private var data: Loadable<(MyXp, XpCatalog)> = .loading
    @State private var claimsOpen = false
    /// Until the battle is open to the person the site has no such page
    /// (docs/xp.md, «Что видит путешественник»).
    @State private var isClosed = false
    @State private var profile = ProfileModel()

    var body: some View {
        ScrollView {
            switch data {
            case _ where isClosed:
                BattleNotice(symbol: "mountain.2", title: BT.s("home.closed.title"), text: BT.s("home.closed.soon"))
            case .loading:
                BattleLoading()
            case .failed(let text):
                BattleNotice(title: BT.s("xp.failed"), text: text, actionTitle: BT.s("action.retry")) { Task { await load() } }
            case .loaded(let (xp, catalog)):
                XpView(xp: xp, catalog: catalog, claimsOpen: claimsOpen, nick: profile.profile?.username)
            }
        }
        .refreshable { await load() }
        .navigationTitle(BT.s("xp.title"))
        .navigationBarTitleDisplayMode(.inline)
        .battleScreen()
        .task { await load() }
        // Not known without a network: the link then leads to the home page.
        .task(id: session.user?.id) { await profile.load(userID: session.user?.id.uuidString.lowercased()) }
    }

    private func load() async {
        let person = PhoneOwner().person
        do {
            async let xp = rpc(GetMyXp())
            async let catalog = rpc(GetXpCatalog())
            async let open = BattleFlags.claimsOpen(signedIn: session.isSignedIn)
            async let battle = rpc(GetBattle())
            isClosed = try await battle?.open != true
            guard !isClosed else { return }
            guard let mine = try await xp, let all = try await catalog else {
                data = .failed(BT.s("error.generic"))
                return
            }
            data = .loaded((mine, all))
            let claims = await open
            guard PhoneOwner().person == person else { return }
            claimsOpen = ClaimsOpen.keep(claims)
        } catch {
            if data.value == nil { data = .failed(BattleError.text(error)) }
        }
    }
}

struct XpView: View {
    let xp: MyXp
    let catalog: XpCatalog
    let claimsOpen: Bool
    let nick: String?
    @State private var opened: XpAchievement?

    var body: some View {
        VStack(alignment: .leading, spacing: Theme.Space.l) {
            LeagueShowcase(xp: xp, catalog: catalog)
            total
            achievements
            earn
            if claimsOpen {
                NavigationLink { MyClaimsScreen() } label: {
                    BattleCard(padding: Theme.Space.m) { BattleLinkRow(symbol: "tray.full", title: BT.s("claims.title")) }
                }
                .buttonStyle(.plain)
            }
        }
        .padding(Theme.Space.l)
        .sheet(item: $opened) { item in
            AchievementSheet(
                item: item, unlockedAt: xp.achievements.first { $0.code == item.code }?.unlocked_at,
                share: (Self.inviteURL(nick: nick), shareText(item))
            )
        }
    }

    private var total: some View {
        BattleCard(highlighted: true) {
            VStack(alignment: .leading, spacing: Theme.Space.s) {
                HStack {
                    Text(BT.s("xp.total")).font(.subheadline).foregroundStyle(BattleTheme.secondaryText)
                    Spacer()
                    BattlePill(text: catalog.leagueName(xp.league), color: BattleTheme.gold)
                }
                Text(BT.xp(xp.total)).font(.largeTitle.weight(.bold).monospacedDigit())
                ProgressView(value: xp.progress).tint(BattleTheme.gold).accessibilityLabel(BT.s("xp.progress"))
                if let next = xp.next_threshold, let code = xp.next_league {
                    Text(BT.f("xp.toNext", catalog.leagueName(code), BT.number(max(0, next - xp.total))))
                        .font(.footnote).foregroundStyle(BattleTheme.secondaryText)
                } else {
                    Text(BT.s("xp.topLeague.short")).font(.footnote).foregroundStyle(BattleTheme.secondaryText)
                }
                ShareLink(item: Self.inviteURL(nick: nick), message: Text(BT.f("xp.share.league", catalog.leagueName(xp.league)))) {
                    Label(BT.s("xp.share"), systemImage: "square.and.arrow.up").frame(minHeight: 44)
                }
            }
        }
    }

    @ViewBuilder private var achievements: some View {
        let got = Dictionary(xp.achievements.map { ($0.code, $0.unlocked_at) }, uniquingKeysWith: { first, _ in first })
        let sorted = catalog.achievements.filter { got[$0.code] != nil } + catalog.achievements.filter { got[$0.code] == nil }
        if !sorted.isEmpty {
            HStack(alignment: .firstTextBaseline) {
                BattleHeader(key: "xp.achievements")
                Text(BT.f("xp.achievements.count", String(got.count), String(catalog.achievements.count)))
                    .font(.footnote).foregroundStyle(BattleTheme.secondaryText)
            }
            BattleCard(padding: Theme.Space.m) {
                VStack(spacing: Theme.Space.s) {
                    ForEach(sorted) { achievement($0, at: got[$0.code]) }
                }
            }
        }
    }

    /// A row opens the medal up close, where it can be shared.
    private func achievement(_ item: XpAchievement, at: String?) -> some View {
        Button { opened = item } label: {
            HStack(spacing: Theme.Space.m) {
                MedalBody(style: .achievement(item.code, rarity: item.rarity, isUnlocked: at != nil), size: 48)
                VStack(alignment: .leading, spacing: 2) {
                    Text(item.names.text()).font(.callout.weight(.semibold))
                        .foregroundStyle(at == nil ? BattleTheme.secondaryText : .white)
                    Text(at.map { BT.f("xp.unlockedOn", BT.date($0)) } ?? item.descriptions.text())
                        .font(.footnote).foregroundStyle(BattleTheme.secondaryText)
                }
                .multilineTextAlignment(.leading)
                Spacer(minLength: 0)
                Image(systemName: at == nil ? "lock.fill" : "chevron.right")
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(BattleTheme.secondaryText)
                    .accessibilityHidden(true)
            }
            .frame(minHeight: 56)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
        .accessibilityValue(Text(verbatim: at == nil ? BT.s("xp.locked") : ""))
    }

    @ViewBuilder private var earn: some View {
        let known = catalog.rules.filter { BT.has("xp.rule.\($0.code)") }
        let groups = [("xp.earn.auto", known.filter { $0.kind == "earn" }), ("xp.earn.claims", claimsOpen ? known.filter { $0.kind == "claim" } : [])]
            .filter { !$0.1.isEmpty }
        if !groups.isEmpty {
            BattleHeader(key: "xp.earn")
            BattleCard(padding: Theme.Space.m) {
                VStack(alignment: .leading, spacing: Theme.Space.m) {
                    ForEach(groups, id: \.0) { group in
                        Text(BT.s(group.0)).font(.footnote.weight(.semibold)).foregroundStyle(BattleTheme.secondaryText)
                        ForEach(group.1) { rule in
                            HStack(alignment: .top) {
                                Text(BT.put("xp.rule.\(rule.code)", rule.params)).font(.callout)
                                Spacer(minLength: Theme.Space.m)
                                Text(BT.f("xp.plus", BT.number(rule.amount))).font(.callout.weight(.semibold).monospacedDigit())
                                    .foregroundStyle(BattleTheme.gold)
                            }
                            .accessibilityElement(children: .combine)
                        }
                    }
                }
            }
        }
    }

    /// What a friend opens from a shared medal (the site's xpInviteUrl): the
    /// person's page, which counts the invitation; without a nick, the home page.
    static func inviteURL(nick: String?) -> URL {
        guard let nick, !nick.isEmpty else { return AppConfig.siteURL(path: "/") }
        return FriendsRules.inviteURL(nick)
    }

    private func shareText(_ item: XpAchievement) -> String {
        let own = item.share_texts?.text() ?? ""
        return own.isEmpty ? BT.f("xp.share.achievement", item.names.text()) : own
    }
}

#Preview("Опыт") {
    NavigationStack {
        ScrollView { XpView(xp: BattleSamples.xp, catalog: BattleSamples.catalog, claimsOpen: true, nick: "aibek") }
            .battleScreen()
    }
    .environment(Outbox.shared)
    .environment(Reachability.shared)
    .environment(SessionStore.shared)
}

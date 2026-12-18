import SwiftUI

/// «Опыт и награды»: the total, the way to the next league, the leagues, the
/// achievements with «Поделиться» and how experience is earned — the site's
/// /account/xp. The site shows a traveller the total and never the ledger of
/// accruals (only the staff has it), so the app has none either. Discounts
/// and eSIM rewards are the site's: the app sells nothing.
struct XpScreen: View {
    @Environment(SessionStore.self) private var session
    @State private var data: Loadable<(MyXp, XpCatalog)> = .loading
    @State private var claimsOpen = false

    var body: some View {
        ScrollView {
            switch data {
            case .loading:
                BattleLoading()
            case .failed(let text):
                BattleNotice(title: BT.s("xp.failed"), text: text, actionTitle: BT.s("action.retry")) { Task { await load() } }
            case .loaded(let (xp, catalog)):
                XpView(xp: xp, catalog: catalog, claimsOpen: claimsOpen, nick: nil)
            }
        }
        .refreshable { await load() }
        .navigationTitle(BT.s("xp.title"))
        .navigationBarTitleDisplayMode(.inline)
        .battleScreen()
        .task { await load() }
    }

    private func load() async {
        do {
            async let xp = rpc(GetMyXp())
            async let catalog = rpc(GetXpCatalog())
            async let open = BattleFlags.claimsOpen(signedIn: session.isSignedIn)
            guard let mine = try await xp, let all = try await catalog else {
                data = .failed(BT.s("error.generic"))
                return
            }
            data = .loaded((mine, all))
            claimsOpen = await open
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

    var body: some View {
        VStack(alignment: .leading, spacing: Theme.Space.l) {
            total
            BattleHeader(key: "xp.leagues")
            leagues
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
                ShareLink(item: inviteURL, message: Text(BT.f("xp.share.league", catalog.leagueName(xp.league)))) {
                    Label(BT.s("xp.share"), systemImage: "square.and.arrow.up").frame(minHeight: 44)
                }
            }
        }
    }

    private var leagues: some View {
        BattleCard(padding: Theme.Space.m) {
            VStack(spacing: 0) {
                ForEach(catalog.leagues) { league in
                    HStack {
                        Text(league.names.text()).font(.body.weight(league.code == xp.league ? .bold : .regular))
                        if league.code == xp.league { BattlePill(text: BT.s("xp.here")) }
                        Spacer()
                        Text(BT.f("xp.from", BT.number(league.threshold))).font(.callout.monospacedDigit())
                            .foregroundStyle(BattleTheme.secondaryText)
                    }
                    .frame(minHeight: 44)
                    .accessibilityElement(children: .combine)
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
                VStack(alignment: .leading, spacing: Theme.Space.m) {
                    ForEach(sorted) { item in
                        let at = got[item.code]
                        HStack(alignment: .top, spacing: Theme.Space.m) {
                            Image(systemName: at == nil ? "lock.fill" : "rosette")
                                .font(.title2)
                                .frame(width: 36)
                                .foregroundStyle(at == nil ? BattleTheme.secondaryText : rarityColor(item.rarity))
                                .accessibilityHidden(true)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(item.names.text()).font(.callout.weight(.semibold))
                                    .foregroundStyle(at == nil ? BattleTheme.secondaryText : .white)
                                Text(at.map { BT.f("xp.unlockedOn", BT.date($0)) } ?? item.descriptions.text())
                                    .font(.footnote).foregroundStyle(BattleTheme.secondaryText)
                                if at != nil {
                                    ShareLink(item: inviteURL, message: Text(shareText(item))) {
                                        Label(BT.s("xp.share"), systemImage: "square.and.arrow.up").font(.footnote).frame(minHeight: 44)
                                    }
                                    .accessibilityLabel("\(BT.s("xp.share")): \(item.names.text())")
                                }
                            }
                        }
                        .accessibilityElement(children: .contain)
                    }
                }
            }
        }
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

    /// The site's xpInviteUrl: the battle's page (the app does not know the nick).
    private var inviteURL: URL {
        AppConfig.siteURL(path: nick.map { "/u/\($0.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? $0)?ref=1" } ?? "/battle")
    }

    private func shareText(_ item: XpAchievement) -> String {
        let own = item.share_texts?.text() ?? ""
        return own.isEmpty ? BT.f("xp.share.achievement", item.names.text()) : own
    }

    private func rarityColor(_ rarity: String) -> Color {
        switch rarity {
        case "legendary": BattleTheme.gold
        case "epic": Color(red: 0.75, green: 0.6, blue: 1)
        case "rare": BattleTheme.accentSoft
        default: .white
        }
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

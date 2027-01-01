import SwiftUI

/// The «Батл» tab: the season and the days left, one's experience and place,
/// «Отметить поход», the season's race, the live feed and the contest of the
/// moment — the site's /battle (docs/battle.md) as the prototype's artboard
/// «2. Батл» draws it. Dark, like the site's arena.
struct BattleRoot: View {
    @Environment(Navigator.self) private var navigator
    @Environment(SessionStore.self) private var session
    @Environment(SignInGate.self) private var gate
    @Environment(Outbox.self) private var outbox
    @Environment(\.scenePhase) private var scenePhase
    @State private var model = BattleHomeModel()
    @State private var visible = false
    @State private var checkin = false
    @State private var joining = false
    /// A new league since the last look on this phone (XpMotion.swift).
    @State private var leagueUps = 0
    @State private var newLeague: (code: String, name: String)?

    var body: some View {
        let claims = ClaimQueue.waiting(of: session.user?.id.uuidString.lowercased(), in: outbox)
        BattleHomeView(
            model: model,
            signedIn: session.isSignedIn,
            waitingClaims: claims.filter { $0.failedAt == nil }.count,
            refusedClaims: claims.filter { $0.failedAt != nil }.count,
            onCheckin: { gate.require("auth.reason.hike") { checkin = true } },
            onJoin: { gate.require(nil) { joining = true } },
            onSite: { navigator.open(.web(path: $0)) },
            onContest: { navigator.open(.contest(slug: $0)) },
            onReload: { await model.load(signedIn: session.isSignedIn) }
        )
        .overlay { Confetti(trigger: leagueUps, colors: [BattleTheme.gold, BattleTheme.accent, BattleTheme.accentSoft, .white]) }
        .overlay(alignment: .top) {
            if let newLeague {
                LeagueUpBanner(code: newLeague.code, league: newLeague.name)
                    .transition(.move(edge: .top).combined(with: .opacity))
                    .onTapGesture { withAnimation(Motion.spring) { self.newLeague = nil } }
            }
        }
        .sensoryFeedback(.success, trigger: leagueUps)
        .onChange(of: model.xp) { _, _ in checkLeague() }
        .onChange(of: model.catalog) { _, _ in checkLeague() }
        .onChange(of: model.showsExperience) { _, _ in checkLeague() }
        .fullScreenCover(isPresented: $checkin) { CheckinFlow() }
        .sheet(isPresented: $joining) {
            JoinBattleSheet(onNick: { navigator.open(.account(.details)) }) {
                await model.load(signedIn: session.isSignedIn)
            }
        }
        .task(id: session.user?.id) {
            await model.load(signedIn: session.isSignedIn)
            await ClaimSupport.shared.refresh()
        }
        .onAppear { visible = true; poll() }
        .onDisappear { visible = false; poll() }
        .onChange(of: scenePhase) { _, _ in poll() }
        // A claim that reached the server may have changed nothing yet, but a refused one must be seen.
        .onChange(of: outbox.pendingCount(ClaimQueue.kind)) { _, _ in
            Task { await model.load(signedIn: session.isSignedIn) }
        }
    }

    /// Cheers once when the league is higher than the one this phone saw last.
    private func checkLeague() {
        guard model.showsExperience, let account = session.user?.id.uuidString, let xp = model.xp, let catalog = model.catalog else { return }
        guard LeagueUp.check(account: account, current: xp.league, leagues: catalog.leagues), LeagueUp.isNew(xp) else { return }
        leagueUps += 1
        let seen = LeagueUp.seen(xp)
        if !seen.isEmpty { Task { _ = try? await rpc(MarkXpEventsSeen(p_ids: seen)) } }
        withAnimation(Motion.spring) { newLeague = (xp.league, catalog.leagueName(xp.league)) }
        Task {
            try? await Task.sleep(for: .seconds(4))
            withAnimation(.easeOut) { newLeague = nil }
        }
    }

    /// The feed is asked only while the screen is on and the app is in front.
    private func poll() {
        if visible, scenePhase == .active {
            model.startPolling(signedIn: session.isSignedIn)
            Task { await model.load(signedIn: session.isSignedIn, force: false) }
        } else {
            model.stopPolling()
        }
    }
}

/// The screen itself, apart from where its data comes from: previews draw it
/// with sample data.
struct BattleHomeView: View {
    let model: BattleHomeModel
    let signedIn: Bool
    var waitingClaims = 0
    var refusedClaims = 0
    var onCheckin: () -> Void = {}
    var onJoin: () -> Void = {}
    var onSite: (String) -> Void = { _ in }
    var onContest: (String) -> Void = { _ in }
    var onReload: () async -> Void = {}

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Space.l) {
                switch model.battle {
                // A hike is marked without a network too, and it is not waited for.
                case .loading:
                    BattleLoading()
                    checkinCard
                case .failed(let text):
                    BattleNotice(title: BT.s("home.failed"), text: text, actionTitle: BT.s("action.retry")) {
                        Task { await onReload() }
                    }
                    checkinCard
                case .loaded(let battle):
                    seasonLine(battle)
                    myCard(battle)
                    checkinCard
                    if battle.running {
                        race(battle)
                        feedBlock
                    } else {
                        closedCard(battle)
                    }
                }
                contestCard
                links
            }
            .padding(Theme.Space.l)
        }
        .refreshable { await onReload() }
        .navigationTitle(BT.s("home.title"))
        // A large title stays dark over the dark page; the inline one follows the bar.
        .navigationBarTitleDisplayMode(.inline)
        .battleScreen()
    }

    // MARK: - The season

    @ViewBuilder private func seasonLine(_ battle: Battle) -> some View {
        if battle.running, let season = battle.season {
            let days = BattleDates.daysLeft(until: season.ends_at)
            Text([season.names.text(), days.map { BT.f($0 == 0 ? "home.lastDay" : "home.daysLeft", String($0)) }]
                .compactMap { $0 }.joined(separator: " · "))
                .font(.subheadline)
                .foregroundStyle(BattleTheme.secondaryText)
        }
    }

    private func closedCard(_ battle: Battle) -> some View {
        BattleCard {
            VStack(alignment: .leading, spacing: Theme.Space.s) {
                Text(BT.s("home.closed.title")).font(.headline)
                if let next = battle.next {
                    Text(BT.f("home.closed.next", next.names.text(), BT.date(next.starts_at)))
                        .font(.callout).foregroundStyle(BattleTheme.secondaryText)
                } else {
                    Text(BT.s(battle.open ? "home.closed.text" : "home.closed.soon")).font(.callout).foregroundStyle(BattleTheme.secondaryText)
                }
            }
        }
    }

    // MARK: - «Мои очки»

    @ViewBuilder private func myCard(_ battle: Battle) -> some View {
        if !signedIn {
            // No season, nothing to join: the screen says so below.
            if battle.running {
                BattleCard(highlighted: true) {
                    VStack(alignment: .leading, spacing: Theme.Space.m) {
                        Text(BT.s("home.guest.title")).font(.headline)
                        Text(BT.s("home.guest.text")).font(.callout).foregroundStyle(BattleTheme.secondaryText)
                        Button(BT.s("home.guest.cta"), action: onJoin).capsuleButton(.primary).tint(BattleTheme.button)
                    }
                }
            }
        } else if model.showsExperience {
            NavigationLink {
                XpScreen()
            } label: {
                BattleCard(highlighted: true) {
                    VStack(alignment: .leading, spacing: Theme.Space.s) {
                        HStack {
                            Text(BT.s("home.my")).font(.subheadline).foregroundStyle(BattleTheme.secondaryText)
                            Spacer()
                            if let place = battle.standing?.region_place {
                                BattlePill(text: BT.f("home.place", String(place), BattleRegions.short(battle.standing?.region ?? "")), color: BattleTheme.gold)
                            }
                        }
                        if let xp = model.xp {
                            HStack(alignment: .center, spacing: Theme.Space.m) {
                                VStack(alignment: .leading, spacing: Theme.Space.s) {
                                    Text(BT.xp(xp.total))
                                        .font(.largeTitle.weight(.bold).monospacedDigit())
                                        .contentTransition(.numericText(value: Double(xp.total)))
                                        .animation(Motion.spring, value: xp.total)
                                    if let points = battle.standing?.points {
                                        Text(BT.f("home.seasonPoints", BT.number(points))).font(.callout)
                                    }
                                }
                                Spacer(minLength: 0)
                                XpRing(progress: xp.progress)
                            }
                            Text(progressText(xp)).font(.footnote).foregroundStyle(BattleTheme.secondaryText)
                        } else {
                            Text(BT.s("home.my.none")).font(.callout).foregroundStyle(BattleTheme.secondaryText)
                        }
                    }
                }
            }
            .buttonStyle(.plain)
            .accessibilityHint(BT.s("home.my.hint"))

            if battle.running, battle.me?.joined != true {
                BattleCard {
                    VStack(alignment: .leading, spacing: Theme.Space.m) {
                        if let until = battle.me?.banned_until {
                            Text(BT.f("home.banned", BT.date(until))).font(.callout)
                        } else {
                            Text(BT.s("home.join.title")).font(.headline)
                            Text(BT.s("home.join.text")).font(.callout).foregroundStyle(BattleTheme.secondaryText)
                            Button(BT.s("home.join.cta"), action: onJoin).capsuleButton(.primary).tint(BattleTheme.button)
                        }
                    }
                }
            }
        }
    }

    private func progressText(_ xp: MyXp) -> String {
        let league = model.catalog?.leagueName(xp.league) ?? ""
        guard let next = xp.next_threshold, let code = xp.next_league else {
            return BT.f("xp.topLeague", league)
        }
        return BT.f("xp.toNext", model.catalog?.leagueName(code) ?? code, BT.number(max(0, next - xp.total)))
    }

    // MARK: - «Отметить поход»

    @ViewBuilder private var checkinCard: some View {
        if model.claimsOpen || waitingClaims > 0 || refusedClaims > 0 {
            BattleCard {
                VStack(alignment: .leading, spacing: Theme.Space.m) {
                    if model.claimsOpen {
                        Button(action: onCheckin) {
                            HStack(spacing: Theme.Space.m) {
                                Image(systemName: "camera.fill").font(.title2).foregroundStyle(BattleTheme.accentSoft).accessibilityHidden(true)
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(BT.s("home.checkin.title")).font(.headline)
                                    Text(BT.s("home.checkin.text")).font(.footnote).foregroundStyle(BattleTheme.secondaryText)
                                        .multilineTextAlignment(.leading)
                                }
                                Spacer(minLength: 0)
                                Image(systemName: "chevron.right").foregroundStyle(BattleTheme.secondaryText).accessibilityHidden(true)
                            }
                            .frame(minHeight: 44)
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                    }
                    if signedIn {
                        NavigationLink { MyClaimsScreen() } label: {
                            BattleLinkRow(symbol: "tray.full", title: BT.s("claims.title"), value: claimsBadge)
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
        }
    }

    private var claimsBadge: String? {
        if refusedClaims > 0 { return BT.f("home.claims.refused", String(refusedClaims)) }
        if waitingClaims > 0 { return BT.f("home.claims.waiting", String(waitingClaims)) }
        return nil
    }

    // MARK: - «Гонка сезона»

    @ViewBuilder private func race(_ battle: Battle) -> some View {
        let regions = (battle.regions ?? []).sorted { $0.place < $1.place }
        if !regions.isEmpty {
            BattleHeader(key: "home.race")
            BattleCard(padding: Theme.Space.m) {
                let best = max(1, regions.map(\.points).max() ?? 1)
                VStack(spacing: Theme.Space.s) {
                    ForEach(regions) { region in
                        RaceRow(region: region, share: Double(region.points) / Double(best), mine: region.code == battle.me?.region && battle.me?.joined == true)
                    }
                }
            }
        }
        let top = battle.top ?? []
        if !top.isEmpty {
            BattleHeader(key: "home.top")
            BattleCard(padding: Theme.Space.m) {
                VStack(spacing: 0) {
                    ForEach(Array(top.enumerated()), id: \.offset) { _, row in
                        TopRow(row: row, league: model.catalog?.leagueName(row.league))
                    }
                }
            }
        }
    }

    // MARK: - The feed

    @ViewBuilder private var feedBlock: some View {
        let events = model.feed.events ?? []
        let overtakes = model.feed.overtakes ?? []
        if model.feed.open, !(events.isEmpty && overtakes.isEmpty) {
            BattleHeader(key: "home.live")
            BattleCard(padding: Theme.Space.m) {
                VStack(alignment: .leading, spacing: Theme.Space.m) {
                    ForEach(overtakes.prefix(2)) { item in
                        feedRow("arrow.up.right.circle.fill", BT.f("live.overtake", BattleRegions.name(item.region), BattleRegions.name(item.passed), String(item.place)), item.at, BattleTheme.gold)
                    }
                    ForEach(events.prefix(6)) { event in
                        feedRow("bolt.fill", BT.f("live.event", event.nick, BattleRegions.short(event.region), BT.number(event.points)), event.at, BattleTheme.accentSoft)
                    }
                }
            }
        }
    }

    private func feedRow(_ symbol: String, _ text: String, _ at: String, _ color: Color) -> some View {
        HStack(alignment: .top, spacing: Theme.Space.s) {
            Image(systemName: symbol).foregroundStyle(color).accessibilityHidden(true)
            Text(text).font(.callout).frame(maxWidth: .infinity, alignment: .leading)
            Text(BT.ago(at)).font(.caption).foregroundStyle(BattleTheme.secondaryText)
        }
        .accessibilityElement(children: .combine)
    }

    // MARK: - The contest, the rest

    @ViewBuilder private var contestCard: some View {
        if let contest = model.contest {
            Button { onContest(contest.slug) } label: {
                BattleCard(padding: 0) {
                    VStack(alignment: .leading, spacing: 0) {
                        if let cover = contest.cover_url.flatMap(URL.init(string:)) {
                            RemotePhoto(url: cover).frame(maxWidth: .infinity).frame(height: 140).clipped()
                        }
                        VStack(alignment: .leading, spacing: Theme.Space.xs) {
                            Text(BT.f("home.contest.kicker", BT.s("contest.status.\(contest.status)")))
                                .font(.caption.weight(.semibold)).foregroundStyle(BattleTheme.gold)
                            Text(contest.title).font(.headline).multilineTextAlignment(.leading)
                            if let line = ContestDates.line(contest) {
                                Text(line).font(.footnote).foregroundStyle(BattleTheme.secondaryText)
                            }
                        }
                        .padding(Theme.Space.l)
                    }
                    .clipShape(RoundedRectangle(cornerRadius: Theme.Radius.card, style: .continuous))
                }
            }
            .buttonStyle(.plain)
        }
    }

    private var links: some View {
        BattleCard(padding: Theme.Space.m) {
            VStack(spacing: 0) {
                NavigationLink { ContestListScreen() } label: {
                    BattleLinkRow(symbol: "photo.on.rectangle.angled", title: BT.s("contests.title"))
                }
                if signedIn, model.showsExperience {
                    NavigationLink { XpScreen() } label: {
                        BattleLinkRow(symbol: "star.circle", title: BT.s("xp.title"))
                    }
                }
                // The site has no such page while the battle is off.
                if model.battle.value?.open == true {
                    Button { onSite("/battle") } label: {
                        BattleLinkRow(symbol: "map", title: BT.s("home.site"))
                    }
                }
            }
            .buttonStyle(.plain)
        }
    }
}

private struct RaceRow: View {
    let region: BattleRegionScore
    let share: Double
    let mine: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                Text(String(region.place)).font(.subheadline.weight(.bold).monospacedDigit()).frame(minWidth: 22, alignment: .leading)
                    .foregroundStyle(region.place <= 3 ? BattleTheme.gold : BattleTheme.secondaryText)
                Text(region.names.text()).font(.subheadline.weight(mine ? .bold : .regular))
                if mine { BattlePill(text: BT.s("home.mine")) }
                Spacer(minLength: Theme.Space.s)
                Text(BT.number(region.points)).font(.subheadline.monospacedDigit())
            }
            GeometryReader { box in
                Capsule().fill(Color.white.opacity(0.08))
                    .overlay(alignment: .leading) {
                        Capsule().fill(mine ? BattleTheme.gold : BattleTheme.accent)
                            .frame(width: max(4, box.size.width * share))
                    }
            }
            .frame(height: 6)
            .accessibilityHidden(true)
        }
        .padding(.vertical, 4)
        .accessibilityElement(children: .combine)
        .accessibilityLabel(BT.f("home.race.row", String(region.place), region.names.text(), BT.number(region.points)))
    }
}

private struct TopRow: View {
    let row: BattleTopRow
    let league: String?

    var body: some View {
        HStack(spacing: Theme.Space.m) {
            Text(String(row.place)).font(.subheadline.weight(.bold).monospacedDigit()).frame(minWidth: 26, alignment: .leading)
                .foregroundStyle(row.place <= 3 ? BattleTheme.gold : BattleTheme.secondaryText)
            VStack(alignment: .leading, spacing: 0) {
                Text(row.me ? BT.s("home.you") : (row.hidden ? BT.s("home.hidden") : (row.nick ?? "")))
                    .font(.subheadline.weight(row.me ? .bold : .regular))
                Text([BattleRegions.short(row.region), row.city, league].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " · "))
                    .font(.caption).foregroundStyle(BattleTheme.secondaryText)
            }
            Spacer(minLength: Theme.Space.s)
            Text(BT.number(row.points)).font(.subheadline.monospacedDigit())
        }
        .frame(minHeight: 44)
        .padding(.horizontal, Theme.Space.s)
        .background(row.me ? BattleTheme.accent.opacity(0.22) : .clear, in: RoundedRectangle(cornerRadius: Theme.Radius.control, style: .continuous))
        .accessibilityElement(children: .combine)
    }
}

#Preview("Батл") {
    NavigationStack {
        BattleHomeView(model: BattleSamples.home, signedIn: true, waitingClaims: 1)
    }
    .environment(Outbox.shared)
    .environment(Reachability.shared)
    .environment(SessionStore.shared)
}

#Preview("Батл, нет связи") {
    NavigationStack {
        BattleHomeView(model: BattleSamples.offline, signedIn: true)
    }
    .environment(Outbox.shared)
    .environment(Reachability.shared)
    .environment(SessionStore.shared)
}

#Preview("Батл, гость") {
    NavigationStack {
        BattleHomeView(model: BattleSamples.home, signedIn: false)
    }
}

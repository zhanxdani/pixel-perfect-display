import Foundation
import Observation

/// What the tab's first screen shows: the season and the race (get_battle),
/// the live feed (get_battle_feed), one's experience (get_my_xp), the leagues
/// (get_xp_catalog) and the contest of the moment (get_active_contest_banner).
@MainActor
@Observable
final class BattleHomeModel {
    /// The site asks the feed every 45 s and only while the page is visible
    /// (BATTLE_FEED_INTERVAL_MS in src/lib/battleFeed.ts).
    static let feedInterval: Duration = .seconds(45)
    /// The battle itself is fresh for a minute on the site.
    static let battleFreshFor: TimeInterval = 60

    private(set) var battle: Loadable<Battle> = .loading
    private(set) var feed: BattleFeed = .closed
    private(set) var xp: MyXp?
    private(set) var catalog: XpCatalog?
    private(set) var contest: ContestCard?
    private(set) var claimsOpen = false
    /// Experience and leagues are here where the battle is open to this person,
    /// as on the site (docs/xp.md, «Что видит путешественник»): until then it is
    /// counted and not shown.
    var showsExperience: Bool { battle.value?.open == true }
    @ObservationIgnored private var battleAt: Date?
    /// The person `xp` and `claimsOpen` are of; nil inside: a guest, nil: nobody yet.
    @ObservationIgnored private var shownTo: String??
    @ObservationIgnored private var polling: Task<Void, Never>?

    init() {}

    /// For previews: the phone is opened where there is no network.
    init(failed text: String, claimsOpen: Bool) {
        battle = .failed(text)
        self.claimsOpen = claimsOpen
    }

    /// For previews.
    init(battle: Battle, feed: BattleFeed, xp: MyXp?, catalog: XpCatalog?, contest: ContestCard?, claimsOpen: Bool) {
        self.battle = .loaded(battle)
        self.feed = feed
        self.xp = xp
        self.catalog = catalog
        self.contest = contest
        self.claimsOpen = claimsOpen
    }

    /// What the server did not answer stays as it was.
    func load(signedIn: Bool, force: Bool = true) async {
        if !force, let battleAt, Date().timeIntervalSince(battleAt) < Self.battleFreshFor { return }
        let person = PhoneOwner().person
        if shownTo != .some(person) {
            shownTo = .some(person)
            xp = nil
            claimsOpen = ClaimsOpen.kept
        }
        async let battleAnswer: Result<Battle?, Error> = await Result { try await rpc(GetBattle()) }
        async let feedAnswer: BattleFeed? = try? await rpc(GetBattleFeed())
        async let xpAnswer: MyXp? = signedIn ? (try? await rpc(GetMyXp())) : nil
        async let catalogAnswer: XpCatalog? = try? await rpc(GetXpCatalog())
        async let contestAnswer: Result<ContestCard?, Error> = await Result { try await rpc(GetContestBanner(p_lang: AppConfig.language)) }
        async let open = BattleFlags.claimsOpen(signedIn: signedIn)

        let answer = await battleAnswer
        // Another person, or nobody, by the time the server answered: the screen
        // asks again for them (`.task(id:)`), and the widget keeps nothing of this one.
        guard PhoneOwner().person == person else { return }
        switch answer {
        case .success(let found):
            battle = .loaded(found ?? .closed)
            battleAt = Date()
            HomeWidgets.battle(found ?? .closed)
        case .failure(let error):
            if battle.value == nil { battle = .failed(BattleError.text(error)) }
        }
        if let found = await feedAnswer { feed = found }
        let mine = await xpAnswer
        guard PhoneOwner().person == person else { return }
        if let mine { xp = mine }
        if let found = await catalogAnswer {
            catalog = found
            ClaimSupport.shared.use(rules: found.rules)
        }
        // No contest is an answer too, no network is not.
        if case .success(let found) = await contestAnswer { contest = found }
        let claims = await open
        guard PhoneOwner().person == person else { return }
        claimsOpen = ClaimsOpen.keep(claims)
    }

    /// Asks the feed again every 45 s until `stopPolling()`: the screen calls
    /// these as it appears and disappears and as the app leaves the foreground.
    func startPolling(signedIn: Bool) {
        guard polling == nil else { return }
        polling = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(for: Self.feedInterval)
                guard !Task.isCancelled, let self else { return }
                if let found = (try? await rpc(GetBattleFeed())) ?? nil { self.feed = found }
                await self.load(signedIn: signedIn, force: false)
            }
        }
    }

    func stopPolling() {
        polling?.cancel()
        polling = nil
    }
}

extension Result where Failure == Error {
    /// The answer of throwing async work as a value.
    init(_ work: () async throws -> Success) async {
        do { self = .success(try await work()) } catch { self = .failure(error) }
    }
}

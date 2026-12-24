import SwiftUI

/// The way to the next league as a ring that fills when the card appears.
struct XpRing: View {
    /// 0…1, as `MyXp.progress`.
    let progress: Double
    var size: CGFloat = 64

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var shown = 0.0

    var body: some View {
        ZStack {
            Circle().stroke(BattleTheme.stroke, lineWidth: 7)
            Circle()
                .trim(from: 0, to: shown)
                .stroke(BattleTheme.gold, style: StrokeStyle(lineWidth: 7, lineCap: .round))
                .rotationEffect(.degrees(-90))
            Text(verbatim: "\(Int((progress * 100).rounded()))%")
                .font(.caption.weight(.bold).monospacedDigit())
        }
        .frame(width: size, height: size)
        .onAppear {
            if reduceMotion { shown = progress } else {
                withAnimation(.easeOut(duration: 1.1).delay(0.15)) { shown = progress }
            }
        }
        .onChange(of: progress) { _, value in
            withAnimation(reduceMotion ? nil : Motion.spring) { shown = value }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(BT.s("xp.progress"))
        .accessibilityValue(Text(verbatim: "\(Int((progress * 100).rounded()))%"))
    }
}

/// «Новая лига»: the league seen last on this phone, per account, and whether
/// the one now is higher. The first look only remembers it: nothing to cheer.
enum LeagueUp {
    static func key(account: String) -> String { "battle.seenLeague.\(account)" }

    /// The person is not signed in any more (PersonalData).
    static func forget(defaults: UserDefaults = .standard) {
        defaults.removeKeys(startingWith: "battle.seenLeague.")
    }

    static func isPromotion(seen: String?, current: String, leagues: [XpLeague]) -> Bool {
        guard let seen, seen != current,
              let before = leagues.first(where: { $0.code == seen })?.threshold,
              let now = leagues.first(where: { $0.code == current })?.threshold
        else { return false }
        return now > before
    }

    /// Whether nobody has cheered this league yet: the site marks its events as
    /// seen when it has (mark_xp_events_seen). Without events in the answer the
    /// league alone decides.
    static func isNew(_ xp: MyXp) -> Bool {
        xp.unseen_events.map { events in events.contains { $0.kind == "league_up" } } ?? true
    }

    /// The events this congratulation is about. An achievement is not one: the site says it.
    static func seen(_ xp: MyXp) -> [Int] {
        (xp.unseen_events ?? []).filter { $0.kind == "league_up" || $0.kind == "league_down" }.map(\.id)
    }

    /// Remembers `current` and answers whether it is a promotion.
    static func check(account: String, current: String, leagues: [XpLeague], defaults: UserDefaults = .standard) -> Bool {
        let key = key(account: account)
        let promoted = isPromotion(seen: defaults.string(forKey: key), current: current, leagues: leagues)
        // Without the catalog a league cannot be compared: keep the old one till then.
        if !leagues.isEmpty { defaults.set(current, forKey: key) }
        return promoted
    }
}

/// The banner over the confetti: the new league's medal and name, for a few seconds.
struct LeagueUpBanner: View {
    let code: String
    let league: String

    var body: some View {
        HStack(spacing: Theme.Space.m) {
            Medal(style: .league(code), size: 64, spinsIn: true)
            VStack(alignment: .leading, spacing: 2) {
                Text(BT.s("xp.leagueUp.title")).font(.subheadline).foregroundStyle(BattleTheme.secondaryText)
                Text(verbatim: league).font(.headline)
            }
            Spacer(minLength: 0)
        }
        .foregroundStyle(.white)
        .padding(Theme.Space.l)
        .background(BattleTheme.background.opacity(0.92), in: RoundedRectangle(cornerRadius: 20, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 20, style: .continuous).stroke(BattleTheme.gold.opacity(0.6), lineWidth: 1))
        .padding(.horizontal, Theme.Space.l)
        .accessibilityElement(children: .combine)
    }
}

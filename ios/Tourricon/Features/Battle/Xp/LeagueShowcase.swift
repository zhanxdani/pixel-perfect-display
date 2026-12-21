import SwiftUI

/// The big medal at the top of «Опыт и награды» and the leagues under it: a
/// tap on a league shows its medal.
struct LeagueShowcase: View {
    let xp: MyXp
    let catalog: XpCatalog

    @State private var chosen: String?

    private var shown: XpLeague? {
        catalog.leagues.first { $0.code == chosen ?? xp.league } ?? catalog.leagues.first
    }

    var body: some View {
        VStack(spacing: Theme.Space.m) {
            if let league = shown {
                Medal(style: .league(league.code), size: 210, back: league.names.text(), spinsIn: true)
                    .id(league.code)
                    .transition(.scale(scale: 0.85).combined(with: .opacity))
                    .padding(.vertical, Theme.Space.m)
                VStack(spacing: 4) {
                    Text(league.names.text()).font(.title.weight(.bold)).multilineTextAlignment(.center)
                    if league.code == xp.league {
                        BattlePill(text: BT.s("xp.here"))
                    } else {
                        Text(BT.f("xp.from", BT.number(league.threshold)))
                            .font(.callout.monospacedDigit()).foregroundStyle(BattleTheme.secondaryText)
                    }
                }
                .accessibilityElement(children: .combine)
            }
            ScrollViewReader { reader in
                ScrollView(.horizontal) {
                    HStack(alignment: .top, spacing: Theme.Space.xs) {
                        ForEach(catalog.leagues) { choice($0) }
                    }
                }
                .scrollIndicators(.hidden)
                .onAppear { reader.scrollTo(xp.league, anchor: .center) }
            }
        }
        .frame(maxWidth: .infinity)
        .sensoryFeedback(.selection, trigger: chosen)
    }

    private func choice(_ league: XpLeague) -> some View {
        let isChosen = league.code == shown?.code
        return Button {
            withAnimation(Motion.spring) { chosen = league.code }
        } label: {
            VStack(spacing: 6) {
                MedalBody(style: .league(league.code), size: 40)
                Text(league.names.text())
                    .font(.caption.weight(.semibold))
                    .multilineTextAlignment(.center)
                    .lineLimit(2)
                    .foregroundStyle(isChosen ? .white : BattleTheme.secondaryText)
            }
            .frame(width: 84)
            .frame(minHeight: 76, alignment: .top)
            .padding(.vertical, Theme.Space.s)
            .background(isChosen ? BattleTheme.card : .clear, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .id(league.code)
        .accessibilityLabel(Text(verbatim: "\(league.names.text()), \(BT.f("xp.from", BT.number(league.threshold)))"))
        .accessibilityAddTraits(isChosen ? .isSelected : [])
    }
}

/// An achievement up close: its medal to turn, what it is for and when it was
/// earned.
struct AchievementSheet: View {
    let item: XpAchievement
    /// Nil: not earned yet.
    let unlockedAt: String?
    let share: (url: URL, text: String)

    var body: some View {
        ScrollView {
            VStack(spacing: Theme.Space.l) {
                Medal(
                    style: .achievement(item.code, rarity: item.rarity, isUnlocked: unlockedAt != nil),
                    size: 200, back: unlockedAt.map { BT.date($0) } ?? "", spinsIn: unlockedAt != nil
                )
                .padding(.vertical, Theme.Space.m)
                Text(item.names.text()).font(.title2.weight(.bold)).accessibilityAddTraits(.isHeader)
                Text(item.descriptions.text()).font(.body).foregroundStyle(BattleTheme.secondaryText)
                if let unlockedAt {
                    Text(BT.f("xp.unlockedOn", BT.date(unlockedAt))).font(.footnote).foregroundStyle(BattleTheme.secondaryText)
                    ShareLink(item: share.url, message: Text(share.text)) {
                        Label(BT.s("xp.share"), systemImage: "square.and.arrow.up").frame(minHeight: 44)
                    }
                } else {
                    Label(BT.s("xp.locked"), systemImage: "lock.fill").font(.footnote).foregroundStyle(BattleTheme.secondaryText)
                }
            }
            .multilineTextAlignment(.center)
            .frame(maxWidth: .infinity)
            .padding(Theme.Space.xl)
        }
        .battleScreen()
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
    }
}

import SwiftUI

/// «Паспорт путешественника» (docs/ios-passport.md): the map of Kyrgyzstan
/// painted where one has been, or by the season's race, and the stamps of the
/// places, a page for each region. Opened from «Профиль».
struct PassportScreen: View {
    @Environment(Navigator.self) private var navigator
    @Environment(SessionStore.self) private var session
    @State private var model = PassportModel()
    @State private var mode = Mode.mine
    @State private var selected: String?

    enum Mode: String, CaseIterable, Identifiable {
        case mine, season
        var id: String { rawValue }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Space.xl) {
                if let passport = model.passport {
                    summary(passport)
                    map(passport)
                    if passport.stamps.isEmpty {
                        empty
                    } else {
                        ForEach(pages(passport)) { page in
                            PassportPageView(page: page, highlighted: page.region == selected)
                        }
                    }
                } else if model.failed {
                    ErrorState(
                        title: "failed.title", message: "failed.text", table: PassportText.table
                    ) { Task { await reload() } }
                } else {
                    LoadingState().frame(minHeight: 240)
                }
            }
            .padding(Theme.Space.l)
        }
        .background(Theme.background.ignoresSafeArea())
        .navigationTitle(Text("title", tableName: PassportText.table))
        .navigationBarTitleDisplayMode(.inline)
        .task(id: session.user?.id) { await reload() }
        .refreshable { await reload() }
        .onChange(of: mode) { _, mode in
            if mode == .season, model.season == nil { Task { await model.loadSeason() } }
        }
    }

    private func reload() async {
        guard let account = session.user?.id.uuidString.lowercased() else { return }
        await model.load(account: account)
        if mode == .season { await model.loadSeason() }
    }

    /// A region tapped on the map comes first.
    private func pages(_ passport: Passport) -> [PassportPage] {
        let pages = passport.pages
        guard let selected, let index = pages.firstIndex(where: { $0.region == selected }) else { return pages }
        var sorted = pages
        sorted.insert(sorted.remove(at: index), at: 0)
        return sorted
    }

    // MARK: - The head

    private func summary(_ passport: Passport) -> some View {
        let regions = passport.regions.count
        return HStack(spacing: Theme.Space.l) {
            number(passport.stamps.count, "summary.stamps")
            Divider().frame(height: 40)
            number(regions, "summary.regions", of: BattleRegions.codes.count)
            Spacer(minLength: 0)
        }
        .padding(Theme.Space.l)
        .background(Theme.surface, in: RoundedRectangle(cornerRadius: Theme.Radius.card, style: .continuous))
    }

    private func number(_ value: Int, _ key: String, of total: Int? = nil) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(verbatim: total.map { "\(value)/\($0)" } ?? "\(value)")
                .font(.title.weight(.bold).monospacedDigit())
                .contentTransition(.numericText(value: Double(value)))
            Text(verbatim: PassportText.string(key)).font(.footnote).foregroundStyle(.secondary)
        }
        .accessibilityElement(children: .combine)
    }

    // MARK: - The map

    private func map(_ passport: Passport) -> some View {
        VStack(alignment: .leading, spacing: Theme.Space.m) {
            Picker(selection: $mode) {
                ForEach(Mode.allCases) { mode in
                    Text(verbatim: PassportText.string("mode.\(mode.rawValue)")).tag(mode)
                }
            } label: {
                Text("mode", tableName: PassportText.table)
            }
            .pickerStyle(.segmented)

            KyrgyzstanMap(
                fill: { mode == .mine ? mineFill(passport, $0) : seasonFill($0) },
                outlined: mode == .season ? model.season?.me?.region : nil,
                selected: selected,
                onTap: { code in
                    withAnimation(Motion.spring) { selected = selected == code ? nil : code }
                }
            )
            .animation(.easeInOut(duration: 0.35), value: mode)

            caption(passport)
                .font(.footnote)
                .foregroundStyle(.secondary)
        }
        .padding(Theme.Space.l)
        .background(Theme.surface, in: RoundedRectangle(cornerRadius: Theme.Radius.card, style: .continuous))
    }

    /// Where one has been: the more stamps, the deeper the colour.
    private func mineFill(_ passport: Passport, _ code: String) -> Color {
        let count = passport.count(in: code)
        guard count > 0 else { return Color(.tertiarySystemFill) }
        return Color.accentColor.opacity(min(0.95, 0.4 + 0.15 * Double(count)))
    }

    /// The season: the leaders gold, silver and bronze, the rest by their place.
    /// With no season get_battle still lists the regions in order, all at zero:
    /// those places mean nothing, and the map stays grey.
    private func seasonFill(_ code: String) -> Color {
        guard model.season?.season != nil,
              let score = model.season?.regions?.first(where: { $0.code == code }) else {
            return Color(.tertiarySystemFill)
        }
        switch score.place {
        case 1: return Color(red: 0.91, green: 0.77, blue: 0.42)
        case 2: return Color(red: 0.75, green: 0.78, blue: 0.82)
        case 3: return Color(red: 0.80, green: 0.55, blue: 0.36)
        default:
            let rest = Double(max(1, (model.season?.regions?.count ?? 9) - 3))
            return Color.accentColor.opacity(0.65 - 0.4 * Double(score.place - 4) / rest)
        }
    }

    @ViewBuilder private func caption(_ passport: Passport) -> some View {
        if let selected {
            let count = passport.count(in: selected)
            Text(verbatim: PassportText.string("map.region", [
                "region": BattleRegions.name(selected), "stamps": String(count),
            ]))
        } else if mode == .mine {
            Text(verbatim: PassportText.string("map.mine"))
        } else if model.season?.season != nil, let me = model.season?.me, me.joined, let region = me.region,
                  // The region's own place; me.region_place is the person's place inside it.
                  let place = model.season?.regions?.first(where: { $0.code == region })?.place {
            Text(verbatim: PassportText.string("map.season.mine", [
                "region": BattleRegions.name(region), "place": String(place),
            ]))
        } else if model.season?.season?.status == "finished" {
            // The season is over: the battle shows its final standings.
            Text(verbatim: PassportText.string("map.season.last"))
        } else if model.season?.open == true, model.season?.season != nil {
            Text(verbatim: PassportText.string("map.season"))
        } else if model.season != nil {
            Text(verbatim: PassportText.string("map.season.closed"))
        }
    }

    // MARK: - Nothing yet

    private var empty: some View {
        VStack(alignment: .leading, spacing: Theme.Space.m) {
            Text("empty.title", tableName: PassportText.table).font(.headline)
            Text("empty.text", tableName: PassportText.table).font(.subheadline).foregroundStyle(.secondary)
            Button { navigator.show(.tours) } label: { Text("empty.action", tableName: PassportText.table) }
                .capsuleButton(.primary)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(Theme.Space.l)
        .background(Theme.surface, in: RoundedRectangle(cornerRadius: Theme.Radius.card, style: .continuous))
    }
}

/// A page: the region's name and its stamps, pressed in one after another.
private struct PassportPageView: View {
    let page: PassportPage
    var highlighted = false

    private let columns = [GridItem(.adaptive(minimum: 100), spacing: Theme.Space.m)]

    var body: some View {
        VStack(alignment: .leading, spacing: Theme.Space.m) {
            Text(verbatim: page.region.map { BattleRegions.name($0) } ?? PassportText.string("other"))
                .font(.headline)
                .foregroundStyle(highlighted ? Color.accentColor : Color.primary)
            LazyVGrid(columns: columns, spacing: Theme.Space.l) {
                ForEach(Array(page.stamps.enumerated()), id: \.element.id) { index, stamp in
                    StampView(stamp: stamp, order: index)
                }
            }
        }
    }
}

/// One stamp: a round ink mark, a little askew, with the place under it.
struct StampView: View {
    let stamp: PassportStamp
    var order = 0

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var pressed = false

    /// The same tilt for the same place every time.
    private var tilt: Double {
        let sum = stamp.key.unicodeScalars.reduce(0) { ($0 &* 31 &+ Int($1.value)) & 0xFFFF }
        return Double(sum % 17) - 8
    }

    var body: some View {
        VStack(spacing: Theme.Space.s) {
            ZStack {
                Circle().stroke(Color.accentColor, lineWidth: 2.5)
                Circle().inset(by: 6).stroke(Color.accentColor, style: StrokeStyle(lineWidth: 1, dash: [3, 3]))
                VStack(spacing: 2) {
                    Image(systemName: stamp.symbol).font(.title3)
                    Text(verbatim: PassportDates.year(stamp.first_at)).font(.caption2.weight(.bold).monospacedDigit())
                }
                .foregroundStyle(Color.accentColor)
            }
            .frame(width: 76, height: 76)
            .rotationEffect(.degrees(tilt))
            .scaleEffect(pressed ? 1 : 1.35)
            .opacity(pressed ? 1 : 0)
            Text(verbatim: stamp.name)
                .font(.footnote.weight(.semibold))
                .multilineTextAlignment(.center)
                .lineLimit(2)
            Text(verbatim: PassportDates.day(stamp.first_at))
                .font(.caption2)
                .foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(verbatim: PassportText.string("stamp.label", [
            "place": stamp.name, "day": PassportDates.day(stamp.first_at), "visits": String(stamp.visits),
        ])))
        .onAppear {
            if reduceMotion { pressed = true } else {
                withAnimation(.spring(response: 0.35, dampingFraction: 0.55).delay(0.06 * Double(min(order, 8)))) {
                    pressed = true
                }
            }
        }
    }
}

/// The words of the passport (Passport.strings), with `{name}` blanks.
enum PassportText {
    static let table = "Passport"

    static func string(_ key: String) -> String {
        Bundle.main.localizedString(forKey: key, value: nil, table: table)
    }

    static func string(_ key: String, _ values: [String: String]) -> String {
        values.reduce(string(key)) { $0.replacingOccurrences(of: "{\($1.key)}", with: $1.value) }
    }
}

/// «10 июля 2026» and «2026» from "2026-07-10".
enum PassportDates {
    static func day(_ text: String) -> String {
        guard let date = HikeDates.start(of: text) else { return text }
        let formatter = DateFormatter()
        formatter.locale = HikeText.locale
        formatter.timeZone = HikeDates.bishkek
        formatter.setLocalizedDateFormatFromTemplate("dMMMMyyyy")
        return formatter.string(from: date)
    }

    static func year(_ text: String) -> String { String(text.prefix(4)) }
}

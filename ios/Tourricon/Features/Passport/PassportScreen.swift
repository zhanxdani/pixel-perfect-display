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
    @State private var trips = TripsModel()
    @State private var profile = ProfileModel.shared
    @State private var story: Trip?
    @State private var review: YearReview?
    @State private var showsAllTrips = false

    enum Mode: String, CaseIterable, Identifiable {
        case mine, season
        var id: String { rawValue }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Space.xl) {
                if let passport = model.passport {
                    yearBanner(passport)
                    summary(passport)
                    map(passport)
                    stories
                    if passport.stamps.isEmpty {
                        empty
                    } else {
                        ForEach(pages(passport)) { page in
                            PassportPageView(
                                page: page, highlighted: selected != nil && page.region == selected, fresh: model.fresh,
                                onStruck: { key in
                                    if let account { model.struck(key, account: account) }
                                }
                            )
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
        .sheet(item: $story) { trip in
            TripStorySheet(trip: trip, passport: model.passport ?? .empty)
        }
        .fullScreenCover(item: $review) { review in
            YearReviewScreen(review: review, name: profile.profile?.first_name.flatMap { $0.isEmpty ? nil : $0 }) {
                self.review = nil
                navigator.showTourMap()
            }
        }
        .onChange(of: mode) { _, mode in
            if mode == .season, model.season == nil { Task { await model.loadSeason() } }
        }
    }

    private var account: String? { session.user?.id.uuidString.lowercased() }

    private func reload() async {
        guard let account else { return }
        await model.load(account: account)
        if let passport = model.passport {
            async let name: Void = profile.load(userID: account)
            await trips.load(account: account, passport: passport)
            await name
        }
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

    // MARK: - The year and the trips

    @ViewBuilder private func yearBanner(_ passport: Passport) -> some View {
        if let year = YearReview.year(), let review = YearReview(year: year, trips: trips.trips, passport: passport) {
            Button { self.review = review } label: {
                VStack(alignment: .leading, spacing: 4) {
                    Text(verbatim: StoryText.string("year.banner", ["year": String(year)])).font(.title2.weight(.heavy))
                    Text(verbatim: StoryText.string("year.banner.text")).font(.subheadline.weight(.medium))
                }
                .foregroundStyle(.white)
                .shadow(color: .black.opacity(0.4), radius: 6)
                .frame(maxWidth: .infinity, minHeight: 130, alignment: .topLeading)
                .padding(Theme.Space.l)
                .background {
                    MountainScene(moment: MountainMoment(hour: 18.6, isWinter: true))
                        .overlay { LinearGradient(colors: [.black.opacity(0.5), .clear], startPoint: .top, endPoint: .bottom) }
                }
                .clipShape(RoundedRectangle(cornerRadius: Theme.Radius.card, style: .continuous))
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
        }
    }

    private static let firstTrips = 3

    @ViewBuilder private var stories: some View {
        if !trips.trips.isEmpty {
            let shown = showsAllTrips ? trips.trips : Array(trips.trips.prefix(Self.firstTrips))
            VStack(alignment: .leading, spacing: Theme.Space.s) {
                Text(verbatim: StoryText.string("trips")).font(.headline).accessibilityAddTraits(.isHeader)
                RowGroup {
                    ForEach(shown) { trip in
                        if trip.id != shown.first?.id { Divider() }
                        Button { story = trip } label: { TripRow(trip: trip) }.buttonStyle(.plain)
                    }
                    if trips.trips.count > shown.count {
                        Divider()
                        Button { withAnimation(Motion.spring) { showsAllTrips = true } } label: {
                            Text(verbatim: StoryText.string("trips.all")).frame(maxWidth: .infinity, minHeight: 48)
                        }
                    }
                }
            }
        }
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

/// A trip in the list: its stamp, name and dates.
private struct TripRow: View {
    let trip: Trip

    var body: some View {
        HStack(spacing: Theme.Space.m) {
            StampMark(stamp: trip.stamp, size: 46)
                .background(PassportPaper.paper, in: Circle())
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text(verbatim: trip.title).font(.body.weight(.medium)).lineLimit(2).multilineTextAlignment(.leading)
                Text(verbatim: trip.dates).font(.footnote).foregroundStyle(.secondary)
            }
            Spacer(minLength: 0)
            Image(systemName: "square.and.arrow.up").foregroundStyle(Color.accentColor).accessibilityHidden(true)
        }
        .padding(.vertical, Theme.Space.s)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isButton)
    }
}

/// A page of paper: the region's name and its stamps. A stamp not seen yet is
/// struck when the page comes into view, and the paper jumps under it.
private struct PassportPageView: View {
    let page: PassportPage
    var highlighted = false
    let fresh: Set<String>
    let onStruck: (String) -> Void

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var blows = 0

    private let columns = [GridItem(.adaptive(minimum: 124), spacing: Theme.Space.s)]

    var body: some View {
        VStack(alignment: .leading, spacing: Theme.Space.l) {
            Text(verbatim: page.region.map { BattleRegions.name($0) } ?? PassportText.string("other"))
                .font(.headline)
                .foregroundStyle(highlighted ? PassportPaper.accent : PassportPaper.ink)
                .accessibilityAddTraits(.isHeader)
            LazyVGrid(columns: columns, spacing: Theme.Space.l) {
                ForEach(page.stamps) { stamp in
                    StampView(stamp: stamp, isNew: fresh.contains(stamp.key)) {
                        blows += 1
                        onStruck(stamp.key)
                    }
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(Theme.Space.l)
        .background(PassportPaper())
        .paperJump(trigger: blows, isOff: reduceMotion)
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

    /// «10.07.26», as a rubber stamp has it.
    static func short(_ text: String) -> String {
        let parts = text.prefix(10).split(separator: "-")
        guard parts.count == 3 else { return text }
        return "\(parts[2]).\(parts[1]).\(parts[0].suffix(2))"
    }
}

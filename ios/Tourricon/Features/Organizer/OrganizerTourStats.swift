import Charts
import Observation
import SwiftUI

/// «Статистика тура» (docs/funnel.md, «Аналитика тура для организатора»): one
/// own tour over 7, 30 or 90 days — the numbers, what to improve and two
/// charts by day. Behind the switch organizer_analytics.
@MainActor
@Observable
final class TourStatsModel {
    enum State: Equatable {
        case loading
        case ready(TourStatsRow)
        case notFound
        case failed(String)
    }

    let tourID: String
    private(set) var state: State = .loading
    private(set) var from = ""
    private(set) var to = ""
    /// nil — still loading; `dailyFailed` — could not be read.
    private(set) var daily: [TourStatsDay]?
    private(set) var dailyFailed = false
    var days = TourStatsRules.defaultPeriod
    @ObservationIgnored private let isSample: Bool

    init(tourID: String, sample: (row: TourStatsRow, daily: [TourStatsDay])? = nil) {
        self.tourID = tourID
        isSample = sample != nil
        if let sample {
            state = .ready(sample.row)
            daily = sample.daily
            from = sample.daily.first?.day ?? ""
            to = sample.daily.last?.day ?? ""
        }
    }

    func load() async {
        guard !isSample else { return }
        let period = days
        daily = nil
        dailyFailed = false
        async let byDay = Self.readDaily(tourID: tourID, days: period)
        do {
            let stats = try await rpc(MyTourStats(p_days: period))
            guard period == days else { return }
            from = stats.from
            to = stats.to
            if let row = stats.tours.first(where: { $0.tour_id == tourID }) {
                state = .ready(row)
            } else {
                state = .notFound
            }
        } catch {
            guard period == days else { return }
            state = .failed(OrgText.error(error, .tour))
        }
        let answer = await byDay
        guard period == days else { return }
        daily = answer
        dailyFailed = answer == nil
    }

    /// The days of the period; nil when they could not be read. The function
    /// answers null for a tour without events.
    private nonisolated static func readDaily(tourID: String, days: Int) async -> [TourStatsDay]? {
        do {
            return try await rpc(MyTourStatsDaily(p_tour_id: tourID, p_days: days)) ?? []
        } catch {
            return nil
        }
    }
}

struct OrganizerTourStatsScreen: View {
    let organizer: OrganizerProfile
    @State private var model: TourStatsModel
    @Environment(Navigator.self) private var navigator

    private let isPreview: Bool
    private var isOn: Bool { isPreview || OrganizerCabinet.shared.isOn("organizer_analytics") }

    init(organizer: OrganizerProfile, tourID: String, model: TourStatsModel? = nil) {
        self.organizer = organizer
        isPreview = model != nil
        _model = State(initialValue: model ?? TourStatsModel(tourID: tourID))
    }

    var body: some View {
        Group {
            if !isOn {
                EmptyState(title: "stats.unavailable", symbol: "chart.bar", table: OrgText.table)
            } else {
                switch model.state {
                case .loading:
                    LoadingState()
                case .notFound:
                    EmptyState(title: "stats.notFound", symbol: "chart.bar", table: OrgText.table)
                case .failed(let text):
                    OrganizerFailure(text: text) { Task { await model.load() } }
                case .ready(let row):
                    content(row)
                }
            }
        }
        .background(Theme.background)
        .navigationTitle(Text("stats.title", tableName: OrgText.table))
        .navigationBarTitleDisplayMode(.inline)
        .task(id: model.days) { if isOn { await model.load() } }
        .refreshable { if isOn { await model.load() } }
    }

    private func content(_ row: TourStatsRow) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Space.l) {
                VStack(alignment: .leading, spacing: Theme.Space.s) {
                    Text(verbatim: row.title).font(.title2.weight(.bold)).accessibilityAddTraits(.isHeader)
                    Text("stats.lead", tableName: OrgText.table).font(.callout).foregroundStyle(.secondary)
                    if row.status == "published", !row.slug.isEmpty {
                        Button {
                            navigator.open(.tour(slug: row.slug))
                        } label: {
                            Text("stats.openTour", tableName: OrgText.table)
                        }
                        .capsuleButton(.secondary)
                    }
                }
                period
                StatsNumbers(row: row)
                StatsHints(row: row, days: model.days)
                StatsCharts(daily: model.daily, failed: model.dailyFailed) { Task { await model.load() } }
                Text("stats.notes", tableName: OrgText.table).font(.footnote).foregroundStyle(.secondary)
            }
            .padding(Theme.Space.l)
        }
    }

    private var period: some View {
        VStack(alignment: .leading, spacing: Theme.Space.s) {
            Picker(selection: $model.days) {
                ForEach(TourStatsRules.periods, id: \.self) { days in
                    Text(verbatim: OrgText.f("stats.days", String(days))).tag(days)
                }
            } label: {
                Text("stats.period", tableName: OrgText.table)
            }
            .pickerStyle(.segmented)
            if !model.from.isEmpty, !model.to.isEmpty {
                Text(verbatim: OrgText.f(
                    "stats.range", OrgText.day(model.from, weekday: false), OrgText.day(model.to, weekday: false)
                ))
                .font(.footnote)
                .foregroundStyle(.secondary)
            }
        }
    }
}

enum StatsText {
    static func number(_ value: Int) -> String {
        value.formatted(.number.locale(OrgText.locale))
    }

    static func decimal(_ value: Double) -> String {
        value.formatted(.number.precision(.fractionLength(0...1)).locale(OrgText.locale))
    }

    /// «45 мин», «3 ч 20 мин», «1 д 4 ч».
    static func wait(minutes: Double) -> String {
        let parts = WaitParts.of(minutes: minutes)
        var words: [String] = []
        if parts.days > 0 { words.append(OrgText.f("wait.days", String(parts.days))) }
        if parts.hours > 0 { words.append(OrgText.f("wait.hours", String(parts.hours))) }
        if parts.minutes > 0 || words.isEmpty { words.append(OrgText.f("wait.minutes", String(parts.minutes))) }
        return words.joined(separator: " ")
    }
}

// MARK: - The numbers

private struct StatsNumbers: View {
    let row: TourStatsRow

    private var columns: [GridItem] {
        [GridItem(.adaptive(minimum: 150), spacing: Theme.Space.m, alignment: .top)]
    }

    var body: some View {
        LazyVGrid(columns: columns, alignment: .leading, spacing: Theme.Space.m) {
            tile("stats.kpi.views", StatsText.number(row.views))
            tile("stats.kpi.clicks", StatsText.number(row.clicks))
            tile("stats.kpi.whatsapp", StatsText.number(row.whatsapp))
            tile(
                "stats.kpi.likes", StatsText.number(row.likes),
                note: OrgText.f("stats.kpi.likesTotal", StatsText.number(row.likes_total))
            )
            tile("stats.kpi.bookings", StatsText.number(row.bookings))
            tile("stats.kpi.accepted", StatsText.number(row.accepted))
            tile(
                "stats.kpi.conversion",
                row.conversion.map(StatsText.decimal) ?? OrgText.s("stats.kpi.none"),
                note: row.peer_conversion.map { OrgText.f("stats.kpi.peer", StatsText.decimal($0)) }
                    ?? OrgText.s("stats.kpi.peerNone")
            )
            tile(
                "stats.kpi.response",
                row.response_minutes.map { StatsText.wait(minutes: $0) } ?? OrgText.s("stats.kpi.none"),
                note: row.bookings > 0
                    ? OrgText.f("stats.kpi.answered", String(row.answered), String(row.bookings))
                    : nil
            )
        }
    }

    private func tile(_ label: String, _ value: String, note: String? = nil) -> some View {
        GlassCard(padding: Theme.Space.m) {
            VStack(alignment: .leading, spacing: Theme.Space.xs) {
                Text(verbatim: OrgText.s(label)).font(.footnote).foregroundStyle(.secondary)
                Text(verbatim: value).font(.title2.weight(.bold)).monospacedDigit()
                if let note { Text(verbatim: note).font(.caption).foregroundStyle(.secondary) }
            }
            .frame(maxWidth: .infinity, minHeight: 72, alignment: .topLeading)
        }
        .accessibilityElement(children: .combine)
    }
}

// MARK: - What to improve

private struct StatsHints: View {
    let row: TourStatsRow
    let days: Int

    var body: some View {
        let hints = TourStatsRules.hints(row, days: days)
        GlassCard {
            VStack(alignment: .leading, spacing: Theme.Space.s) {
                Text("stats.hintsTitle", tableName: OrgText.table)
                    .font(.title3.weight(.bold))
                    .accessibilityAddTraits(.isHeader)
                if hints.isEmpty {
                    Text("stats.noHints", tableName: OrgText.table).font(.callout).foregroundStyle(.secondary)
                } else {
                    ForEach(hints, id: \.self) { hint in
                        Label {
                            Text(verbatim: text(hint)).font(.callout)
                        } icon: {
                            Image(systemName: "lightbulb").foregroundStyle(Color.accentColor)
                        }
                    }
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private func text(_ hint: TourStatsHint) -> String {
        guard hint == .low_conversion else { return OrgText.s("stats.hint.\(hint.rawValue)") }
        return OrgText.f(
            "stats.hint.low_conversion",
            row.conversion.map(StatsText.decimal) ?? "",
            row.peer_conversion.map(StatsText.decimal) ?? ""
        )
    }
}

// MARK: - By day

private struct StatsCharts: View {
    let daily: [TourStatsDay]?
    let failed: Bool
    var retry: () -> Void

    private struct Point: Identifiable {
        let date: Date
        let series: String
        let value: Int
        var id: String { "\(series)-\(date.timeIntervalSince1970)" }
    }

    private func points(_ days: [TourStatsDay], _ series: [(String, KeyPath<TourStatsDay, Int>)]) -> [Point] {
        days.flatMap { day -> [Point] in
            guard let date = DepartureRules.date(day.day) else { return [] }
            return series.map { Point(date: date, series: OrgText.s($0.0), value: day[keyPath: $0.1]) }
        }
    }

    var body: some View {
        if failed {
            GlassCard {
                VStack(alignment: .leading, spacing: Theme.Space.s) {
                    Text("state.failed.title", tableName: OrgText.table).font(.callout)
                    Button(action: retry) { Text("state.retry") }.capsuleButton(.secondary)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        } else if let daily {
            chart(
                "stats.charts.traffic",
                points(daily, [
                    ("stats.kpi.views", \.views), ("stats.kpi.clicks", \.clicks), ("stats.kpi.whatsapp", \.whatsapp),
                ])
            )
            chart(
                "stats.charts.bookings",
                points(daily, [("stats.kpi.bookings", \.bookings), ("stats.kpi.accepted", \.accepted)])
            )
        } else {
            GlassCard { ProgressView().frame(maxWidth: .infinity, minHeight: 120) }
        }
    }

    private func chart(_ title: String, _ points: [Point]) -> some View {
        GlassCard {
            VStack(alignment: .leading, spacing: Theme.Space.m) {
                Text(verbatim: OrgText.s(title)).font(.headline).accessibilityAddTraits(.isHeader)
                Chart(points) { point in
                    LineMark(
                        x: .value("day", point.date, unit: .day),
                        y: .value("value", point.value)
                    )
                    .foregroundStyle(by: .value("series", point.series))
                    .interpolationMethod(.monotone)
                }
                .chartXAxis {
                    AxisMarks(values: .automatic(desiredCount: 4)) { _ in
                        AxisGridLine()
                        AxisValueLabel(format: Date.FormatStyle(
                            locale: OrgText.locale, timeZone: DepartureRules.calendar.timeZone
                        ).day().month(.abbreviated))
                    }
                }
                .chartYAxis { AxisMarks(position: .leading) }
                .chartLegend(position: .bottom, alignment: .leading)
                .frame(height: 200)
                .accessibilityLabel(Text(verbatim: OrgText.s(title)))
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

#Preview("Статистика тура") {
    NavigationStack {
        OrganizerTourStatsScreen(
            organizer: OrganizerSamples.organizer,
            tourID: OrganizerSamples.statsRow.tour_id,
            model: TourStatsModel(
                tourID: OrganizerSamples.statsRow.tour_id,
                sample: (OrganizerSamples.statsRow, OrganizerSamples.statsDaily)
            )
        )
    }
    .environment(Navigator())
}

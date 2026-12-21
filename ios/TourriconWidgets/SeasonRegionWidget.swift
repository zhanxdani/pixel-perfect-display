import SwiftUI
import WidgetKit

/// «Моя область» (docs/ios-widgets.md): the place of the person's region in the
/// battle's season, its points and the days left; the medium one adds the
/// first three regions. The battle comes from the app.
struct SeasonRegionWidget: Widget {
    static let kind = "season-region"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: Self.kind, provider: SeasonProvider()) { entry in
            SeasonRegionView(entry: entry)
                .containerBackground(for: .widget) { WidgetColors.background }
        }
        .configurationDisplayName(Text(verbatim: WidgetText.string("gallery.season.name", WidgetText.systemLanguage)))
        .description(Text(verbatim: WidgetText.string("gallery.season.text", WidgetText.systemLanguage)))
        .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular])
    }
}

struct SeasonProvider: TimelineProvider {
    func placeholder(in context: Context) -> HomeEntry { HomeEntry(date: .now, data: .sampleSeason) }

    func getSnapshot(in context: Context, completion: @escaping (HomeEntry) -> Void) {
        let data = HomeWidgetStore.read()
        completion(HomeEntry(date: .now, data: context.isPreview && data?.season == nil ? .sampleSeason : data))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<HomeEntry>) -> Void) {
        let data = HomeWidgetStore.read()
        let moments = WidgetDays.redraws(from: .now, until: data?.season?.endsAt, extra: [data?.season?.endsAt])
        completion(Timeline(entries: moments.map { HomeEntry(date: $0, data: data) }, policy: .atEnd))
    }
}

struct SeasonRegionView: View {
    let entry: HomeEntry
    @Environment(\.widgetFamily) private var family

    private var language: String { entry.language }
    private var season: HomeWidgetData.Season? {
        guard let season = entry.data?.season, (season.daysLeft(at: entry.date) ?? 1) >= 0,
              season.endsAt.map({ entry.date < $0 }) ?? true else { return nil }
        return season
    }

    var body: some View {
        Group {
            switch family {
            case .accessoryRectangular: rectangular
            case .systemMedium:
                HStack(alignment: .top, spacing: 16) {
                    mine
                    if let season, !season.leaders.isEmpty {
                        leaders(season)
                    }
                }
            default: mine
            }
        }
        .widgetURL(WidgetLinks.battle)
    }

    // MARK: The person's region

    private var mine: some View {
        VStack(alignment: .leading, spacing: 4) {
            WidgetCaption(text: season?.name ?? WidgetText.string("gallery.season.name", language), symbol: "trophy.fill")
            Spacer(minLength: 0)
            if let season, let region = season.regionName, let place = season.place {
                Text(verbatim: region).font(.headline).lineLimit(2).minimumScaleFactor(0.8)
                HStack(alignment: .firstTextBaseline, spacing: 4) {
                    Text(verbatim: "#\(place)")
                        .font(.system(size: 34, weight: .heavy, design: .rounded))
                        .foregroundStyle(WidgetColors.medal(place))
                    Text(verbatim: WidgetText.string("season.of", language, ["count": String(season.regionsCount)]))
                    .font(.caption2)
                    .opacity(0.85)
                    .lineLimit(2)
                }
                if let points = season.points {
                    Text(verbatim: WidgetText.counted("season.points", points, language)).font(.caption).opacity(0.9)
                }
                left(season)
            } else if let season {
                Text(verbatim: WidgetText.string("season.choose", language)).font(.headline).lineLimit(3)
                if let leader = season.leaders.first {
                    Text(verbatim: WidgetText.string("season.leader", language, ["region": leader.name]))
                        .font(.caption).opacity(0.9)
                }
                left(season)
            } else {
                Image(systemName: "moon.zzz.fill").font(.title2).foregroundStyle(WidgetColors.mint)
                Text(verbatim: WidgetText.string("season.closed", language)).font(.headline).lineLimit(3)
            }
        }
        .foregroundStyle(.white)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    @ViewBuilder
    private func left(_ season: HomeWidgetData.Season) -> some View {
        if let days = season.daysLeft(at: entry.date) {
            Text(verbatim: days == 0 ? WidgetText.string("season.lastDay", language) : WidgetText.counted("season.left", days, language))
                .font(.caption.weight(.semibold))
                .foregroundStyle(WidgetColors.mint)
        }
    }

    // MARK: The first three

    private func leaders(_ season: HomeWidgetData.Season) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            ForEach(season.leaders, id: \.code) { leader in
                HStack(spacing: 8) {
                    Text(verbatim: "\(leader.place)")
                        .font(.caption.weight(.heavy))
                        .foregroundStyle(WidgetColors.deep)
                        .frame(width: 20, height: 20)
                        .background(WidgetColors.medal(leader.place), in: Circle())
                    VStack(alignment: .leading, spacing: 0) {
                        Text(verbatim: leader.name)
                            .font(.subheadline.weight(leader.code == season.region ? .bold : .regular))
                            .lineLimit(1)
                        Text(verbatim: WidgetText.counted("season.points", leader.points, language))
                            .font(.caption2).opacity(0.8)
                    }
                }
            }
            Spacer(minLength: 0)
        }
        .foregroundStyle(.white)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    // MARK: The lock screen

    private var rectangular: some View {
        VStack(alignment: .leading, spacing: 1) {
            Label {
                Text(verbatim: season?.name ?? WidgetText.string("gallery.season.name", language)).lineLimit(1)
            } icon: {
                Image(systemName: "trophy.fill")
            }
            .font(.caption2.weight(.semibold))
            if let season, let region = season.regionName, let place = season.place {
                Text(verbatim: WidgetText.string("season.inline", language, ["region": region, "place": String(place)]))
                    .font(.headline).lineLimit(1)
                if let days = season.daysLeft(at: entry.date) {
                    Text(verbatim: days == 0 ? WidgetText.string("season.lastDay", language) : WidgetText.counted("season.left", days, language))
                }
            } else {
                Text(verbatim: WidgetText.string(season == nil ? "season.closed" : "season.choose", language))
                    .font(.headline).lineLimit(2)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .widgetAccentable()
    }
}

extension HomeWidgetData {
    static let sampleSeason = HomeWidgetData(
        signedIn: true,
        trip: nil,
        season: .init(
            name: "Зима 2026", endsAt: Calendar.current.date(byAdding: .day, value: 12, to: .now),
            region: "naryn", regionName: "Нарын облусу", place: 2, points: 1240, regionsCount: 9,
            leaders: [
                .init(code: "issyk_kul", name: "Иссык-Куль", points: 1580, place: 1),
                .init(code: "naryn", name: "Нарын", points: 1240, place: 2),
                .init(code: "chui", name: "Чуй", points: 990, place: 3),
            ]
        ),
        language: WidgetText.systemLanguage
    )
}

#Preview("Medium", as: .systemMedium) {
    SeasonRegionWidget()
} timeline: {
    HomeEntry(date: .now, data: .sampleSeason)
}

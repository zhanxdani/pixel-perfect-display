import SwiftUI
import WidgetKit

/// «Следующий тур» (docs/ios-widgets.md): the days until the nearest trip, on
/// its day the countdown to the meeting, then «Тур идёт». The ticket comes from
/// the app; the widget is redrawn at each midnight and at the meeting.
struct NextTripWidget: Widget {
    static let kind = "next-trip"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: Self.kind, provider: NextTripProvider()) { entry in
            NextTripView(entry: entry)
                .containerBackground(for: .widget) { WidgetColors.background }
        }
        .configurationDisplayName(Text(verbatim: WidgetText.string("gallery.trip.name", WidgetText.systemLanguage)))
        .description(Text(verbatim: WidgetText.string("gallery.trip.text", WidgetText.systemLanguage)))
        .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular, .accessoryInline])
    }
}

struct NextTripProvider: TimelineProvider {
    func placeholder(in context: Context) -> HomeEntry { HomeEntry(date: .now, data: .sampleTrip) }

    func getSnapshot(in context: Context, completion: @escaping (HomeEntry) -> Void) {
        let data = HomeWidgetStore.read()
        completion(HomeEntry(date: .now, data: context.isPreview && data?.trip == nil ? .sampleTrip : data))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<HomeEntry>) -> Void) {
        let data = HomeWidgetStore.read()
        let now = Date.now
        let trip = data?.trip
        let moments = WidgetDays.redraws(from: now, until: trip?.day, extra: [trip?.meetingAt, trip?.endsAt])
        completion(Timeline(entries: moments.map { HomeEntry(date: $0, data: data) }, policy: .atEnd))
    }
}

struct NextTripView: View {
    let entry: HomeEntry
    @Environment(\.widgetFamily) private var family

    private var language: String { entry.language }
    private var trip: HomeWidgetData.Trip? {
        guard let trip = entry.data?.trip, trip.moment(at: entry.date) != .over else { return nil }
        return trip
    }

    var body: some View {
        Group {
            if let trip {
                switch family {
                case .accessoryInline: inline(trip)
                case .accessoryRectangular: rectangular(trip)
                default: card(trip)
                }
            } else {
                nothing
            }
        }
        .widgetURL(trip?.link ?? (entry.data?.signedIn == true ? WidgetLinks.tours : WidgetLinks.account))
    }

    // MARK: The trip

    private func card(_ trip: HomeWidgetData.Trip) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            WidgetCaption(text: WidgetText.string("trip.label", language), symbol: "figure.hiking")
            Text(verbatim: trip.title)
                .font(.headline)
                .lineLimit(family == .systemSmall ? 3 : 2)
            Spacer(minLength: 0)
            if family == .systemMedium, let place = trip.place, !place.isEmpty {
                Label {
                    Text(verbatim: place).lineLimit(1)
                } icon: {
                    Image(systemName: "mappin.and.ellipse")
                }
                .font(.caption)
                .opacity(0.85)
            }
            when(trip)
        }
        .foregroundStyle(.white)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    /// «через 5 дней», «завтра», «Сбор через 1:20:00», «Тур идёт».
    @ViewBuilder
    private func when(_ trip: HomeWidgetData.Trip) -> some View {
        switch trip.moment(at: entry.date) {
        case .inDays(let days):
            Text(verbatim: days == 1 ? WidgetText.string("trip.tomorrow", language) : WidgetText.counted("trip.in", days, language))
                .font(.title3.weight(.bold))
                .foregroundStyle(WidgetColors.mint)
                .minimumScaleFactor(0.7)
                .lineLimit(1)
        case .meetingAt(let meeting):
            VStack(alignment: .leading, spacing: 0) {
                Text(verbatim: WidgetText.string("trip.meetingIn", language)).font(.caption).opacity(0.85)
                Text(timerInterval: entry.date...meeting, countsDown: true, showsHours: true)
                    .font(.title3.weight(.bold).monospacedDigit())
                    .foregroundStyle(WidgetColors.mint)
            }
        case .today:
            Text(verbatim: WidgetText.string("trip.today", language))
                .font(.title3.weight(.bold)).foregroundStyle(WidgetColors.mint)
        case .onTour, .over:
            Label {
                Text(verbatim: WidgetText.string("trip.onTour", language))
            } icon: {
                Image(systemName: "checkmark.circle.fill")
            }
            .font(.headline).foregroundStyle(WidgetColors.mint)
        }
    }

    private func rectangular(_ trip: HomeWidgetData.Trip) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            Label {
                Text(verbatim: WidgetText.string("trip.label", language))
            } icon: {
                Image(systemName: "figure.hiking")
            }
            .font(.caption2.weight(.semibold))
            Text(verbatim: trip.title).font(.headline).lineLimit(1)
            switch trip.moment(at: entry.date) {
            case .meetingAt(let meeting):
                Text(timerInterval: entry.date...meeting, countsDown: true, showsHours: true).monospacedDigit()
            default:
                Text(verbatim: shortWhen(trip))
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .widgetAccentable()
    }

    private func inline(_ trip: HomeWidgetData.Trip) -> some View {
        Label {
            Text(verbatim: "\(trip.title) · \(shortWhen(trip))")
        } icon: {
            Image(systemName: "figure.hiking")
        }
    }

    private func shortWhen(_ trip: HomeWidgetData.Trip) -> String {
        switch trip.moment(at: entry.date) {
        case .inDays(1): WidgetText.string("trip.tomorrow", language)
        case .inDays(let days): WidgetText.counted("trip.in", days, language)
        case .today, .meetingAt: WidgetText.string("trip.today", language)
        case .onTour, .over: WidgetText.string("trip.onTour", language)
        }
    }

    // MARK: No trip

    @ViewBuilder
    private var nothing: some View {
        let signedIn = entry.data?.signedIn == true
        let title = WidgetText.string(signedIn ? "trip.none" : "signedOut", language)
        switch family {
        case .accessoryInline:
            Text(verbatim: title)
        case .accessoryRectangular:
            VStack(alignment: .leading, spacing: 1) {
                Label {
                    Text(verbatim: WidgetText.string("trip.label", language))
                } icon: {
                    Image(systemName: "figure.hiking")
                }
                .font(.caption2.weight(.semibold))
                Text(verbatim: title).font(.headline).lineLimit(2)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        default:
            VStack(alignment: .leading, spacing: 6) {
                WidgetCaption(text: WidgetText.string("trip.label", language), symbol: "figure.hiking")
                Spacer(minLength: 0)
                Image(systemName: "mountain.2.fill").font(.title).foregroundStyle(WidgetColors.mint)
                Text(verbatim: title).font(.headline).lineLimit(2)
                if signedIn {
                    Text(verbatim: WidgetText.string("trip.find", language) + " →")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(WidgetColors.mint)
                }
            }
            .foregroundStyle(.white)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        }
    }
}

extension HomeWidgetData {
    /// The gallery's picture before the app has said anything.
    static let sampleTrip = HomeWidgetData(
        signedIn: true,
        trip: .init(
            bookingID: "sample", title: "Озеро Ала-Куль", place: "Бишкек, площадь Ала-Тоо",
            day: Calendar.current.date(byAdding: .day, value: 5, to: .now) ?? .now, meetingAt: nil, endsAt: nil
        ),
        season: nil,
        language: WidgetText.systemLanguage
    )
}

#Preview("Small", as: .systemSmall) {
    NextTripWidget()
} timeline: {
    HomeEntry(date: .now, data: .sampleTrip)
    HomeEntry(date: .now, data: .signedOut(language: "ru"))
}

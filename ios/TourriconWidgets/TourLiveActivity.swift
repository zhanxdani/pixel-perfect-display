import ActivityKit
import SwiftUI
import WidgetKit

/// The tour-day Live Activity on the lock screen and in the Dynamic Island:
/// before the meeting — the countdown and the place; then «Тур идёт».
struct TourLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: TourActivityAttributes.self) { context in
            LockScreenView(
                tour: context.attributes,
                phase: context.attributes.phase(context.state, isStale: context.isStale)
            )
            .activityBackgroundTint(TourColors.teal)
            .activitySystemActionForegroundColor(.white)
            .widgetURL(context.attributes.link)
        } dynamicIsland: { context in
            let tour = context.attributes
            let phase = tour.phase(context.state, isStale: context.isStale)
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    Image(systemName: "figure.hiking")
                        .font(.title2)
                        .foregroundStyle(TourColors.mint)
                        .accessibilityHidden(true)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    TourClock(tour: tour, phase: phase)
                        .font(.title3.weight(.semibold))
                        .foregroundStyle(TourColors.mint)
                }
                DynamicIslandExpandedRegion(.center) {
                    Text(verbatim: tour.title).font(.headline).lineLimit(1)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(verbatim: TourWords.headline(tour, phase)).font(.subheadline.weight(.semibold))
                        if let line = TourWords.detail(tour, phase) {
                            Text(verbatim: line).font(.footnote).foregroundStyle(.secondary).lineLimit(2)
                        }
                        TourProgress(tour: tour, phase: phase)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
            } compactLeading: {
                Image(systemName: "figure.hiking").foregroundStyle(TourColors.mint).accessibilityHidden(true)
            } compactTrailing: {
                TourClock(tour: tour, phase: phase, compact: true).foregroundStyle(TourColors.mint)
            } minimal: {
                Image(systemName: "figure.hiking").foregroundStyle(TourColors.mint).accessibilityHidden(true)
            }
            .widgetURL(tour.link)
            .keylineTint(TourColors.mint)
        }
    }
}

/// The site's teal (the app's AccentColor, #0F6E74) and a light tone of it for
/// the black of the Dynamic Island.
private enum TourColors {
    static let teal = Color(red: 15 / 255, green: 110 / 255, blue: 116 / 255)
    static let mint = Color(red: 140 / 255, green: 224 / 255, blue: 226 / 255)
}

private enum TourWords {
    /// «Сбор через» · «Тур идёт» · «Сегодня тур»
    static func headline(_ tour: TourActivityAttributes, _ phase: TourActivityAttributes.ContentState.Phase) -> String {
        switch phase {
        case .waiting: tour.words.meetingIn
        case .onTour: tour.words.onTour
        case .today: tour.words.today
        }
    }

    /// «Сбор в 07:30 · Бишкек, площадь Ала-Тоо», «до 17:30 · …», or the place alone.
    static func detail(_ tour: TourActivityAttributes, _ phase: TourActivityAttributes.ContentState.Phase) -> String? {
        let first: String? = switch phase {
        case .waiting: tour.words.meetingAt
        case .onTour: tour.words.until
        case .today: nil
        }
        let parts = [first, tour.place].compactMap { $0 }.filter { !$0.isEmpty }
        return parts.isEmpty ? nil : parts.joined(separator: " · ")
    }
}

/// The time that matters now: the countdown to the meeting, then a mark that
/// the tour is on. The system counts down by itself; the app is not running.
private struct TourClock: View {
    let tour: TourActivityAttributes
    let phase: TourActivityAttributes.ContentState.Phase
    var compact = false

    var body: some View {
        if phase == .waiting, let meetingAt = tour.meetingAt, meetingAt > .now {
            Text(timerInterval: Date.now...meetingAt, countsDown: true, showsHours: true)
                .monospacedDigit()
                .multilineTextAlignment(.trailing)
                // A timer text asks for all the width there is.
                .frame(maxWidth: compact ? 52 : 96, alignment: .trailing)
        } else {
            Image(systemName: phase == .today ? "calendar" : "checkmark.circle.fill")
                .accessibilityLabel(Text(verbatim: TourWords.headline(tour, phase)))
        }
    }
}

/// How much of the tour has passed, when its end is known.
private struct TourProgress: View {
    let tour: TourActivityAttributes
    let phase: TourActivityAttributes.ContentState.Phase

    var body: some View {
        if phase == .onTour, let start = tour.meetingAt, let end = tour.endsAt, end > start {
            ProgressView(timerInterval: start...end, countsDown: false) { EmptyView() } currentValueLabel: { EmptyView() }
                .tint(TourColors.mint)
        }
    }
}

private struct LockScreenView: View {
    let tour: TourActivityAttributes
    let phase: TourActivityAttributes.ContentState.Phase

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .center, spacing: 12) {
                Image(systemName: "figure.hiking")
                    .font(.title2)
                    .frame(width: 40, height: 40)
                    .background(.white.opacity(0.16), in: Circle())
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 2) {
                    Text(verbatim: TourWords.headline(tour, phase))
                        .font(.caption.weight(.semibold))
                        .textCase(.uppercase)
                        .opacity(0.8)
                    Text(verbatim: tour.title).font(.headline).lineLimit(2)
                }
                Spacer(minLength: 8)
                TourClock(tour: tour, phase: phase).font(.title2.weight(.semibold))
            }
            if let line = TourWords.detail(tour, phase) {
                Label {
                    Text(verbatim: line).lineLimit(2)
                } icon: {
                    Image(systemName: "mappin.and.ellipse").accessibilityHidden(true)
                }
                .font(.subheadline)
                .opacity(0.92)
            }
            TourProgress(tour: tour, phase: phase)
        }
        .foregroundStyle(.white)
        .padding(16)
    }
}

// MARK: - Previews

extension TourActivityAttributes {
    fileprivate static let sample = TourActivityAttributes(
        bookingID: "7f100000-0000-4000-8000-000000000011",
        title: "Озеро Ала-Куль",
        place: "Бишкек, площадь Ала-Тоо",
        meetingAt: .now.addingTimeInterval(25 * 60),
        endsAt: .now.addingTimeInterval(10 * 3600),
        words: Words(
            meetingIn: "Сбор через", onTour: "Тур идёт", today: "Сегодня тур",
            meetingAt: "Сбор в 07:30", until: "до 17:30"
        )
    )
}

#Preview("Lock screen", as: .content, using: TourActivityAttributes.sample) {
    TourLiveActivity()
} contentStates: {
    TourActivityAttributes.ContentState(phase: .waiting)
    TourActivityAttributes.ContentState(phase: .onTour)
    TourActivityAttributes.ContentState(phase: .today)
}

#Preview("Dynamic Island", as: .dynamicIsland(.expanded), using: TourActivityAttributes.sample) {
    TourLiveActivity()
} contentStates: {
    TourActivityAttributes.ContentState(phase: .waiting)
    TourActivityAttributes.ContentState(phase: .onTour)
}

import SwiftUI

/// «Итоги года»: full-screen pages over the living mountains, turned like
/// stories — a tap on the right goes on, on the left goes back, a held finger
/// stops them. They do not turn by themselves with less motion or VoiceOver.
struct YearReviewScreen: View {
    let review: YearReview
    let name: String?
    let onChooseTour: () -> Void

    @Environment(\.dismiss) private var dismiss
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.accessibilityVoiceOverEnabled) private var voiceOver
    @Environment(\.scenePhase) private var scenePhase
    @State private var index = 0
    @State private var progress = 0.0
    @State private var touchedAt: Date?

    static let seconds = 6.0

    private var slides: [YearReview.Slide] { review.slides }
    private var slide: YearReview.Slide { slides[index] }
    private var isLast: Bool { index == slides.count - 1 }
    private var isRunning: Bool { !reduceMotion && !voiceOver && touchedAt == nil && scenePhase == .active && !isLast }

    private struct Clock: Equatable { let index: Int; let isRunning: Bool }

    var body: some View {
        GeometryReader { frame in
            ZStack(alignment: .top) {
                MountainScene(moment: moment)
                    .id(index)
                    .transition(.opacity)
                    .ignoresSafeArea()
                LinearGradient(colors: [.black.opacity(0.55), .black.opacity(0.25), .clear], startPoint: .top, endPoint: .bottom)
                    .ignoresSafeArea()
                    .accessibilityHidden(true)
                Color.clear
                    .contentShape(Rectangle())
                    .gesture(touch(width: frame.size.width))
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: Theme.Space.xl) {
                    head
                    YearSlide(slide: slide, review: review, name: name, onChooseTour: onChooseTour)
                        .id(index)
                        .transition(.opacity)
                }
                .padding(.horizontal, Theme.Space.xl)
                .padding(.top, Theme.Space.m)
            }
        }
        .background(Color.black.ignoresSafeArea())
        .foregroundStyle(.white)
        .environment(\.colorScheme, .dark)
        .statusBarHidden()
        .dynamicTypeSize(...DynamicTypeSize.accessibility1)
        .task(id: Clock(index: index, isRunning: isRunning)) { await run() }
    }

    private var moment: MountainMoment {
        switch slide {
        case .hello: MountainMoment(hour: 6.9)
        case .places: MountainMoment(hour: 17)
        case .regions: MountainMoment(hour: 18.6)
        case .height: MountainMoment(hour: 14.5, weather: .snow, isWinter: true)
        case .next: MountainMoment(hour: 20.5, isWinter: true)
        }
    }

    private var head: some View {
        HStack(spacing: Theme.Space.m) {
            HStack(spacing: 5) {
                ForEach(slides.indices, id: \.self) { place in
                    Capsule().fill(.white.opacity(0.35)).frame(height: 4).overlay(alignment: .leading) {
                        GeometryReader { bar in
                            Capsule().fill(.white).frame(width: bar.size.width * filled(place))
                        }
                    }
                }
            }
            .accessibilityElement()
            .accessibilityLabel(Text(verbatim: StoryText.string("year.page", ["n": String(index + 1), "of": String(slides.count)])))
            .accessibilityAdjustableAction { turn($0 == .increment ? 1 : -1) }
            Button { dismiss() } label: {
                Image(systemName: "xmark").font(.body.weight(.semibold)).frame(width: 44, height: 44).contentShape(Rectangle())
            }
            .accessibilityLabel(Text(verbatim: StoryText.string("close")))
        }
    }

    private func filled(_ place: Int) -> Double {
        if place != index { return place < index ? 1 : 0 }
        // A page that does not turn by itself is simply the current one.
        return isLast || reduceMotion || voiceOver ? 1 : progress
    }

    // MARK: - Turning

    private func touch(width: CGFloat) -> some Gesture {
        DragGesture(minimumDistance: 0)
            .onChanged { _ in if touchedAt == nil { touchedAt = .now } }
            .onEnded { touch in
                let held = touchedAt.map { Date.now.timeIntervalSince($0) } ?? 0
                touchedAt = nil
                if touch.translation.height > 110 { dismiss(); return }
                guard held < 0.35, abs(touch.translation.width) < 20, abs(touch.translation.height) < 20 else { return }
                turn(touch.location.x < width * 0.36 ? -1 : 1)
            }
    }

    private func turn(_ step: Int) {
        let next = index + step
        progress = 0
        guard slides.indices.contains(next) else { return }
        withAnimation(.easeInOut(duration: reduceMotion ? 0.15 : 0.45)) { index = next }
    }

    private func run() async {
        guard isRunning else { return }
        var last = Date.now
        while !Task.isCancelled {
            try? await Task.sleep(for: .milliseconds(33))
            guard !Task.isCancelled else { return }
            progress += Date.now.timeIntervalSince(last) / Self.seconds
            last = .now
            if progress >= 1 { turn(1); return }
        }
    }
}

/// The words of one page; they rise one after another and the number counts up.
private struct YearSlide: View {
    let slide: YearReview.Slide
    let review: YearReview
    let name: String?
    let onChooseTour: () -> Void

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var isIn = false

    var body: some View {
        VStack(alignment: .leading, spacing: Theme.Space.m) {
            switch slide {
            case .hello:
                title(name.map { StoryText.string("year.hello.name", ["name": $0]) } ?? StoryText.string("year.hello"))
                line(([String(review.year)] + (review.trips > 0 ? [StoryText.plural("year.trips", review.trips)] : [])).joined(separator: " · "))
            case .places:
                title(StoryText.string("year.places"))
                number(review.newPlaces)
                if let first = review.firstPlace {
                    line(StoryText.string("year.places.first", ["place": StoryText.unbroken(first.name), "day": HikeDates.shortDay(first.first_at)]))
                }
            case .regions:
                title(StoryText.string("year.regions", ["all": String(BattleRegions.codes.count)]))
                number(review.regions.count)
                KyrgyzstanMap(fill: { code in
                    guard isIn, review.regions.contains(code) else { return .white.opacity(0.18) }
                    let gold = Color(red: 1, green: 0.85, blue: 0.63)
                    return review.newRegions.contains(code) ? gold : gold.opacity(0.5)
                })
                .allowsHitTesting(false)
                // The map and its credit are read over any mountains.
                .padding(Theme.Space.m)
                .background(.black.opacity(0.42), in: RoundedRectangle(cornerRadius: Theme.Radius.card, style: .continuous))
                .animation(reduceMotion ? nil : .easeOut(duration: 0.8).delay(0.6), value: isIn)
                if !review.newRegions.isEmpty {
                    line(StoryText.plural("year.regions.new", review.newRegions.count))
                }
            case .height:
                if let highest = review.highest {
                    title(StoryText.string("year.height", ["place": StoryText.unbroken(highest.place)]))
                    number(highest.metres)
                    line(StoryText.string("year.height.metres"))
                }
            case .next:
                title(StoryText.string("year.next", ["year": String(review.year + 1)]))
                line(review.regionsLeft > 0 ? StoryText.plural("year.next.left", review.regionsLeft) : StoryText.string("year.next.all"))
                Button(action: onChooseTour) { Text(verbatim: StoryText.string("year.next.action")) }
                    .capsuleButton(.primary)
                    .padding(.top, Theme.Space.m)
                    .modifier(Rise(isIn: isIn, order: 2))
            }
        }
        .frame(maxWidth: 520, alignment: .leading)
        .shadow(color: .black.opacity(0.35), radius: 8)
        .onAppear { isIn = true }
        // The pages are turned by the touches under the words.
        .allowsHitTesting(slide == .next)
    }

    private func title(_ text: String) -> some View {
        Text(verbatim: text)
            .font(.largeTitle.weight(.heavy))
            .minimumScaleFactor(0.7)
            .fixedSize(horizontal: false, vertical: true)
            .accessibilityAddTraits(.isHeader)
            .modifier(Rise(isIn: isIn, order: 0))
    }

    private func line(_ text: String) -> some View {
        Text(verbatim: text)
            .font(.title3.weight(.medium))
            .fixedSize(horizontal: false, vertical: true)
            .modifier(Rise(isIn: isIn, order: 2))
    }

    private func number(_ value: Int) -> some View {
        CountingNumber(value: isIn || reduceMotion ? Double(value) : 0)
            .animation(reduceMotion ? nil : .easeOut(duration: 1.3).delay(0.25), value: isIn)
            .modifier(Rise(isIn: isIn, order: 1))
            .accessibilityLabel(Text(verbatim: ToursFormat.number(value)))
    }
}

/// A line that comes up from below in its turn; at once with less motion.
private struct Rise: ViewModifier {
    let isIn: Bool
    let order: Int
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func body(content: Content) -> some View {
        content
            .opacity(isIn || reduceMotion ? 1 : 0)
            .offset(y: isIn || reduceMotion ? 0 : 34)
            .animation(reduceMotion ? nil : .smooth(duration: 0.56).delay(Double(order) * 0.13), value: isIn)
    }
}

private struct CountingNumber: View, Animatable {
    var value: Double

    var animatableData: Double {
        get { value }
        set { value = newValue }
    }

    var body: some View {
        Text(verbatim: ToursFormat.number(Int(value.rounded())))
            .font(.system(size: 92, weight: .heavy).monospacedDigit())
            .lineLimit(1)
            .minimumScaleFactor(0.5)
    }
}

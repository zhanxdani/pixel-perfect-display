import SwiftUI

/// Puts the blows one after another: two new stamps on one page do not land
/// at once.
@MainActor
final class StampQueue {
    static let shared = StampQueue()
    private var free = Date.distantPast

    /// Seconds to wait for one's turn.
    func turn(now: Date = .now) -> TimeInterval {
        let start = max(now, free)
        free = start.addingTimeInterval(StampTool.duration)
        return start.timeIntervalSince(now)
    }
}

/// One stamp on the page. A new one waits as an empty ring until it is in
/// view; then the tool comes down, the phone knocks and the ink splashes. A
/// tap strikes it again.
struct StampView: View {
    let stamp: PassportStamp
    var isNew = false
    var size: CGFloat = 118
    /// When a new stamp's first blow comes, for a sheet that sets the order
    /// itself; nil — as soon as the blows before it are over.
    var delay: TimeInterval?
    /// The blow has landed.
    var onStruck: () -> Void = {}

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var inked = false
    @State private var isStriking = false
    @State private var isWet = false
    @State private var swings = 0
    @State private var blows = 0

    private var isShown: Bool { inked || !isNew }

    var body: some View {
        Button { strike() } label: {
            VStack(spacing: Theme.Space.s) {
                ZStack {
                    Circle()
                        .inset(by: 6)
                        .stroke(PassportPaper.secondaryInk.opacity(0.35), style: StrokeStyle(lineWidth: 2, dash: [5, 5]))
                        .opacity(isShown ? 0 : 1)
                    StampMark(stamp: stamp, size: size)
                        .brightness(isWet ? -0.25 : 0)
                        .scaleEffect(isWet ? 1.05 : 1)
                        .opacity(isShown ? 1 : 0)
                }
                .frame(width: size, height: size)
                // Over the mark: the splash is wider and would stretch the empty ring.
                .overlay { Burst(trigger: blows, color: StampMotif(stamp).ink, dots: 16, radius: size * 0.75) }
                .overlay { StampTool(trigger: swings, size: size) }
                VStack(spacing: 2) {
                    Text(verbatim: stamp.name)
                        .font(.footnote.weight(.semibold))
                        .foregroundStyle(PassportPaper.ink)
                        .multilineTextAlignment(.center)
                        .lineLimit(2)
                    Text(verbatim: PassportDates.day(stamp.first_at))
                        .font(.caption2)
                        .foregroundStyle(PassportPaper.secondaryInk)
                }
            }
            .frame(maxWidth: .infinity)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .zIndex(isStriking ? 1 : 0)
        .sensoryFeedback(.impact(weight: .heavy, intensity: 1), trigger: blows)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(verbatim: PassportText.string("stamp.label", [
            "place": stamp.name, "day": PassportDates.day(stamp.first_at), "visits": String(stamp.visits),
        ])))
        .onScreen(share: 0.8) { if $0, !isShown { strike(after: delay) } }
    }

    private func strike(after delay: TimeInterval? = nil) {
        guard !isStriking else { return }
        isStriking = true
        let wait = reduceMotion ? 0 : delay ?? StampQueue.shared.turn()
        Task {
            if reduceMotion {
                withAnimation(.easeOut(duration: 0.3)) { inked = true }
                blows += 1
                onStruck()
            } else {
                try? await Task.sleep(for: .seconds(wait))
                swings += 1
                try? await Task.sleep(for: .seconds(StampTool.landing))
                inked = true
                isWet = true
                blows += 1
                onStruck()
                withAnimation(.easeOut(duration: 0.7)) { isWet = false }
                try? await Task.sleep(for: .seconds(StampTool.duration - StampTool.landing))
            }
            isStriking = false
        }
    }
}

/// The wooden stamp that swings in, hits the paper and leaves. A change of
/// `trigger` is one swing.
struct StampTool: View {
    let trigger: Int
    let size: CGFloat

    static let duration = 1.15
    /// When the rubber touches the paper.
    static let landing = 0.78

    private struct Pose {
        var x = 0.75, y = -1.7, turn = 16.0, scale = 1.25, squash = 1.0, opacity = 0.0
    }

    var body: some View {
        let height = size * 1.3
        StampToolArt()
            .frame(width: height * 120 / 124, height: height)
            .keyframeAnimator(initialValue: Pose(), trigger: trigger) { tool, pose in
                tool
                    .scaleEffect(x: pose.scale, y: pose.scale * pose.squash, anchor: .bottom)
                    .rotationEffect(.degrees(pose.turn), anchor: .bottom)
                    // The rubber's edge comes to the middle of the mark.
                    .offset(x: pose.x * size, y: pose.y * size - height / 2 + size * 0.12)
                    .opacity(pose.opacity)
            } keyframes: { _ in
                KeyframeTrack(\.x) {
                    CubicKeyframe(0.12, duration: 0.57)
                    CubicKeyframe(0, duration: 0.21)
                    LinearKeyframe(0, duration: 0.12)
                    CubicKeyframe(0.42, duration: 0.25)
                }
                KeyframeTrack(\.y) {
                    CubicKeyframe(-0.95, duration: 0.57)
                    CubicKeyframe(0, duration: 0.21)
                    LinearKeyframe(0, duration: 0.12)
                    CubicKeyframe(-1.6, duration: 0.25)
                }
                KeyframeTrack(\.turn) {
                    CubicKeyframe(7, duration: 0.57)
                    CubicKeyframe(0, duration: 0.21)
                    LinearKeyframe(0, duration: 0.12)
                    CubicKeyframe(10, duration: 0.25)
                }
                KeyframeTrack(\.scale) {
                    CubicKeyframe(1.18, duration: 0.57)
                    CubicKeyframe(1, duration: 0.21)
                    LinearKeyframe(1, duration: 0.12)
                    CubicKeyframe(1.2, duration: 0.25)
                }
                KeyframeTrack(\.squash) {
                    LinearKeyframe(1, duration: 0.78)
                    LinearKeyframe(0.94, duration: 0.05)
                    LinearKeyframe(1, duration: 0.07)
                }
                KeyframeTrack(\.opacity) {
                    LinearKeyframe(1, duration: 0.4)
                    LinearKeyframe(1, duration: 0.5)
                    LinearKeyframe(0, duration: 0.25)
                }
            }
            .allowsHitTesting(false)
            .accessibilityHidden(true)
    }
}

/// The handle, the brass collar, the block and the rubber, on a 120×124 sheet.
private struct StampToolArt: View {
    var body: some View {
        Canvas { context, size in
            context.scaleBy(x: size.width / 120, y: size.height / 124)
            func handle(from x: CGFloat) -> Path {
                Path { path in
                    path.move(to: CGPoint(x: x, y: 8))
                    path.addLine(to: CGPoint(x: 76, y: 8))
                    path.addCurve(to: CGPoint(x: 85, y: 25), control1: CGPoint(x: 86, y: 8), control2: CGPoint(x: 90, y: 17))
                    path.addCurve(to: CGPoint(x: 79, y: 72), control1: CGPoint(x: 78, y: 37), control2: CGPoint(x: 77, y: 47))
                    path.addLine(to: CGPoint(x: x == 44 ? 41 : 66, y: 72))
                    if x == 44 {
                        path.addCurve(to: CGPoint(x: 35, y: 25), control1: CGPoint(x: 43, y: 47), control2: CGPoint(x: 42, y: 37))
                        path.addCurve(to: CGPoint(x: 44, y: 8), control1: CGPoint(x: 30, y: 17), control2: CGPoint(x: 34, y: 8))
                    }
                    path.closeSubpath()
                }
            }
            func block(_ x: CGFloat, _ y: CGFloat, _ w: CGFloat, _ h: CGFloat, _ r: CGFloat, _ color: Color) {
                context.fill(Path(roundedRect: CGRect(x: x, y: y, width: w, height: h), cornerRadius: r), with: .color(color))
            }
            context.fill(handle(from: 44), with: .color(Color(red: 0.63, green: 0.29, blue: 0.17)))
            context.fill(handle(from: 66), with: .color(Color(red: 0.49, green: 0.20, blue: 0.13)))
            block(26, 70, 68, 22, 7, Color(red: 0.85, green: 0.71, blue: 0.42))
            block(70, 70, 24, 22, 7, Color(red: 0.73, green: 0.56, blue: 0.27))
            block(8, 90, 104, 26, 9, Color(red: 0.37, green: 0.15, blue: 0.09))
            block(12, 114, 96, 9, 3, Color(red: 0.13, green: 0.19, blue: 0.23))
        }
    }
}

extension View {
    /// The page jumps under a blow.
    func paperJump(trigger: Int, isOff: Bool) -> some View {
        keyframeAnimator(initialValue: 0.0, trigger: isOff ? 0 : trigger) { page, y in
            page.rotationEffect(.degrees(y * 0.07)).offset(y: y)
        } keyframes: { _ in
            LinearKeyframe(7, duration: 0.09)
            LinearKeyframe(-3, duration: 0.1)
            LinearKeyframe(0, duration: 0.11)
        }
    }
}

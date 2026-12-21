import SwiftUI

/// The app's small celebrations (docs/ios-native-plan.md, «Анимации»): a burst
/// of dots around a button and confetti over the screen. Both are drawn once
/// per change of `trigger`, never block touches, and are left out when the
/// phone asks for less motion (Settings → Accessibility → Motion).
enum Motion {
    /// The spring of the app's own moves: quick, with a small overshoot.
    static let spring = Animation.spring(response: 0.35, dampingFraction: 0.62)
}

/// Dots that fly out of the middle and fade: for «Сохранить» and the like.
/// Put it in an `.overlay` of the button; it draws outside the button's frame.
struct Burst: View {
    /// A change starts one burst; the first value draws nothing.
    let trigger: Int
    var color: Color = .accentColor
    var dots = 10
    var radius: CGFloat = 36

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var start: Date?

    var body: some View {
        TimelineView(.animation(paused: start == nil)) { timeline in
            Canvas { context, size in
                guard let start else { return }
                let t = timeline.date.timeIntervalSince(start) / 0.8
                guard t < 1 else { return }
                let center = CGPoint(x: size.width / 2, y: size.height / 2)
                let eased = 1 - pow(1 - t, 3)
                for index in 0..<dots {
                    let angle = Double(index) / Double(dots) * 2 * .pi - .pi / 2
                    let distance = radius * (0.5 + 0.5 * eased)
                    let dot = 6 * (1 - t * 0.6)
                    let point = CGPoint(x: center.x + cos(angle) * distance, y: center.y + sin(angle) * distance)
                    context.opacity = 1 - t
                    context.fill(
                        Path(ellipseIn: CGRect(x: point.x - dot / 2, y: point.y - dot / 2, width: dot, height: dot)),
                        with: .color(index.isMultiple(of: 2) ? color : color.opacity(0.6))
                    )
                }
            }
        }
        .frame(width: radius * 2 + 12, height: radius * 2 + 12)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
        .onChange(of: trigger) { _, _ in
            if !reduceMotion { start = .now }
        }
    }
}

/// Paper that falls over the whole screen for a few seconds: a new league.
struct Confetti: View {
    let trigger: Int
    let colors: [Color]

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var start: Date?

    private static let pieces = 70
    private static let duration = 3.2

    var body: some View {
        TimelineView(.animation(paused: start == nil)) { timeline in
            Canvas { context, size in
                guard let start else { return }
                let elapsed = timeline.date.timeIntervalSince(start)
                guard elapsed < Self.duration else { return }
                for index in 0..<Self.pieces {
                    let piece = ConfettiPiece(index: index)
                    let t = elapsed - piece.delay
                    guard t > 0 else { continue }
                    let x = piece.x * size.width + sin(t * piece.sway) * 22
                    let y = -20 + t * piece.speed * size.height * 0.3 + 60 * t * t
                    guard y < size.height + 20 else { continue }
                    let fade = min(1, (Self.duration - elapsed) / 0.6)
                    context.opacity = fade
                    context.translateBy(x: x, y: y)
                    context.rotate(by: .radians(t * piece.spin))
                    context.fill(
                        Path(roundedRect: CGRect(x: -piece.width / 2, y: -3, width: piece.width, height: 6), cornerRadius: 1.5),
                        with: .color(colors[index % colors.count])
                    )
                    context.rotate(by: .radians(-t * piece.spin))
                    context.translateBy(x: -x, y: -y)
                }
            }
        }
        .ignoresSafeArea()
        .allowsHitTesting(false)
        .accessibilityHidden(true)
        .onChange(of: trigger) { _, _ in
            if !reduceMotion { start = .now }
        }
    }
}

/// One paper's fixed character, the same on every frame: drawn from its index.
private struct ConfettiPiece {
    let index: Int

    private func unit(_ salt: Int) -> Double {
        // A small hash, so the paper looks scattered but does not flicker.
        let n = (index &* 7919 &+ salt &* 104_729) & 0xFFFF
        return Double(n) / Double(0xFFFF)
    }

    var x: Double { unit(1) }
    var delay: Double { unit(2) * 0.5 }
    var speed: Double { 0.7 + unit(3) * 0.6 }
    var sway: Double { 2 + unit(4) * 3 }
    var spin: Double { (unit(5) - 0.5) * 12 }
    var width: Double { 6 + unit(6) * 6 }
}

extension View {
    /// Tells when at least `share` of the view is inside the scroll view around
    /// it: endless drawing stops while nobody sees it, and a stamp waits for
    /// its page.
    func onScreen(share: Double = 0.01, _ action: @escaping (Bool) -> Void) -> some View {
        onGeometryChange(for: Bool.self) { proxy in
            guard let window = proxy.bounds(of: .scrollView) else { return true }
            let seen = window.intersection(CGRect(origin: .zero, size: proxy.size))
            return !seen.isNull && seen.height >= proxy.size.height * share
        } action: { action($0) }
    }
}

/// Numbers that look scattered but are the same every time for the same seed
/// (mulberry32): a drawing made with them does not flicker between frames.
struct SeededRandom {
    private var state: UInt32

    init(_ seed: Int) { state = UInt32(truncatingIfNeeded: seed) }

    /// 0..<1.
    mutating func next() -> Double {
        state = state &+ 0x6D2B_79F5
        var t = (state ^ (state >> 15)) &* (state | 1)
        t = (t &+ ((t ^ (t >> 7)) &* (t | 61))) ^ t
        return Double(t ^ (t >> 14)) / 4_294_967_296
    }
}

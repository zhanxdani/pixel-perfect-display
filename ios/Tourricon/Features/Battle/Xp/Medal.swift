import SwiftUI
import UIKit

/// The metal and the relief of a medal.
struct MedalStyle: Equatable {
    enum Relief: Equatable {
        /// The mountains under the sun: the leagues.
        case mountains
        /// An SF Symbol: the achievements.
        case symbol(String)
    }

    struct Metal: Equatable {
        /// The light, the body and the shadow of the metal.
        let light, body, shade: Color

        init(_ light: UInt32, _ body: UInt32, _ shade: UInt32) {
            func color(_ hex: UInt32) -> Color {
                Color(red: Double(hex >> 16 & 0xFF) / 255, green: Double(hex >> 8 & 0xFF) / 255, blue: Double(hex & 0xFF) / 255)
            }
            self.light = color(light); self.body = color(body); self.shade = color(shade)
        }

        static let bronze = Metal(0xF3B98D, 0xB8703F, 0x74401F)
        static let silver = Metal(0xFBFDFF, 0xAEBAC2, 0x66747E)
        static let gold = Metal(0xFFF1B8, 0xDBA93A, 0x8A5F12)
        static let platinum = Metal(0xEEFCFF, 0x8FC0C6, 0x3F7078)
        static let diamond = Metal(0xFFFFFF, 0x7FC4EE, 0x2A62A8)
        /// «Легенда Тянь-Шаня»: garnet with a golden light.
        static let legend = Metal(0xFFE0A8, 0xC2473A, 0x5C1622)
        static let amethyst = Metal(0xF1E4FF, 0xA587E0, 0x51368F)
        /// Not earned yet: plain stone.
        static let stone = Metal(0x75838B, 0x4A565D, 0x2B343A)
    }

    let metal: Metal
    let relief: Relief

    static func league(_ code: String) -> MedalStyle {
        let metal: Metal = switch code {
        case "silver": .silver
        case "gold": .gold
        case "platinum": .platinum
        case "diamond": .diamond
        case "legend": .legend
        default: .bronze
        }
        return MedalStyle(metal: metal, relief: .mountains)
    }

    static func achievement(_ code: String, rarity: String, isUnlocked: Bool) -> MedalStyle {
        let metal: Metal = switch rarity {
        case "legendary": .gold
        case "epic": .amethyst
        case "rare": .silver
        default: .bronze
        }
        return MedalStyle(metal: isUnlocked ? metal : .stone, relief: .symbol(symbols[code] ?? "rosette"))
    }

    /// The codes of xp_achievements; one added later gets the rosette.
    static let symbols = [
        "first_tour": "figure.hiking", "tours_5": "backpack.fill", "tours_20": "mountain.2.fill",
        "regions_3": "map.fill", "regions_all": "globe.asia.australia.fill", "issyk_kul": "water.waves",
        "son_kul": "moon.stars.fill", "alt_3000": "cloud.fill", "alt_4000": "triangle.fill", "alt_5000": "flag.fill",
        "lenin_peak": "crown.fill", "winter": "snowflake", "tent": "tent.fill", "reviewer": "quote.bubble.fill",
        "photographer": "camera.fill", "battle_join": "flag.2.crossed.fill", "champion": "trophy.fill",
        "group_leader": "person.3.fill", "inviter": "envelope.open.fill", "legend": "star.fill",
        "pioneer": "binoculars.fill", "region_winner": "medal.fill", "season_champion": "trophy.circle.fill",
        "season_top10": "10.circle.fill",
    ]
}

/// A medal one can turn: drag it sideways or tap it. The page still scrolls
/// under the finger. With less motion it stands still and turns only by hand.
struct Medal: View {
    let style: MedalStyle
    var size: CGFloat = 200
    /// The second line on the back, under «TOURRICON».
    var back = ""
    /// Turns once when it comes into view.
    var spinsIn = false

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.scenePhase) private var scenePhase
    @State private var spinner = Spinner()
    @State private var isSeen = false
    @State private var dragged = false
    @State private var touches = 0

    /// Kept out of SwiftUI's sight: the timeline moves it, not the state.
    private final class Spinner {
        var motion = MedalMotion()
        var last: Date?

        func step(to date: Date, tilt: (x: Double, y: Double)) -> MedalMotion {
            motion.step(last.map { date.timeIntervalSince($0) } ?? 0, tilt: tilt)
            last = date
            return motion
        }
    }

    private var isLive: Bool { isSeen && !reduceMotion && scenePhase == .active }

    var body: some View {
        TimelineView(.animation(minimumInterval: 1 / 60, paused: !isLive)) { timeline in
            let motion = isLive ? spinner.step(to: timeline.date, tilt: PhoneTilt.shared.now) : spinner.motion
            MedalBody(style: style, size: size, back: back, turn: motion.turn, nod: motion.nod, touches: touches)
        }
        .frame(width: size, height: size)
        .overlay {
            SidewaysPan(
                onMove: { step in
                    dragged = true
                    spinner.motion.isHeld = true
                    spinner.motion.drag(Double(step))
                    touches += 1
                },
                onEnd: letGo,
                onTap: { if !reduceMotion { spinner.motion.spin(); touches += 1 } }
            )
            .clipShape(Circle())
        }
        .sensoryFeedback(.selection, trigger: dragged)
        .onScreen(share: 0.2) { isSeen = $0 }
        .onAppear {
            isSeen = true
            PhoneTilt.shared.start()
            if spinsIn, !reduceMotion { spinner.motion.spin() }
        }
        .onDisappear {
            isSeen = false
            PhoneTilt.shared.stop()
            letGo()
        }
        // The time spent out of sight does not count.
        .onChange(of: isLive) { _, _ in spinner.last = nil; if !isLive { letGo() } }
        .accessibilityHidden(true)
    }

    private func letGo() {
        dragged = false
        spinner.motion.isHeld = false
        if reduceMotion { spinner.motion.speed = 0 }
    }
}

/// Takes a finger that moves sideways, and taps. An up or down move is left to
/// the page: a SwiftUI DragGesture would hold the page still under the medal.
private struct SidewaysPan: UIViewRepresentable {
    /// Points moved since the last call.
    let onMove: (CGFloat) -> Void
    let onEnd: () -> Void
    let onTap: () -> Void

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeUIView(context: Context) -> UIView {
        let view = UIView()
        view.backgroundColor = .clear
        let pan = UIPanGestureRecognizer(target: context.coordinator, action: #selector(Coordinator.pan))
        pan.maximumNumberOfTouches = 1
        pan.delegate = context.coordinator
        view.addGestureRecognizer(pan)
        view.addGestureRecognizer(UITapGestureRecognizer(target: context.coordinator, action: #selector(Coordinator.tap)))
        return view
    }

    func updateUIView(_ view: UIView, context: Context) { context.coordinator.parent = self }

    @MainActor
    final class Coordinator: NSObject, UIGestureRecognizerDelegate {
        var parent: SidewaysPan
        init(_ parent: SidewaysPan) { self.parent = parent }

        func gestureRecognizerShouldBegin(_ recognizer: UIGestureRecognizer) -> Bool {
            guard let pan = recognizer as? UIPanGestureRecognizer else { return true }
            let velocity = pan.velocity(in: pan.view)
            return abs(velocity.x) > abs(velocity.y)
        }

        @objc func pan(_ pan: UIPanGestureRecognizer) {
            switch pan.state {
            case .began, .changed:
                parent.onMove(pan.translation(in: pan.view).x)
                pan.setTranslation(.zero, in: pan.view)
            case .ended, .cancelled, .failed:
                parent.onEnd()
            default:
                break
            }
        }

        @objc func tap() { parent.onTap() }
    }
}

/// One moment of a medal: discs one behind another, each brought to its place
/// in space, so the edge has a thickness; then the side that is seen.
struct MedalBody: View {
    let style: MedalStyle
    let size: CGFloat
    var back = ""
    var turn = MedalMotion.restTurn
    var nod = MedalMotion.restNod
    /// Only to draw again when a finger turns a medal that stands still.
    var touches = 0

    var body: some View {
        let isFace = MedalMotion.showsFace(turn: turn, nod: nod)
        let half = size * 0.036
        let discs = size > 80 ? 9 : 4
        ZStack {
            // From the farthest disc to the nearest.
            ForEach(0..<discs, id: \.self) { index in
                let depth = half * (2 * CGFloat(index) / CGFloat(discs - 1) - 1)
                Circle()
                    .fill(style.metal.shade)
                    .overlay { Circle().stroke(style.metal.body.opacity(index.isMultiple(of: 2) ? 0.5 : 0), lineWidth: 1) }
                    .projectionEffect(place(depth: isFace ? depth : -depth))
            }
            if isFace {
                MedalSide(style: style, size: size, light: light) { relief }
                    .projectionEffect(place(depth: half))
            } else {
                MedalSide(style: style, size: size, light: light) { inscription }
                    .projectionEffect(place(depth: half, isBack: true))
            }
        }
        .frame(width: size, height: size)
        .compositingGroup()
        .shadow(color: .black.opacity(0.35), radius: size * 0.05, y: size * 0.04)
        .allowsHitTesting(false)
    }

    /// Where the light falls: it slides over the metal as the medal turns.
    private var light: Double { turn + nod }

    private func place(depth: CGFloat, isBack: Bool = false) -> ProjectionTransform {
        ProjectionTransform(Self.transform(size: size, turn: turn, nod: nod, depth: depth, isBack: isBack))
    }

    /// Moves a disc `depth` towards the viewer, turns it around the middle of
    /// the medal and looks at it from a little more than four sizes away.
    static func transform(size: CGFloat, turn: Double, nod: Double, depth: CGFloat, isBack: Bool = false) -> CATransform3D {
        var eye = CATransform3DIdentity
        eye.m34 = -1 / (size * 4.2)
        var result = CATransform3DMakeTranslation(-size / 2, -size / 2, 0)
        result = CATransform3DConcat(result, CATransform3DMakeTranslation(0, 0, depth))
        if isBack { result = CATransform3DConcat(result, CATransform3DMakeRotation(.pi, 0, 1, 0)) }
        result = CATransform3DConcat(result, CATransform3DMakeRotation(turn * .pi / 180, 0, 1, 0))
        result = CATransform3DConcat(result, CATransform3DMakeRotation(nod * .pi / 180, 1, 0, 0))
        result = CATransform3DConcat(result, eye)
        return CATransform3DConcat(result, CATransform3DMakeTranslation(size / 2, size / 2, 0))
    }

    @ViewBuilder private var relief: some View {
        switch style.relief {
        case .mountains:
            MedalMountains().stroke(style: StrokeStyle(lineWidth: size * 0.018, lineCap: .round, lineJoin: .round))
        case .symbol(let name):
            Image(systemName: name).font(.system(size: size * 0.38, weight: .semibold))
        }
    }

    private var inscription: some View {
        VStack(spacing: size * 0.03) {
            Text(verbatim: "TOURRICON").font(.system(size: size * 0.095, weight: .heavy))
            if !back.isEmpty {
                Text(verbatim: back).font(.system(size: size * 0.08, weight: .bold)).multilineTextAlignment(.center).lineLimit(2)
            }
        }
        .minimumScaleFactor(0.6)
        .frame(width: size * 0.7)
    }
}

/// A side of the medal: brushed metal, a rim and a raised picture.
private struct MedalSide<Raised: View>: View {
    let style: MedalStyle
    let size: CGFloat
    let light: Double
    @ViewBuilder let raised: () -> Raised

    var body: some View {
        let metal = style.metal
        let depth = max(0.6, size * 0.008)
        ZStack {
            Circle().fill(AngularGradient(
                colors: [metal.light, metal.body, metal.shade, metal.body, metal.light, metal.body, metal.shade, metal.body, metal.light],
                center: .center, angle: .degrees(light * 2.4)
            ))
            Circle().inset(by: size * 0.016).stroke(metal.body, lineWidth: size * 0.032)
            Circle().inset(by: size * 0.036).stroke(metal.shade, lineWidth: max(0.5, size * 0.008))
            if size > 80 {
                Circle().inset(by: size * 0.085)
                    .stroke(metal.light.opacity(0.7), style: StrokeStyle(lineWidth: size * 0.01, lineCap: .round, dash: [0.1, size * 0.041]))
            }
            raised().foregroundStyle(.black.opacity(0.42)).offset(x: depth, y: depth * 1.3)
            raised().foregroundStyle(metal.light)
        }
        .frame(width: size, height: size)
        // Over the disc, not in the stack: it is wider and would stretch the relief.
        .overlay { glint }
        .clipShape(Circle())
    }

    /// The glint that runs across.
    private var glint: some View {
        LinearGradient(
            stops: [.init(color: .white.opacity(0), location: 0.42), .init(color: .white.opacity(0.6), location: 0.5), .init(color: .white.opacity(0), location: 0.58)],
            startPoint: UnitPoint(x: 0, y: 0.35), endPoint: UnitPoint(x: 1, y: 0.65)
        )
        .frame(width: size * 1.8, height: size * 1.8)
        .offset(x: sin(light * 0.05) * size * 0.8)
    }
}

/// The mountains, their snow and the sun, on a 220×220 sheet.
private struct MedalMountains: Shape {
    func path(in rect: CGRect) -> Path {
        var path = Path()
        func line(_ points: [(Double, Double)], closed: Bool = false) {
            path.addLines(points.map { CGPoint(x: $0.0, y: $0.1) })
            if closed { path.closeSubpath() }
        }
        line([(44, 150), (86, 82), (104, 109), (119, 87), (176, 150)], closed: true)
        line([(72, 105), (84, 114), (92, 103), (101, 112)])
        line([(112, 98), (121, 106), (130, 99)])
        path.addEllipse(in: CGRect(x: 131, y: 53, width: 22, height: 22))
        line([(74, 168), (146, 168)])
        line([(88, 180), (132, 180)])
        let scale = rect.width / 220
        return path.applying(CGAffineTransform(scaleX: scale, y: scale).translatedBy(x: rect.minX / scale, y: rect.minY / scale))
    }
}

#Preview("Медали") {
    ScrollView {
        VStack(spacing: 30) {
            Medal(style: .league("gold"), back: "Золото", spinsIn: true)
            ForEach(["bronze", "silver", "platinum", "diamond", "legend"], id: \.self) { Medal(style: .league($0), size: 120) }
            HStack {
                ForEach(["common", "rare", "epic", "legendary"], id: \.self) {
                    MedalBody(style: .achievement("tent", rarity: $0, isUnlocked: true), size: 48)
                }
                MedalBody(style: .achievement("winter", rarity: "rare", isUnlocked: false), size: 48)
            }
        }
        .padding()
    }
    .battleScreen()
}

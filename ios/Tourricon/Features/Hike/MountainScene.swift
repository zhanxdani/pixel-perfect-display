import SwiftUI

/// The living mountains at the head of «В походе»: the sky of this hour with
/// the sun or the moon, clouds, stars, ranges, spruces and yurts, and the snow,
/// rain or fog of the forecast. Only the sky and what falls from it are drawn
/// again on every frame; the land is drawn when its light changes. The ranges
/// move at their own pace when the page scrolls.
struct MountainScene: View {
    let moment: MountainMoment
    var place = MountainPlace.jailoo
    /// 0…1: how far the sun has climbed to its place.
    var climb = 1.0
    /// False: one still picture, for a scene that lies under another.
    var isAlive = true

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.scenePhase) private var scenePhase
    @State private var isSeen = true

    private var isStill: Bool { !isAlive || reduceMotion || !isSeen || scenePhase != .active }

    var body: some View {
        ZStack {
            MountainSkyLayer(moment: moment, climb: climb, isStill: isStill).modifier(LayerShift(share: 0.35, isOff: reduceMotion))
            land(.far).modifier(LayerShift(share: 0.26, isOff: reduceMotion))
            land(.middle).modifier(LayerShift(share: 0.16, isOff: reduceMotion))
            land(.near)
            if [.snow, .rain, .fog].contains(moment.weather) {
                MountainAirLayer(moment: moment, isStill: isStill)
            }
        }
        .onScreen { isSeen = $0 }
        .onAppear { isSeen = true }
        .onDisappear { isSeen = false }
        .accessibilityHidden(true)
        .allowsHitTesting(false)
    }

    private func land(_ part: MountainLand.Part) -> some View {
        Canvas { context, size in MountainLand(moment: moment, place: place, size: size).draw(part, in: &context) }
    }

    /// Where the land begins, from the top.
    static let horizon = 0.7
}

/// A layer that lags behind the page as it scrolls up: the farther, the more.
private struct LayerShift: ViewModifier {
    let share: Double
    let isOff: Bool

    func body(content: Content) -> some View {
        content.visualEffect { [share, isOff] effect, proxy in
            let y = isOff ? 0 : proxy.frame(in: .scrollView(axis: .vertical)).minY
            return effect.offset(y: y < 0 ? -y * share : 0)
        }
    }
}

// MARK: - The sky

private struct MountainSkyLayer: View, Animatable {
    let moment: MountainMoment
    var climb: Double
    let isStill: Bool

    var animatableData: Double {
        get { climb }
        set { climb = newValue }
    }

    var body: some View {
        TimelineView(.animation(minimumInterval: 1 / 30, paused: isStill)) { timeline in
            // A short number: the sines below lose nothing on it.
            let time = timeline.date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: 86400)
            Canvas { context, size in draw(in: &context, size: size, time: time) }
        }
    }

    private func draw(in context: inout GraphicsContext, size: CGSize, time: Double) {
        let palette = MountainPalette(moment)
        let horizon = size.height * MountainScene.horizon
        context.fill(Path(CGRect(origin: .zero, size: size)), with: .linearGradient(
            Gradient(colors: [MountainPalette.color(palette.top), MountainPalette.color(palette.bottom)]),
            startPoint: .zero, endPoint: CGPoint(x: 0, y: horizon)
        ))
        stars(&context, size: size, palette: palette, time: time)

        let hour = moment.hour
        let low = hour < 8 || hour > 17.6
        let radius = max(10, size.height * 0.05)
        orb(
            &context, size: size, palette: palette,
            place: (hour - MountainMoment.dawn) / (MountainMoment.dusk - MountainMoment.dawn), radius: radius,
            color: low ? Color(red: 1, green: 0.85, blue: 0.63) : Color(red: 1, green: 0.95, blue: 0.77),
            halo: Color(red: 1, green: 0.84, blue: 0.51).opacity(0.6)
        )
        // The moon goes over the night: from dusk to dawn.
        let night = (hour - MountainMoment.dusk + 24).truncatingRemainder(dividingBy: 24)
        orb(
            &context, size: size, palette: palette,
            place: night / (24 - MountainMoment.dusk + MountainMoment.dawn), radius: radius * 0.8,
            color: Color(red: 0.93, green: 0.95, blue: 0.96), halo: Color(red: 0.82, green: 0.89, blue: 1).opacity(0.3)
        )
        clouds(&context, size: size, palette: palette, time: time)
    }

    private func stars(_ context: inout GraphicsContext, size: CGSize, palette: MountainPalette, time: Double) {
        let strength = min(1, max(0, (palette.dark - 0.42) * 3)) * max(0, 1 - palette.grey * 1.4)
        guard strength > 0 else { return }
        var random = SeededRandom(9)
        for index in 0..<90 {
            let x = random.next() * size.width
            let y = random.next() * size.height * MountainScene.horizon * 0.85
            let near = random.next()
            let twinkle = 0.35 + 0.65 * abs(sin(time * 0.9 + Double(index)))
            context.opacity = strength * twinkle * (0.4 + near * 0.6)
            let r = 0.5 + near * 0.9
            context.fill(Path(ellipseIn: CGRect(x: x - r, y: y - r, width: r * 2, height: r * 2)), with: .color(.white))
        }
        context.opacity = 1
    }

    private func orb(
        _ context: inout GraphicsContext, size: CGSize, palette: MountainPalette,
        place: Double, radius: Double, color: Color, halo: Color
    ) {
        guard (0...1).contains(place) else { return }
        let horizon = size.height * MountainScene.horizon
        let above = horizon * (0.92 - sin(place * .pi) * 0.62)
        // It comes up from behind the ranges.
        let y = above + (horizon + radius * 2 - above) * (1 - climb)
        let center = CGPoint(x: size.width * (0.08 + 0.84 * place), y: y)
        func circle(_ r: Double) -> Path {
            Path(ellipseIn: CGRect(x: center.x - r, y: center.y - r, width: r * 2, height: r * 2))
        }
        // Clouds leave only a pale spot of it.
        context.opacity = max(0, 1 - palette.grey * 1.4)
        context.fill(circle(radius * 4.5), with: .radialGradient(
            Gradient(colors: [halo, halo.opacity(0)]), center: center, startRadius: radius * 0.6, endRadius: radius * 4.5
        ))
        context.fill(circle(radius), with: .color(color))
        context.opacity = 1
    }

    private func clouds(_ context: inout GraphicsContext, size: CGSize, palette: MountainPalette, time: Double) {
        let horizon = size.height * MountainScene.horizon
        let white = palette.dark > 0.4 ? 0.1 : 0.6
        let color = MountainPalette.color(MountainPalette.mix(palette.bottom, .init(255, 255, 255), white))
        let span = size.width * 1.5
        var random = SeededRandom(54)
        context.opacity = palette.grey > 0 ? 0.4 : 0.5
        for _ in 0..<(palette.grey > 0 ? 7 : 3) {
            let y = horizon * (0.16 + random.next() * 0.42)
            let scale = 0.6 + random.next() * 0.8
            let drift = random.next() * span + time * (5 + scale * 5)
            let x = drift.truncatingRemainder(dividingBy: span) - size.width * 0.25
            var path = Path()
            for k in 0..<5 {
                let cx = x + Double(k - 2) * 20 * scale
                let cy = y - Double(k % 2) * 6 * scale
                path.addEllipse(in: CGRect(x: cx - 24 * scale, y: cy - 9 * scale, width: 48 * scale, height: 18 * scale))
            }
            context.fill(path, with: .color(color))
        }
        context.opacity = 1
    }
}

// MARK: - The land

/// The ranges, the hills, the spruces and the yurts, far to near. What stands
/// before the ranges in the other places is drawn in MountainPlaces.swift.
struct MountainLand {
    enum Part { case far, middle, near }
    typealias RGB = MountainPalette.RGB

    let moment: MountainMoment
    let place: MountainPlace
    let palette: MountainPalette
    let size: CGSize
    /// Every place has ranges of its own.
    var seed: Int { place.seed }

    init(moment: MountainMoment, place: MountainPlace = .jailoo, size: CGSize) {
        self.moment = moment
        self.place = place
        self.size = size
        palette = MountainPalette(moment)
    }

    var width: Double { size.width }
    var height: Double { size.height }
    var horizon: Double { size.height * MountainScene.horizon }
    var isWinter: Bool { moment.isWinter }

    func draw(_ part: Part, in context: inout GraphicsContext) {
        let tall = min(horizon, width * 0.74)
        switch part {
        case .far:
            range(&context, base: horizon, count: 6, tall: tall * 0.55, half: width * 0.2, far: 0.62,
                  lit: RGB(112, 140, 160), shade: RGB(84, 112, 140), snow: isWinter ? 0.7 : 0.42, seed: seed + 1)
        case .middle:
            range(&context, base: horizon + height * 0.03, count: 4, tall: tall * 0.6, half: width * 0.27, far: 0.2,
                  lit: isWinter ? RGB(150, 168, 182) : RGB(112, 128, 130),
                  shade: isWinter ? RGB(108, 130, 152) : RGB(72, 92, 102), snow: isWinter ? 0.78 : 0.4, seed: seed + 7)
        case .near:
            mist(&context)
            switch place {
            case .jailoo: jailoo(&context)
            case .summit: summit(&context)
            case .lake: lake(&context)
            case .silkRoad: silkRoad(&context)
            }
        }
    }

    private func jailoo(_ context: inout GraphicsContext) {
        let grass = isWinter ? RGB(222, 232, 238) : RGB(104, 140, 78)
        let meadow = isWinter ? RGB(196, 212, 224) : RGB(66, 108, 68)
        hills(&context, y: horizon + height * 0.03, wave: height * 0.018, color: palette.land(grass, far: 0.2), phase: Double(seed), shift: Double(seed) * 30)
        var random = SeededRandom(seed + 3)
        for _ in 0..<16 {
            let x = random.next() * width
            let tree = height * 0.17 * (0.7 + random.next() * 0.6)
            // The middle stays open for the yurts.
            if x > width * 0.24, x < width * 0.8 { continue }
            spruce(&context, x: x, y: horizon + height * (0.07 + random.next() * 0.03), tall: tree)
        }
        hills(&context, y: height * 0.85, wave: height * 0.03, color: palette.land(meadow), phase: Double(seed + 2), shift: 0)
        yurt(&context, x: width * 0.62, y: height * 0.93, half: min(height * 0.17, width * 0.17))
        yurt(&context, x: width * 0.84, y: height * 0.88, half: min(height * 0.12, width * 0.12))
    }

    /// The haze in the valley: at dawn, and thick in a fog.
    private func mist(_ context: inout GraphicsContext) {
        let isFog = moment.weather == .fog
        guard isFog || (5...8.5).contains(moment.hour) else { return }
        let color = MountainPalette.color(MountainPalette.mix(palette.bottom, RGB(255, 255, 255), 0.25))
        let box = CGRect(x: 0, y: horizon - height * 0.2, width: width, height: height * 0.28)
        context.opacity = isFog ? 0.95 : 0.4
        context.fill(Path(box), with: .linearGradient(
            Gradient(stops: [.init(color: color.opacity(0), location: 0), .init(color: color, location: 0.7), .init(color: color.opacity(0), location: 1)]),
            startPoint: CGPoint(x: 0, y: box.minY), endPoint: CGPoint(x: 0, y: box.maxY)
        ))
        context.opacity = 1
    }

    private func range(
        _ context: inout GraphicsContext, base: Double, count: Int, tall: Double, half: Double, far: Double,
        lit: RGB, shade: RGB, snow: Double, seed: Int
    ) {
        var random = SeededRandom(seed)
        for index in 0..<count {
            let place = (Double(index) + 0.15 + random.next() * 0.7) / Double(count)
            let x = width * place * 1.16 - width * 0.08
            let h = tall * (0.62 + random.next() * 0.42)
            let w = half * (0.8 + random.next() * 0.5)
            peak(&context, x: x, y: base, w: w, h: h, far: far, lit: lit, shade: shade, snow: snow, random: &random)
        }
        let foot = CGRect(x: 0, y: base - 1, width: width, height: height)
        context.fill(Path(foot), with: .color(palette.land(MountainPalette.mix(lit, shade, 0.6), far: far)))
    }

    func peak(
        _ context: inout GraphicsContext, x: Double, y: Double, w: Double, h: Double, far: Double,
        lit: RGB, shade: RGB, snow: Double, random: inout SeededRandom
    ) {
        var left: [CGPoint] = [], right: [CGPoint] = [], ridge: [CGPoint] = []
        for step in 1..<5 {
            let t = Double(step) / 5
            let level = y - h * (1 - t)
            left.append(CGPoint(x: x - w * t + (random.next() - 0.5) * w * 0.07, y: level + (random.next() - 0.3) * h * 0.07))
            right.append(CGPoint(x: x + w * t + (random.next() - 0.5) * w * 0.07, y: level + (random.next() - 0.3) * h * 0.07))
            let zigzag = step.isMultiple(of: 2) ? -0.06 : 0.06
            ridge.append(CGPoint(x: x + w * (zigzag + 0.13 * t) + (random.next() - 0.5) * w * 0.05, y: level))
        }
        let top = CGPoint(x: x, y: y - h)
        var whole = Path()
        whole.move(to: CGPoint(x: x - w, y: y))
        left.reversed().forEach { whole.addLine(to: $0) }
        whole.addLine(to: top)
        right.forEach { whole.addLine(to: $0) }
        whole.addLine(to: CGPoint(x: x + w, y: y))
        whole.closeSubpath()
        // The side away from the light, beyond a crooked ridge.
        var dark = Path()
        dark.move(to: top)
        right.forEach { dark.addLine(to: $0) }
        dark.addLine(to: CGPoint(x: x + w, y: y))
        dark.addLine(to: CGPoint(x: x + w * 0.1, y: y))
        ridge.reversed().forEach { dark.addLine(to: $0) }
        dark.closeSubpath()
        context.fill(whole, with: .color(palette.land(lit, far: far)))
        context.fill(dark, with: .color(palette.land(shade, far: far)))

        // The snow cap ends in teeth.
        let edge = y - h + h * snow
        let reach = w * snow * 1.25
        var cap = Path()
        cap.move(to: CGPoint(x: x - w, y: y - h - 2))
        cap.addLine(to: CGPoint(x: x + w, y: y - h - 2))
        for tooth in 0...9 {
            let drop = h * (0.05 + random.next() * 0.05)
            cap.addLine(to: CGPoint(x: x + reach - 2 * reach * Double(tooth) / 9, y: edge + (tooth.isMultiple(of: 2) ? drop : -drop)))
        }
        cap.closeSubpath()
        for (side, color) in [(whole, RGB(250, 252, 255)), (dark, RGB(168, 196, 222))] {
            context.drawLayer { layer in
                layer.clip(to: side)
                layer.fill(cap, with: .color(palette.land(color, far: far * 0.6)))
            }
        }
    }

    func hills(_ context: inout GraphicsContext, y: Double, wave: Double, color: Color, phase: Double, shift: Double) {
        var path = Path()
        path.move(to: CGPoint(x: 0, y: height))
        for x in stride(from: 0, through: width + 8, by: 8) {
            let u = (x + shift) / max(1, width)
            path.addLine(to: CGPoint(x: x, y: y + sin(u * 5 + phase) * wave + sin(u * 11 + phase * 2) * wave * 0.4))
        }
        path.addLine(to: CGPoint(x: width + 8, y: height))
        path.closeSubpath()
        context.fill(path, with: .color(color))
    }

    private func spruce(_ context: inout GraphicsContext, x: Double, y: Double, tall: Double) {
        let light = palette.land(isWinter ? RGB(150, 180, 182) : RGB(44, 98, 74), far: 0.1)
        let shade = palette.land(isWinter ? RGB(84, 122, 128) : RGB(22, 66, 56), far: 0.1)
        for tier in 0..<3 {
            let t = y - tall * (0.28 + Double(tier) * 0.24)
            let half = tall * (0.24 - Double(tier) * 0.055)
            let tip = CGPoint(x: x, y: t - tall * 0.3)
            let foot = t + tall * 0.1
            context.fill(Path { $0.addLines([tip, CGPoint(x: x + half, y: foot), CGPoint(x: x - half, y: foot)]) }, with: .color(light))
            context.fill(Path { $0.addLines([tip, CGPoint(x: x + half, y: foot), CGPoint(x: x + half * 0.15, y: foot)]) }, with: .color(shade))
        }
    }

    private func yurt(_ context: inout GraphicsContext, x: Double, y: Double, half z: Double) {
        func box(_ left: Double, _ top: Double, _ w: Double, _ h: Double) -> Path {
            Path(CGRect(x: x + left * z, y: y + top * z, width: w * z, height: h * z))
        }
        func at(_ dx: Double, _ dy: Double) -> CGPoint { CGPoint(x: x + dx * z, y: y + dy * z) }
        context.fill(box(-1, -0.62, 2, 0.62), with: .color(palette.land(RGB(238, 230, 210))))
        var roof = Path()
        roof.move(to: at(-1.06, -0.6))
        roof.addQuadCurve(to: at(-0.2, -1.3), control: at(-0.6, -1.25))
        roof.addLine(to: at(0.2, -1.3))
        roof.addQuadCurve(to: at(1.06, -0.6), control: at(0.6, -1.25))
        roof.closeSubpath()
        context.fill(roof, with: .color(palette.land(RGB(252, 247, 234))))
        var shade = Path()
        shade.move(to: at(0.3, 0))
        shade.addLine(to: at(0.3, -0.6))
        shade.addLine(to: at(0.1, -1.3))
        shade.addLine(to: at(0.2, -1.3))
        shade.addQuadCurve(to: at(1.06, -0.6), control: at(0.6, -1.25))
        shade.addLine(to: at(1, 0))
        shade.closeSubpath()
        context.fill(shade, with: .color(Color(red: 0.08, green: 0.16, blue: 0.2).opacity(0.16)))
        // The felt band, the door and the ring of the roof.
        let red = palette.land(RGB(186, 58, 48))
        context.fill(box(-1.03, -0.66, 2.06, 0.1), with: .color(red))
        context.fill(box(-0.24, -0.55, 0.44, 0.55), with: .color(red))
        context.fill(box(-0.2, -1.36, 0.4, 0.09), with: .color(palette.land(RGB(120, 90, 64))))
        guard palette.dark > 0.3 else { return }
        // The stove inside lights the evening.
        let fire = Color(red: 1, green: 0.75, blue: 0.35)
        context.opacity = palette.dark
        context.fill(box(-2, -2, 4, 4), with: .radialGradient(
            Gradient(colors: [fire.opacity(0.7), fire.opacity(0)]), center: at(0, -0.2), startRadius: 2, endRadius: z * 1.5
        ))
        context.opacity = 1
    }
}

// MARK: - What falls

/// Snow, rain or drifting fog over the whole scene.
private struct MountainAirLayer: View {
    let moment: MountainMoment
    let isStill: Bool

    var body: some View {
        TimelineView(.animation(minimumInterval: 1 / 30, paused: isStill)) { timeline in
            let time = timeline.date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: 86400)
            Canvas { context, size in
                switch moment.weather {
                case .snow: snow(&context, size: size, time: time)
                case .rain: rain(&context, size: size, time: time)
                case .fog: fog(&context, size: size, time: time)
                case .clear, .cloudy: break
                }
            }
        }
    }

    /// `value` brought into 0..<span.
    private func wrap(_ value: Double, _ span: Double) -> Double {
        let rest = value.truncatingRemainder(dividingBy: span)
        return rest < 0 ? rest + span : rest
    }

    private func snow(_ context: inout GraphicsContext, size: CGSize, time: Double) {
        var random = SeededRandom(77)
        for index in 0..<90 {
            let near = 0.4 + random.next() * 0.6
            let x = wrap(random.next() * size.width * 1.2 + sin(time + Double(index)) * 14, size.width * 1.2)
            let y = wrap(random.next() * size.height + time * 28 * near, size.height)
            let r = 0.7 + near * 1.5
            context.fill(Path(ellipseIn: CGRect(x: x - r, y: y - r, width: r * 2, height: r * 2)), with: .color(.white.opacity(0.35 + near * 0.55)))
        }
    }

    private func rain(_ context: inout GraphicsContext, size: CGSize, time: Double) {
        var random = SeededRandom(77)
        for _ in 0..<100 {
            let near = 0.4 + random.next() * 0.6
            let x = wrap(random.next() * size.width * 1.2 - time * 60 * near, size.width * 1.2)
            let y = wrap(random.next() * size.height + time * 480 * near, size.height)
            let drop = Path { path in
                path.move(to: CGPoint(x: x, y: y))
                path.addLine(to: CGPoint(x: x - 3, y: y + 13 * near))
            }
            context.stroke(drop, with: .color(Color(red: 0.86, green: 0.93, blue: 0.96).opacity(0.2 + near * 0.35)), lineWidth: 1.1)
        }
    }

    private func fog(_ context: inout GraphicsContext, size: CGSize, time: Double) {
        let palette = MountainPalette(moment)
        let color = MountainPalette.color(MountainPalette.mix(palette.bottom, .init(255, 255, 255), 0.3))
        for index in 0..<3 {
            let x = size.width * (0.5 + sin(time * 0.14 + Double(index) * 2.1) * 0.35)
            let y = size.height * (MountainScene.horizon + 0.02 + Double(index) * 0.1)
            let reach = size.width * 0.62
            context.drawLayer { layer in
                layer.opacity = 0.6
                layer.translateBy(x: x, y: y)
                layer.scaleBy(x: 1, y: 0.24)
                layer.fill(
                    Path(ellipseIn: CGRect(x: -reach, y: -reach, width: reach * 2, height: reach * 2)),
                    with: .radialGradient(Gradient(colors: [color, color.opacity(0)]), center: .zero, startRadius: 4, endRadius: reach)
                )
            }
        }
    }
}

#Preview("Горы") {
    ScrollView {
        ForEach([
            MountainMoment(hour: 7), MountainMoment(hour: 13), MountainMoment(hour: 18.9), MountainMoment(hour: 23, isWinter: true),
            MountainMoment(hour: 12, weather: .snow, isWinter: true), MountainMoment(hour: 15, weather: .rain), MountainMoment(hour: 9, weather: .fog),
        ], id: \.hour) { MountainScene(moment: $0).frame(height: 220).clipShape(RoundedRectangle(cornerRadius: 20)) }
    }
}

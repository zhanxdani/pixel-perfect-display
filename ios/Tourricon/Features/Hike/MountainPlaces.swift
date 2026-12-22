import SwiftUI

/// What stands before the ranges of `MountainScene`.
enum MountainPlace: Equatable {
    /// A summer pasture with yurts and spruces.
    case jailoo
    /// A snowy top with a flag, above the clouds.
    case summit
    /// A lake with a sail.
    case lake
    /// The steppe with the Burana tower and a caravan.
    case silkRoad

    var seed: Int {
        switch self {
        case .jailoo: 4
        case .summit: 12
        case .lake: 40
        case .silkRoad: 86
        }
    }
}

/// The places other than the pasture (docs/ios-quiz.md). They are drawn in the
/// light of the same palette, so an evening is an evening everywhere.
extension MountainLand {
    // MARK: - The summit

    func summit(_ context: inout GraphicsContext) {
        clouds(&context, y: horizon - height * 0.01, tall: height * 0.05, white: 0.45, seed: seed + 21)
        var random = SeededRandom(seed + 22)
        let lit = isWinter ? RGB(160, 176, 190) : RGB(126, 134, 140)
        let shade = isWinter ? RGB(104, 124, 146) : RGB(70, 84, 98)
        peak(&context, x: width * 0.04, y: height * 1.02, w: width * 0.5, h: height * 0.3, far: 0.1, lit: lit, shade: shade, snow: 0.5, random: &random)
        let top = CGPoint(x: width * 0.6, y: height * 0.5)
        peak(&context, x: top.x, y: height * 1.04, w: width * 0.62, h: height * 1.04 - top.y, far: 0, lit: lit, shade: shade, snow: 0.42, random: &random)
        flag(&context, at: top, tall: min(height * 0.11, width * 0.16))
        clouds(&context, y: height * 0.95, tall: height * 0.07, white: 0.6, seed: seed + 23)
    }

    private func clouds(_ context: inout GraphicsContext, y: Double, tall: Double, white: Double, seed: Int) {
        let color = MountainPalette.color(MountainPalette.mix(palette.bottom, RGB(255, 255, 255) * (1 - palette.dark * 0.7), white))
        var random = SeededRandom(seed)
        var path = Path(CGRect(x: 0, y: y, width: width, height: height))
        for index in 0..<11 {
            let x = width * (Double(index) - 0.3 + random.next() * 0.6) / 10
            let half = width * (0.08 + random.next() * 0.07)
            let high = tall * (0.5 + random.next() * 0.6)
            path.addEllipse(in: CGRect(x: x - half, y: y - high, width: half * 2, height: high * 2.2))
        }
        context.fill(path, with: .linearGradient(
            Gradient(colors: [color, color.opacity(0.55)]), startPoint: CGPoint(x: 0, y: y - tall), endPoint: CGPoint(x: 0, y: y + tall * 4)
        ))
    }

    private func flag(_ context: inout GraphicsContext, at foot: CGPoint, tall: Double) {
        let pole = Path { path in
            path.move(to: CGPoint(x: foot.x, y: foot.y + tall * 0.1))
            path.addLine(to: CGPoint(x: foot.x, y: foot.y - tall))
        }
        context.stroke(pole, with: .color(palette.land(RGB(92, 70, 52))), style: StrokeStyle(lineWidth: max(1.5, tall * 0.05), lineCap: .round))
        var cloth = Path()
        cloth.move(to: CGPoint(x: foot.x, y: foot.y - tall))
        cloth.addQuadCurve(to: CGPoint(x: foot.x + tall * 0.8, y: foot.y - tall * 0.82), control: CGPoint(x: foot.x + tall * 0.4, y: foot.y - tall * 1.14))
        cloth.addQuadCurve(to: CGPoint(x: foot.x, y: foot.y - tall * 0.5), control: CGPoint(x: foot.x + tall * 0.34, y: foot.y - tall * 0.52))
        cloth.closeSubpath()
        context.fill(cloth, with: .color(palette.land(RGB(214, 52, 44))))
    }

    // MARK: - The lake

    func lake(_ context: inout GraphicsContext) {
        let shore = isWinter ? RGB(206, 218, 228) : RGB(112, 142, 96)
        hills(&context, y: horizon + height * 0.012, wave: height * 0.012, color: palette.land(shore, far: 0.4), phase: Double(seed), shift: 40)
        let edge = horizon + height * 0.035
        let far = MountainPalette.mix(palette.bottom, RGB(74, 170, 186), 0.5)
        context.fill(Path(CGRect(x: 0, y: edge, width: width, height: height - edge)), with: .linearGradient(
            Gradient(colors: [palette.land(far), palette.land(RGB(20, 112, 138))]),
            startPoint: CGPoint(x: 0, y: edge), endPoint: CGPoint(x: 0, y: height)
        ))
        glitter(&context, edge: edge)
        sail(&context, x: width * 0.7, y: edge + (height - edge) * 0.42, z: min(height * 0.12, width * 0.17))
        let sand = isWinter ? RGB(226, 234, 240) : RGB(222, 198, 148)
        hills(&context, y: height * 0.965, wave: height * 0.022, color: palette.land(sand), phase: 2.4, shift: 0)
    }

    /// Short strokes of light: many under the sun or the moon, few elsewhere.
    private func glitter(_ context: inout GraphicsContext, edge: Double) {
        let hour = moment.hour
        let isDay = (MountainMoment.dawn...MountainMoment.dusk).contains(hour)
        let night = (hour - MountainMoment.dusk + 24).truncatingRemainder(dividingBy: 24)
        let place = isDay
            ? (hour - MountainMoment.dawn) / (MountainMoment.dusk - MountainMoment.dawn)
            : night / (24 - MountainMoment.dusk + MountainMoment.dawn)
        let sun = width * (0.08 + 0.84 * place)
        let light = hour < 8 || (17.6...MountainMoment.dusk).contains(hour) ? Color(red: 1, green: 0.86, blue: 0.64) : .white
        var random = SeededRandom(seed + 31)
        for index in 0..<74 {
            let depth = random.next()
            let y = edge + (height - edge) * depth * 0.9 + 2
            let isUnder = index < 40
            let x = isUnder ? sun + (random.next() - 0.5) * width * (0.06 + depth * 0.26) : random.next() * width
            let half = width * (0.008 + depth * 0.03) * (0.6 + random.next())
            let stroke = Path { $0.move(to: CGPoint(x: x - half, y: y)); $0.addLine(to: CGPoint(x: x + half, y: y)) }
            context.stroke(
                stroke, with: .color(light.opacity(isUnder ? 0.6 - depth * 0.25 : 0.18)),
                style: StrokeStyle(lineWidth: 0.8 + depth * 1.4, lineCap: .round)
            )
        }
    }

    private func sail(_ context: inout GraphicsContext, x: Double, y: Double, z: Double) {
        func at(_ dx: Double, _ dy: Double) -> CGPoint { CGPoint(x: x + dx * z, y: y + dy * z) }
        // What the water gives back.
        context.fill(Path { $0.addLines([at(-0.42, 0.2), at(0.46, 0.2), at(0.1, 0.8), at(-0.12, 0.8)]) }, with: .color(.white.opacity(0.14)))
        context.fill(Path { $0.addLines([at(0.03, -1.1), at(0.03, -0.06), at(0.56, -0.06)]) }, with: .color(palette.land(RGB(252, 250, 244))))
        context.fill(Path { $0.addLines([at(-0.03, -0.96), at(-0.03, -0.06), at(-0.42, -0.06)]) }, with: .color(palette.land(RGB(206, 66, 52))))
        var hull = Path()
        hull.move(to: at(-0.56, 0))
        hull.addLine(to: at(0.62, 0))
        hull.addQuadCurve(to: at(0.34, 0.22), control: at(0.54, 0.2))
        hull.addLine(to: at(-0.36, 0.22))
        hull.addQuadCurve(to: at(-0.56, 0), control: at(-0.52, 0.18))
        context.fill(hull, with: .color(palette.land(RGB(110, 72, 46))))
    }

    // MARK: - The Silk Road

    func silkRoad(_ context: inout GraphicsContext) {
        let far = isWinter ? RGB(220, 228, 234) : RGB(190, 172, 112)
        let near = isWinter ? RGB(202, 214, 224) : RGB(166, 138, 84)
        hills(&context, y: horizon + height * 0.02, wave: height * 0.014, color: palette.land(far, far: 0.25), phase: Double(seed), shift: 90)
        hills(&context, y: height * 0.8, wave: height * 0.02, color: palette.land(far), phase: 1.2, shift: 20)
        tower(&context, x: width * 0.74, y: height * 0.86, tall: min(height * 0.36, width * 0.56))
        // The caravan goes over the near hill.
        hills(&context, y: height * 0.9, wave: height * 0.018, color: palette.land(near), phase: 3, shift: 0)
        let z = min(width * 0.17, height * 0.13)
        for index in 0..<3 {
            camel(&context, x: width * (0.13 + Double(index) * 0.18), y: height * (0.915 - Double(index) * 0.004), z: z)
        }
    }

    /// Burana: a round tower of bands of brick, its top lost in an earthquake.
    private func tower(_ context: inout GraphicsContext, x: Double, y: Double, tall: Double) {
        func at(_ dx: Double, _ dy: Double) -> CGPoint { CGPoint(x: x + dx * tall, y: y + dy * tall) }
        /// Half of the width at a height, 0…1.
        func half(_ level: Double) -> Double { 0.2 - level * 0.06 }
        let brick = RGB(202, 146, 100)
        context.fill(Path { $0.addLines([at(-0.27, 0), at(-0.25, -0.16), at(0.25, -0.16), at(0.27, 0)]) }, with: .color(palette.land(RGB(180, 126, 86))))
        let body = Path { path in
            path.addLines([
                at(-half(0.1), -0.14), at(-half(1), -0.97), at(-0.08, -1), at(-0.03, -0.96), at(0.05, -0.99), at(half(1), -0.94), at(half(0.1), -0.14),
            ])
        }
        context.fill(body, with: .color(palette.land(brick)))
        context.drawLayer { layer in
            layer.clip(to: body)
            for band in 0..<6 {
                let level = 0.24 + Double(band) * 0.13
                let wide = band.isMultiple(of: 2)
                let line = Path { path in
                    // A round wall seen from below: its bands bend upwards.
                    path.move(to: at(-half(level) - 0.02, -level))
                    path.addQuadCurve(to: at(half(level) + 0.02, -level), control: at(0, -level - 0.045))
                }
                layer.stroke(line, with: .color(palette.land(RGB(146, 92, 60))), style: StrokeStyle(lineWidth: tall * (wide ? 0.03 : 0.012), dash: wide ? [tall * 0.028, tall * 0.014] : []))
            }
            layer.fill(Path(CGRect(x: x + tall * 0.04, y: y - tall * 1.1, width: tall, height: tall * 1.2)), with: .linearGradient(
                Gradient(colors: [.black.opacity(0), .black.opacity(0.3)]), startPoint: at(0.04, 0), endPoint: at(0.2, 0)
            ))
        }
        let door = Path { path in
            path.move(to: at(-0.035, -0.2))
            path.addLine(to: at(-0.035, -0.28))
            path.addQuadCurve(to: at(0.035, -0.28), control: at(0, -0.34))
            path.addLine(to: at(0.035, -0.2))
            path.closeSubpath()
        }
        context.fill(door, with: .color(palette.land(RGB(74, 46, 34))))
    }

    /// A Bactrian camel with a load, walking right; `z` is its length.
    private func camel(_ context: inout GraphicsContext, x: Double, y: Double, z: Double) {
        func at(_ dx: Double, _ dy: Double) -> CGPoint { CGPoint(x: x + dx * z, y: y + dy * z) }
        let wool = palette.land(RGB(128, 84, 50))
        for (top, foot) in [(-0.33, -0.38), (-0.25, -0.2), (0.2, 0.15), (0.29, 0.34)] {
            let leg = Path { $0.move(to: at(top, -0.3)); $0.addLine(to: at(foot, 0)) }
            context.stroke(leg, with: .color(wool), style: StrokeStyle(lineWidth: z * 0.065, lineCap: .round))
        }
        var body = Path()
        body.move(to: at(-0.42, -0.4))
        body.addQuadCurve(to: at(-0.1, -0.5), control: at(-0.27, -0.86))
        body.addQuadCurve(to: at(0.2, -0.46), control: at(0.06, -0.88))
        body.addQuadCurve(to: at(0.44, -0.72), control: at(0.4, -0.36))
        body.addQuadCurve(to: at(0.5, -0.82), control: at(0.44, -0.82))
        body.addLine(to: at(0.66, -0.75))
        body.addLine(to: at(0.64, -0.68))
        body.addLine(to: at(0.54, -0.68))
        body.addQuadCurve(to: at(0.32, -0.24), control: at(0.52, -0.3))
        body.addQuadCurve(to: at(-0.34, -0.24), control: at(0, -0.18))
        body.addQuadCurve(to: at(-0.42, -0.4), control: at(-0.46, -0.3))
        context.fill(body, with: .color(wool))
        // The load between the humps.
        let load = Path(roundedRect: CGRect(x: x - z * 0.17, y: y - z * 0.6, width: z * 0.19, height: z * 0.36), cornerRadius: z * 0.05)
        context.fill(load, with: .color(palette.land(RGB(190, 58, 48))))
    }
}

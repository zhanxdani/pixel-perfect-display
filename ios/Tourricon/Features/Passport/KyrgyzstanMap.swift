import SwiftUI

/// One region of the battle map (KyrgyzstanMapData.swift, generated from the
/// site's src/lib/battleMap.ts): an oblast's outline, or a city's circle.
struct KyrgyzstanMapRegion: Sendable {
    let code: String
    /// Where its label goes, in map units (1000 × 502).
    let label: (x: Double, y: Double)
    /// Outlines as x, y, x, y… in map units.
    let rings: [[Int]]
    /// A city: centre and radius.
    let circle: (x: Double, y: Double, r: Double)?

    init(code: String, label: (Double, Double), rings: [[Int]]) {
        self.code = code
        self.label = label
        self.rings = rings
        circle = nil
    }

    init(code: String, label: (Double, Double), circle: (Double, Double, Double)) {
        self.code = code
        self.label = label
        rings = []
        self.circle = circle
    }

    var isCity: Bool { circle != nil }
}

/// The region's shape fitted into the map's frame.
struct KyrgyzstanRegionShape: Shape {
    let region: KyrgyzstanMapRegion

    func path(in rect: CGRect) -> Path {
        let scale = min(rect.width / KyrgyzstanMapData.width, rect.height / KyrgyzstanMapData.height)
        func point(_ x: Double, _ y: Double) -> CGPoint {
            CGPoint(x: rect.minX + x * scale, y: rect.minY + y * scale)
        }
        var path = Path()
        if let circle = region.circle {
            let center = point(circle.x, circle.y)
            // A city stays big enough to tap however small the map is drawn.
            let radius = max(circle.r * scale * 0.55, 9)
            path.addEllipse(in: CGRect(x: center.x - radius, y: center.y - radius, width: radius * 2, height: radius * 2))
            return path
        }
        for ring in region.rings where ring.count >= 4 {
            path.move(to: point(Double(ring[0]), Double(ring[1])))
            var index = 2
            while index + 1 < ring.count {
                path.addLine(to: point(Double(ring[index]), Double(ring[index + 1])))
                index += 2
            }
            path.closeSubpath()
        }
        return path
    }
}

/// Kyrgyzstan by battle regions: the oblasts, the two cities over them, and
/// the OpenStreetMap credit the outlines need (ODbL).
struct KyrgyzstanMap: View {
    /// The colour of each region.
    var fill: (String) -> Color
    /// A region drawn with a thicker edge: one's own in the season.
    var outlined: String?
    var selected: String?
    var onTap: ((String) -> Void)?

    static let attribution = "© OpenStreetMap contributors, ODbL"

    var body: some View {
        VStack(alignment: .trailing, spacing: 4) {
            ZStack {
                // Oblasts first, the cities' circles on top of them.
                ForEach(KyrgyzstanMapData.regions.sorted { !$0.isCity && $1.isCity }, id: \.code) { region in
                    let shape = KyrgyzstanRegionShape(region: region)
                    shape
                        .fill(fill(region.code))
                        .overlay {
                            shape.stroke(
                                region.code == selected || region.code == outlined ? Color.primary : Color.primary.opacity(0.25),
                                lineWidth: region.code == selected ? 2.5 : (region.code == outlined ? 2 : 0.8)
                            )
                        }
                        .contentShape(shape)
                        .onTapGesture { onTap?(region.code) }
                        .accessibilityElement()
                        .accessibilityLabel(Text(verbatim: BattleRegions.name(region.code)))
                        .accessibilityAddTraits(onTap == nil ? [] : .isButton)
                }
            }
            .aspectRatio(KyrgyzstanMapData.width / KyrgyzstanMapData.height, contentMode: .fit)
            .animation(Motion.spring, value: selected)
            Text(verbatim: Self.attribution)
                .font(.caption2)
                .foregroundStyle(.tertiary)
        }
    }
}

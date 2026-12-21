import SwiftUI
import UIKit

/// The paper of the passport's pages, cream in both themes as real paper is.
struct PassportPaper: View {
    static let paper = Color(red: 0.965, green: 0.941, blue: 0.875)    // #F6F0DF
    static let ink = Color(red: 0.165, green: 0.173, blue: 0.157)      // #2A2C28
    static let secondaryInk = Color(red: 0.333, green: 0.345, blue: 0.306) // #55584E
    static let accent = Color(red: 0.047, green: 0.353, blue: 0.373)   // #0C5A5F

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: Theme.Radius.card, style: .continuous)
        shape.fill(Self.paper)
            .overlay { PaperOrnament().stroke(Self.accent.opacity(0.09), lineWidth: 1.5).clipShape(shape) }
            .overlay { shape.stroke(.black.opacity(0.08), lineWidth: 0.5) }
    }
}

/// The felt pattern of four horns, over the whole paper.
private struct PaperOrnament: Shape {
    func path(in rect: CGRect) -> Path {
        let side: CGFloat = 80
        var tile = Path()
        for (sx, sy) in [(1.0, -1.0), (-1.0, -1.0), (1.0, 1.0), (-1.0, 1.0)] {
            func at(_ x: CGFloat, _ y: CGFloat) -> CGPoint { CGPoint(x: 40 + sx * x, y: 40 + sy * y) }
            tile.move(to: at(0, 0))
            tile.addCurve(to: at(21, 29), control1: at(0, 17), control2: at(8, 29))
            tile.addCurve(to: at(33, 10), control1: at(33, 29), control2: at(39, 17))
            tile.addCurve(to: at(21, 14), control1: at(28, 4), control2: at(21, 7))
        }
        var path = Path()
        for x in stride(from: rect.minX, to: rect.maxX, by: side) {
            for y in stride(from: rect.minY, to: rect.maxY, by: side) {
                path.addPath(tile, transform: CGAffineTransform(translationX: x, y: y))
            }
        }
        return path
    }
}

/// The picture and the ink of a stamp, by the kind of the visit.
enum StampMotif: Equatable {
    case peak, lake, yurt, forest
    case symbol(String)

    init(_ stamp: PassportStamp) {
        self = switch stamp.kind {
        case "peak": .peak
        case "lake": .lake
        case "multiday": .forest
        case "pass", "tent", "winter": .symbol(stamp.symbol)
        // A tour: the yurt.
        default: .yurt
        }
    }

    /// Each at least 4.5:1 on the paper.
    var ink: Color {
        switch self {
        case .peak: Color(red: 0.059, green: 0.373, blue: 0.451)
        case .lake: Color(red: 0.114, green: 0.310, blue: 0.576)
        case .yurt: Color(red: 0.553, green: 0.141, blue: 0.212)
        case .forest: Color(red: 0.165, green: 0.384, blue: 0.220)
        case .symbol: Color(red: 0.600, green: 0.225, blue: 0.130)
        }
    }

    /// The lines of the picture on a 160×160 sheet; nil for an SF Symbol.
    var path: Path? {
        func lines(_ path: inout Path, _ points: [(Double, Double)], closed: Bool = false) {
            path.addLines(points.map { CGPoint(x: $0.0, y: $0.1) })
            if closed { path.closeSubpath() }
        }
        var path = Path()
        switch self {
        case .peak:
            lines(&path, [(36, 126), (66, 76), (79, 96), (90, 80), (124, 126)], closed: true)
            lines(&path, [(56, 93), (64, 99), (70, 91), (76, 97)])
            lines(&path, [(84, 90), (90, 95), (97, 90)])
        case .lake:
            lines(&path, [(40, 104), (62, 72), (78, 92), (90, 78), (120, 104)], closed: true)
            lines(&path, [(42, 114), (118, 114)])
            lines(&path, [(52, 123), (108, 123)])
        case .yurt:
            path.move(to: CGPoint(x: 46, y: 126))
            path.addLine(to: CGPoint(x: 46, y: 100))
            path.addCurve(to: CGPoint(x: 80, y: 76), control1: CGPoint(x: 56, y: 84), control2: CGPoint(x: 68, y: 76))
            path.addCurve(to: CGPoint(x: 114, y: 100), control1: CGPoint(x: 92, y: 76), control2: CGPoint(x: 104, y: 84))
            path.addLine(to: CGPoint(x: 114, y: 126))
            path.closeSubpath()
            lines(&path, [(46, 102), (114, 102)])
            lines(&path, [(72, 126), (72, 106), (88, 106), (88, 126)])
        case .forest:
            lines(&path, [(80, 62), (94, 86), (86, 86), (100, 108), (60, 108), (74, 86), (66, 86)], closed: true)
            lines(&path, [(80, 108), (80, 122)])
            for x in [48.0, 112.0] {
                lines(&path, [(x, 84), (x + 9, 100), (x + 4, 100), (x + 13, 114), (x - 12, 114), (x - 3, 100), (x - 8, 100)], closed: true)
            }
        case .symbol:
            return nil
        }
        return path
    }
}

/// Letters set around a circle, the middle of the word at the top.
enum RingText {
    struct Letter: Equatable {
        let text: String
        /// Degrees from the top, clockwise.
        let angle: Double
    }

    /// The letters and the size of their font: a long name is set smaller, and
    /// cut when even that does not fit into `arc` degrees.
    static func layout(_ text: String, size: CGFloat, radius: CGFloat, arc: Double = 250) -> (letters: [Letter], size: CGFloat) {
        let room = radius * arc * .pi / 180
        var letters = Array(text.uppercased())
        func widths(_ size: CGFloat) -> [CGFloat] {
            let font = UIFont.systemFont(ofSize: size, weight: .bold)
            return letters.map { (String($0) as NSString).size(withAttributes: [.font: font]).width + size * 0.08 }
        }
        var size = size
        let long = widths(size).reduce(0, +)
        if long > room { size *= max(0.65, room / long) }
        if widths(size).reduce(0, +) > room + 0.5 {
            letters.append("…")
            while letters.count > 2, widths(size).reduce(0, +) > room { letters.remove(at: letters.count - 2) }
        }
        let each = widths(size)
        var at = -each.reduce(0, +) / 2
        let placed = zip(letters, each).map { letter, width in
            defer { at += width }
            return Letter(text: String(letter), angle: Double((at + width / 2) / radius) * 180 / .pi)
        }
        return (placed, size)
    }
}

/// The ink of one stamp: two rings, the name around, the picture and the date.
struct StampMark: View {
    let stamp: PassportStamp
    var size: CGFloat = 118

    var body: some View {
        let motif = StampMotif(stamp)
        let unit = size / 160
        let ring = RingText.layout(stamp.name, size: 14 * unit, radius: 58 * unit)
        ZStack {
            Circle().inset(by: 5 * unit).stroke(lineWidth: 4 * unit)
            Circle().inset(by: 30 * unit).stroke(style: StrokeStyle(lineWidth: 1.5 * unit, dash: [3 * unit, 4 * unit]))
            if let path = motif.path {
                path.applying(CGAffineTransform(a: 0.72, b: 0, c: 0, d: 0.72, tx: 22.4, ty: 3).concatenating(.init(scaleX: unit, y: unit)))
                    .stroke(style: StrokeStyle(lineWidth: 2.6 * unit, lineCap: .round, lineJoin: .round))
            } else if case .symbol(let name) = motif {
                Image(systemName: name).font(.system(size: 36 * unit, weight: .semibold)).offset(y: -10 * unit)
            }
            Text(verbatim: PassportDates.short(stamp.first_at))
                .font(.system(size: 13 * unit, weight: .bold).monospacedDigit())
                .offset(y: 30 * unit)
            ForEach(Array(ring.letters.enumerated()), id: \.offset) { _, letter in
                Text(verbatim: letter.text)
                    .font(.system(size: ring.size, weight: .bold))
                    .fixedSize()
                    .offset(y: -62 * unit + ring.size * 0.1)
                    .rotationEffect(.degrees(letter.angle))
            }
        }
        .foregroundStyle(motif.ink)
        .frame(width: size, height: size)
        .opacity(0.9)
        .rotationEffect(.degrees(Self.tilt(stamp.key)))
    }

    /// The same tilt for the same place every time.
    static func tilt(_ key: String) -> Double {
        let sum = key.unicodeScalars.reduce(0) { ($0 &* 31 &+ Int($1.value)) & 0xFFFF }
        return Double(sum % 17) - 8
    }
}

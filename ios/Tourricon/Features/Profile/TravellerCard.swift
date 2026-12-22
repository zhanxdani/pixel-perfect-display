import SwiftUI

/// The cover of a traveller's profile: one of the site's four (COVER_CLASS in
/// src/lib/social.ts).
enum TravellerCover: String, CaseIterable, Identifiable {
    case teal, lake, sunset, gold

    init(_ stored: String?) { self = stored.flatMap(TravellerCover.init(rawValue:)) ?? .teal }

    var id: String { rawValue }

    var gradient: LinearGradient {
        let (top, bottom): (UInt32, UInt32) = switch self {
        case .teal: (0x168A91, 0x0B5156)
        case .lake: (0x5FD3D9, 0x0F6E74)
        case .sunset: (0xFDBA74, 0xC2410C)
        case .gold: (0xF7DC7A, 0xA27C0E)
        }
        return LinearGradient(colors: [Self.color(top), Self.color(bottom)], startPoint: .topLeading, endPoint: .bottomTrailing)
    }

    private static func color(_ hex: UInt32) -> Color {
        Color(
            red: Double((hex >> 16) & 0xFF) / 255, green: Double((hex >> 8) & 0xFF) / 255, blue: Double(hex & 0xFF) / 255
        )
    }
}

/// The cover with two ridges of mountains at its foot.
struct CoverBand: View {
    let cover: TravellerCover

    var body: some View {
        Rectangle()
            .fill(cover.gradient)
            .overlay {
                CoverRidge(peaks: [0.62, 0.30, 0.55, 0.22, 0.48, 0.34, 0.66]).fill(.white.opacity(0.16))
                CoverRidge(peaks: [0.80, 0.58, 0.78, 0.50, 0.72, 0.60, 0.84]).fill(.black.opacity(0.14))
            }
            .accessibilityHidden(true)
    }
}

/// A row of peaks: their heights from the top, 0…1, evenly across.
private struct CoverRidge: Shape {
    let peaks: [CGFloat]

    func path(in rect: CGRect) -> Path {
        Path { path in
            path.move(to: CGPoint(x: rect.minX, y: rect.maxY))
            for (index, peak) in peaks.enumerated() {
                let x = rect.minX + rect.width * CGFloat(index) / CGFloat(max(1, peaks.count - 1))
                path.addLine(to: CGPoint(x: x, y: rect.minY + rect.height * peak))
            }
            path.addLine(to: CGPoint(x: rect.maxX, y: rect.maxY))
            path.closeSubpath()
        }
    }
}

/// The person as others see them: the cover, the photo, the name, the
/// nickname, the city, «О себе». The top of the «Профиль» tab, and the live
/// picture over the form that edits them.
struct TravellerCard<Corner: View>: View {
    let name: String
    let line: String?
    let city: String?
    let bio: String?
    let photo: String?
    let cover: TravellerCover
    /// Over the photo while a new one is being sent.
    var isSendingPhoto = false
    @ViewBuilder var corner: () -> Corner

    @ScaledMetric(relativeTo: .title3) private var photoSide: CGFloat = 84

    var body: some View {
        let side = min(photoSide, 120)
        VStack(alignment: .leading, spacing: Theme.Space.s) {
            CoverBand(cover: cover)
                .frame(height: 96)
                .overlay(alignment: .topTrailing) { corner().padding(Theme.Space.m) }
            VStack(alignment: .leading, spacing: Theme.Space.xs) {
                ChatAvatar(url: photo, name: name, size: side)
                    .background(Theme.surface, in: Circle())
                    .overlay { if isSendingPhoto { ProgressView().padding(Theme.Space.m).background(.regularMaterial, in: Circle()) } }
                    .padding(4)
                    .background(Theme.surface, in: Circle())
                    .padding(.top, -side / 2 - Theme.Space.s)
                Text(verbatim: name).font(.title3.weight(.bold))
                if let line, !line.isEmpty { Text(verbatim: line).font(.callout).foregroundStyle(.secondary) }
                if let city, !city.isEmpty {
                    Label { Text(verbatim: city) } icon: { Image(systemName: "mappin.and.ellipse") }
                        .font(.callout)
                        .foregroundStyle(.secondary)
                }
                if let bio, !bio.isEmpty {
                    Text(verbatim: bio).font(.callout).lineLimit(4).padding(.top, Theme.Space.xs)
                }
            }
            .padding(.horizontal, Theme.Space.l)
            .padding(.bottom, Theme.Space.l)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.surface)
        .clipShape(RoundedRectangle(cornerRadius: Theme.Radius.card, style: .continuous))
        .overlay {
            RoundedRectangle(cornerRadius: Theme.Radius.card, style: .continuous).stroke(.primary.opacity(0.08), lineWidth: 0.5)
        }
        .animation(.easeInOut(duration: 0.25), value: cover)
    }
}

extension TravellerCard where Corner == EmptyView {
    init(
        name: String, line: String?, city: String?, bio: String?, photo: String?, cover: TravellerCover,
        isSendingPhoto: Bool = false
    ) {
        self.init(
            name: name, line: line, city: city, bio: bio, photo: photo, cover: cover, isSendingPhoto: isSendingPhoto
        ) { EmptyView() }
    }
}

/// A line that tells what happened, in the form's own place.
struct AccountNote: View {
    let text: String
    var isProblem = false

    var body: some View {
        ChatNote(text: text, tone: isProblem ? .problem : .info)
            .frame(maxWidth: .infinity, alignment: .leading)
    }
}

#Preview("Карточки") {
    ScrollView {
        VStack(spacing: Theme.Space.l) {
            ForEach(TravellerCover.allCases) { cover in
                TravellerCard(
                    name: "Айгуль Тестова", line: "@aigul", city: "Бишкек", bio: "Люблю горы и кумыс.", photo: nil, cover: cover
                )
            }
        }
        .padding()
    }
    .background(Theme.background)
}

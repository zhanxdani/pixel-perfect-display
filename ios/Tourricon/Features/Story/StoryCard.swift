import CoreTransferable
import SwiftUI
import UIKit
import UniformTypeIdentifiers

enum StoryStyle: String, CaseIterable, Identifiable {
    case poster, ticket, night
    var id: String { rawValue }

    /// The hour on the drawing.
    var hour: Double {
        switch self {
        case .poster: 18.3
        case .ticket: 9.5
        // The moon stands under the title, not behind it.
        case .night: 20.5
        }
    }
}

/// The card of a trip, 9:16 as a story in Instagram: the mountains, the title,
/// the dates, the trip's stamp and its numbers. Always drawn at `size`; the
/// screen scales it down and the picture is made of the very same view.
struct StoryCard: View {
    let trip: Trip
    let facts: [TripFact]
    let style: StoryStyle
    /// For the picture: everything is already in its place.
    var isPicture = false

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var hasLanded = false

    static let size = CGSize(width: 360, height: 640)

    var body: some View {
        Group {
            if style == .ticket { ticket } else { poster }
        }
        .frame(width: Self.size.width, height: Self.size.height)
        .clipped()
        // The picture is the same whatever the text size of the phone.
        .dynamicTypeSize(.large)
        .onAppear {
            guard !isPicture, !reduceMotion else { return }
            withAnimation(.easeIn(duration: 0.22).delay(0.5)) { hasLanded = true }
        }
        .sensoryFeedback(.impact(weight: .medium), trigger: hasLanded)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(verbatim: ([trip.title, trip.dates] + facts.map { "\($0.value) \($0.label)" }).joined(separator: ", ")))
    }

    private var mountains: some View {
        MountainScene(moment: MountainMoment(
            hour: style.hour, isWinter: HikeDates.start(of: trip.day).map(MountainMoment.isWinter) ?? false
        ))
    }

    private var isStampDown: Bool { isPicture || reduceMotion || hasLanded }

    private func stamp(_ size: CGFloat) -> some View {
        StampMark(stamp: trip.stamp, size: size)
            .scaleEffect(isStampDown ? 1 : 2.2)
            .opacity(isStampDown ? 1 : 0)
    }

    private var brand: some View {
        Text(verbatim: "TOURRICON").font(.system(size: 15, weight: .heavy)).tracking(2.4)
    }

    private func numbers(spacing: CGFloat) -> some View {
        HStack(alignment: .top, spacing: spacing) {
            ForEach(facts) { fact in
                VStack(alignment: .leading, spacing: 1) {
                    Text(verbatim: fact.value).font(.system(size: 30, weight: .bold).monospacedDigit())
                    Text(verbatim: fact.label).font(.system(size: 14, weight: .medium))
                }
                .lineLimit(1)
                .minimumScaleFactor(0.6)
            }
        }
    }

    // MARK: - «Плакат» and «Ночь»

    private var poster: some View {
        ZStack(alignment: .topLeading) {
            mountains
            // White letters stay readable on a bright sky and on snow.
            LinearGradient(
                stops: [
                    .init(color: .black.opacity(0.42), location: 0), .init(color: .black.opacity(0), location: 0.42),
                    .init(color: .black.opacity(0), location: 0.66), .init(color: .black.opacity(0.66), location: 0.9),
                ],
                startPoint: .top, endPoint: .bottom
            )
            VStack(alignment: .leading, spacing: 0) {
                brand
                Text(verbatim: StoryText.unbroken(trip.title))
                    .font(.system(size: 36, weight: .heavy))
                    .lineLimit(4)
                    .minimumScaleFactor(0.6)
                    .padding(.top, 14)
                Text(verbatim: trip.dates).font(.system(size: 17, weight: .medium)).padding(.top, 8)
                Spacer(minLength: 0)
                stamp(132)
                    .background(PassportPaper.paper.opacity(isStampDown ? 0.94 : 0), in: Circle())
                    .frame(maxWidth: .infinity, alignment: .trailing)
                    .padding(.bottom, 18)
                numbers(spacing: 26)
                Text(verbatim: "tourricon.com").font(.system(size: 14, weight: .semibold)).padding(.top, 12)
            }
            .foregroundStyle(.white)
            .padding(.horizontal, 26)
            .padding(.vertical, 30)
        }
    }

    // MARK: - «Билет»

    private var ticket: some View {
        ZStack(alignment: .top) {
            Color(red: 0.047, green: 0.353, blue: 0.373)
            VStack(spacing: 0) {
                mountains
                    .frame(height: 300)
                    .overlay(alignment: .topLeading) {
                        brand
                            .foregroundStyle(.white)
                            .shadow(color: .black.opacity(0.5), radius: 5)
                            .padding(20)
                    }
                VStack(alignment: .leading, spacing: 0) {
                    Text(verbatim: StoryText.unbroken(trip.title))
                        .font(.system(size: 26, weight: .heavy))
                        .lineLimit(3)
                        .minimumScaleFactor(0.6)
                    Text(verbatim: trip.dates)
                        .font(.system(size: 15, weight: .medium))
                        .foregroundStyle(PassportPaper.secondaryInk)
                        .padding(.top, 6)
                    Spacer(minLength: 8)
                    numbers(spacing: 20)
                    HStack(alignment: .bottom) {
                        Text(verbatim: "tourricon.com")
                            .font(.system(size: 15, weight: .bold))
                            .foregroundStyle(PassportPaper.accent)
                        Spacer(minLength: 8)
                        stamp(104)
                    }
                    .padding(.top, 4)
                }
                .foregroundStyle(PassportPaper.ink)
                .padding(20)
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                .background(PassportPaper.paper)
                .overlay(alignment: .top) {
                    Line().stroke(PassportPaper.ink.opacity(0.35), style: StrokeStyle(lineWidth: 1.5, dash: [5, 6])).frame(height: 1)
                }
            }
            .clipShape(TicketShape(tear: 300), style: FillStyle(eoFill: true))
            .padding(16)
        }
    }
}

private struct Line: Shape {
    func path(in rect: CGRect) -> Path {
        Path { $0.move(to: CGPoint(x: rect.minX + 18, y: rect.midY)); $0.addLine(to: CGPoint(x: rect.maxX - 18, y: rect.midY)) }
    }
}

/// A ticket: round corners and two bites where it is torn.
private struct TicketShape: Shape {
    let tear: CGFloat

    func path(in rect: CGRect) -> Path {
        let bites = Path { path in
            for x in [rect.minX, rect.maxX] {
                path.addEllipse(in: CGRect(x: x - 11, y: rect.minY + tear - 11, width: 22, height: 22))
            }
        }
        return Path(roundedRect: rect, cornerRadius: 22, style: .continuous).subtracting(bites)
    }
}

/// The card as a PNG of 1080 × 1920.
struct StoryPicture: Transferable, Equatable {
    let png: Data
    let image: UIImage

    static var transferRepresentation: some TransferRepresentation {
        DataRepresentation(exportedContentType: .png) { $0.png }.suggestedFileName("tourricon.png")
    }

    @MainActor
    static func make(trip: Trip, facts: [TripFact], style: StoryStyle) -> StoryPicture? {
        make(StoryCard(trip: trip, facts: facts, style: style, isPicture: true))
    }

    /// Any card of `StoryCard.size`.
    @MainActor
    static func make(_ card: some View) -> StoryPicture? {
        let renderer = ImageRenderer(content: card)
        renderer.scale = 3
        renderer.isOpaque = true
        guard let image = renderer.uiImage, let png = image.pngData() else { return nil }
        return StoryPicture(png: png, image: image)
    }
}

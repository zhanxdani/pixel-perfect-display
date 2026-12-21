import SwiftUI

/// «Новый штамп»: shown once when the app opens after a trip was added to the
/// passport. The stamps are struck on the sheet, one after another.
struct StampArrivalSheet: View {
    let news: StampArrival.News
    let onStruck: (String) -> Void
    let onOpen: () -> Void

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var blows = 0

    /// The rest are struck in the passport itself.
    static let shown = 2

    var body: some View {
        // Large text does not fit into half a screen.
        ScrollView {
            VStack(spacing: Theme.Space.xl) {
                Text(verbatim: PassportText.string("arrival.title"))
                    .font(.title2.weight(.bold))
                    .accessibilityAddTraits(.isHeader)
                HStack(alignment: .top, spacing: Theme.Space.s) {
                    ForEach(Array(news.stamps.prefix(Self.shown).enumerated()), id: \.element.id) { index, stamp in
                        // The sheet comes up first, then the blows from left to right.
                        StampView(
                            stamp: stamp, isNew: true, size: news.stamps.count == 1 ? 170 : 130,
                            delay: 0.7 + Double(index) * StampTool.duration
                        ) {
                            blows += 1
                            onStruck(stamp.key)
                        }
                    }
                }
                .padding(Theme.Space.l)
                .frame(maxWidth: .infinity)
                .background(PassportPaper())
                .paperJump(trigger: blows, isOff: reduceMotion)
                Text(verbatim: PassportText.string("arrival.text"))
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
                Button(action: onOpen) { Text(verbatim: PassportText.string("arrival.open")) }
                    .capsuleButton(.primary)
            }
            .padding(Theme.Space.xl)
        }
        .scrollBounceBehavior(.basedOnSize)
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
        .presentationBackground(Theme.background)
    }
}

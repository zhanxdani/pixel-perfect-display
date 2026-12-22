import SwiftUI

/// The four answers of a question as a deck of cards: to the right — «Это я»,
/// to the left — the next card. A card put aside goes under the others, so the
/// deck never ends. The two buttons do the same as the finger.
struct QuizDeck: View {
    let game: QuizGame
    let answer: (Traveller) -> Void
    let putAside: () -> Void

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var move = Move()
    @State private var isTossing = false

    /// Where a card has been moved to, by the finger or by a button. It keeps
    /// the question: the next one has a card of the same kind.
    private struct Move: Equatable {
        var step = 0
        var card: Traveller?
        var offset = CGSize.zero
    }

    /// How far a card is carried to be let go.
    private static let reach = 96.0

    private var step: Int { game.step }
    private var lift: Double {
        move.step == step && move.card == game.deck.first ? min(1, abs(move.offset.width) / Self.reach) : 0
    }

    var body: some View {
        VStack(spacing: Theme.Space.l) {
            GeometryReader { frame in
                let size = CGSize(width: min(frame.size.width - Theme.Space.l, 380), height: min(frame.size.height - 32, 500))
                ZStack {
                    ForEach(game.deck) { kind in card(kind, size: size) }
                }
                .frame(width: frame.size.width, height: frame.size.height - 24)
                .id(step)
                .transition(reduceMotion ? .opacity : .asymmetric(insertion: .scale(scale: 0.9).combined(with: .opacity), removal: .opacity))
            }
            Text(verbatim: QuizText.s("hint"))
                .font(.footnote)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
            HStack(spacing: Theme.Space.m) {
                Button { toss(isMe: false) } label: { Text(verbatim: QuizText.s("aside")) }.capsuleButton(.secondary)
                Button { toss(isMe: true) } label: { Text(verbatim: QuizText.s("me")) }.capsuleButton(.primary)
            }
        }
        .sensoryFeedback(.selection, trigger: lift == 1) { _, isFar in isFar && !isTossing }
        .sensoryFeedback(.impact(weight: .light), trigger: game)
    }

    private func card(_ kind: Traveller, size: CGSize) -> some View {
        let place = game.deck.firstIndex(of: kind) ?? 0
        let isTop = place == 0
        let moved = move.step == step && move.card == kind ? move.offset : .zero
        // The cards below come up as the top one leaves.
        let depth = isTop ? 0 : Double(place) - lift
        return QuizAnswerCard(step: step, kind: kind, isAlive: isTop)
            .overlay { if isTop { verdict(moved.width) } }
            .frame(width: size.width, height: size.height)
            .background {
                RoundedRectangle(cornerRadius: QuizAnswerCard.radius, style: .continuous)
                    .fill(Theme.surface)
                    .shadow(color: .black.opacity(0.16), radius: 10, y: 5)
            }
            .scaleEffect(1 - depth * 0.05, anchor: .bottom)
            .offset(y: depth * 9)
            .rotationEffect(.degrees(moved.width / 22), anchor: .bottom)
            .offset(moved)
            .opacity(depth > 2.5 ? 0 : 1)
            .zIndex(Double(-place))
            .gesture(drag(kind), including: isTop ? .all : .none)
            .accessibilityHidden(!isTop)
    }

    /// What letting go would mean.
    private func verdict(_ x: Double) -> some View {
        let isMe = x > 0
        return Label {
            Text(verbatim: QuizText.s(isMe ? "me" : "aside"))
        } icon: {
            Image(systemName: isMe ? "checkmark" : "arrow.uturn.down")
        }
        .font(.title2.weight(.bold))
        .foregroundStyle(isMe ? Theme.onAccent : Color.primary)
        .padding(.horizontal, 22)
        .padding(.vertical, 12)
        .background(isMe ? AnyShapeStyle(Color.accentColor) : AnyShapeStyle(.regularMaterial), in: Capsule())
        .rotationEffect(.degrees(isMe ? -8 : 8))
        .scaleEffect(0.8 + 0.2 * min(1, abs(x) / Self.reach))
        .opacity(min(1, abs(x) / Self.reach))
        .accessibilityHidden(true)
    }

    private func drag(_ kind: Traveller) -> some Gesture {
        DragGesture(minimumDistance: 8)
            .onChanged { value in
                guard !isTossing, kind == game.deck.first else { return }
                move = Move(step: step, card: kind, offset: CGSize(width: value.translation.width, height: value.translation.height * 0.4))
            }
            .onEnded { value in
                guard !isTossing, move.card == kind else { return }
                let x = value.translation.width
                // A short quick flick counts as well as a long carry.
                let far = abs(x) > Self.reach ? x : value.predictedEndTranslation.width
                if abs(far) > Self.reach * 1.6 || abs(x) > Self.reach, far * x > 0 {
                    toss(isMe: far > 0)
                } else {
                    withAnimation(Motion.spring) { move.offset = .zero }
                }
            }
    }

    private func toss(isMe: Bool) {
        guard !isTossing, let top = game.deck.first else { return }
        if reduceMotion {
            move = Move()
            if isMe { answer(top) } else { putAside() }
            return
        }
        if move.card != top || move.step != step { move = Move(step: step, card: top) }
        isTossing = true
        withAnimation(.easeIn(duration: 0.2)) {
            move.offset.width = isMe ? 560 : -560
        } completion: {
            isTossing = false
            if isMe {
                answer(top)
                // The way back to this question finds the card in its place. The
                // last one is never come back to: it would show up as the deck fades.
                if step < QuizRules.order.count - 1 { move = Move() }
            } else {
                withAnimation(.spring(response: 0.4, dampingFraction: 0.86)) {
                    putAside()
                    move.offset = .zero
                }
            }
        }
    }
}

/// An answer over the land of its kind, at the hour of the question.
struct QuizAnswerCard: View {
    let step: Int
    let kind: Traveller
    var isAlive = true

    static let radius: CGFloat = 28

    var body: some View {
        ZStack(alignment: .topLeading) {
            MountainScene(moment: MountainMoment(hour: QuizRules.hour(ofQuestion: step)), place: kind.place, isAlive: isAlive)
            LinearGradient(colors: [.black.opacity(0.5), .black.opacity(0)], startPoint: .top, endPoint: UnitPoint(x: 0.5, y: 0.55))
            VStack(alignment: .leading, spacing: Theme.Space.s) {
                Text(verbatim: QuizRules.emoji(question: step, kind)).font(.system(size: 44))
                Text(verbatim: StoryText.unbroken(QuizText.answer(step, kind)))
                    .font(.title.weight(.bold))
                    .foregroundStyle(.white)
                    .minimumScaleFactor(0.6)
                    .shadow(color: .black.opacity(0.45), radius: 5)
            }
            .padding(Theme.Space.xl)
        }
        .clipShape(RoundedRectangle(cornerRadius: Self.radius, style: .continuous))
        .contentShape(RoundedRectangle(cornerRadius: Self.radius, style: .continuous))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(verbatim: QuizText.answer(step, kind)))
    }
}

/// The four answers one under another: for VoiceOver and for the largest text,
/// where a card would hold a few words and hide the rest.
struct QuizAnswerList: View {
    let step: Int
    let answer: (Traveller) -> Void

    var body: some View {
        VStack(spacing: Theme.Space.m) {
            ForEach(QuizRules.order[min(step, QuizRules.order.count - 1)]) { kind in
                Button { answer(kind) } label: {
                    HStack(spacing: Theme.Space.m) {
                        Text(verbatim: QuizRules.emoji(question: step, kind)).font(.title2).accessibilityHidden(true)
                        Text(verbatim: QuizText.answer(step, kind))
                            .font(.body.weight(.medium))
                            .multilineTextAlignment(.leading)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    .padding(Theme.Space.l)
                    .background(Theme.surface, in: RoundedRectangle(cornerRadius: Theme.Radius.card, style: .continuous))
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
        }
    }
}

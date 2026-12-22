import SwiftUI

/// The result for a story in Instagram, 9:16 (`StoryCard.size`): the land of
/// the kind, the ram, the words of the site's picture (src/lib/quizImage.ts).
struct QuizPictureCard: View {
    let kind: Traveller

    var body: some View {
        ZStack(alignment: .topLeading) {
            MountainScene(moment: MountainMoment(hour: 18.4), place: kind.place, isAlive: false)
            LinearGradient(
                stops: [
                    .init(color: .black.opacity(0.62), location: 0), .init(color: .black.opacity(0.4), location: 0.34),
                    .init(color: .black.opacity(0), location: 0.6), .init(color: .black.opacity(0), location: 0.78),
                    .init(color: .black.opacity(0.7), location: 0.94),
                ],
                startPoint: .top, endPoint: .bottom
            )
            VStack(alignment: .leading, spacing: 0) {
                Text(verbatim: "TOURRICON").font(.system(size: 15, weight: .heavy)).tracking(2.4)
                Text(verbatim: StoryText.unbroken(QuizText.s("result", ["type": kind.name])) + "\u{00A0}" + kind.emoji)
                    .font(.system(size: 36, weight: .heavy))
                    .lineLimit(3)
                    .minimumScaleFactor(0.6)
                    .padding(.top, 14)
                Text(verbatim: QuizText.s("type.\(kind.rawValue).text"))
                    .font(.system(size: 16, weight: .medium))
                    .padding(.top, 10)
                Text(verbatim: StoryText.unbroken(QuizText.s("type.\(kind.rawValue).places")))
                    .font(.system(size: 17, weight: .bold))
                    .foregroundStyle(Color(red: 1, green: 0.79, blue: 0.36))
                    .padding(.top, 12)
                Spacer(minLength: 0)
                QuizRam(size: 118)
                Text(verbatim: QuizText.s("footer")).font(.system(size: 15, weight: .semibold)).padding(.top, 14)
            }
            .foregroundStyle(.white)
            .padding(.horizontal, 26)
            .padding(.vertical, 30)
        }
        .frame(width: StoryCard.size.width, height: StoryCard.size.height)
        .clipped()
        // The picture is the same whatever the text size of the phone.
        .dynamicTypeSize(.large)
    }
}

/// The ram of Tourricon in a light circle.
struct QuizRam: View {
    let size: CGFloat

    var body: some View {
        Image("QuizRam")
            .resizable()
            .scaledToFill()
            .frame(width: size, height: size)
            .clipShape(Circle())
            .overlay { Circle().strokeBorder(.white, lineWidth: max(2, size * 0.035)) }
            .accessibilityHidden(true)
    }
}

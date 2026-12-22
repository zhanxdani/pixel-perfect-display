import SwiftUI

/// Five stars to choose from: they fill one after another. To VoiceOver they
/// are one value, changed by swiping up and down.
struct TripRatingStars: View {
    @Binding var rating: Int
    var size: CGFloat = 34

    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        HStack(spacing: 0) {
            ForEach(1...5, id: \.self) { star in
                let isOn = star <= rating
                Button { rating = star } label: {
                    Image(systemName: isOn ? "star.fill" : "star")
                        .font(.system(size: size, weight: .medium))
                        .foregroundStyle(isOn ? AnyShapeStyle(.orange) : AnyShapeStyle(.tertiary))
                        .scaleEffect(isOn || reduceMotion ? 1 : 0.86)
                        .animation(reduceMotion ? nil : Motion.spring.delay(Double(star) * 0.04), value: rating)
                        .frame(maxWidth: .infinity, minHeight: max(44, size + 12))
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
        }
        .sensoryFeedback(.selection, trigger: rating)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(verbatim: ReviewText.string("rating")))
        .accessibilityValue(Text(verbatim: Self.value(rating)))
        .accessibilityAdjustableAction { direction in
            switch direction {
            case .increment: rating = min(5, rating + 1)
            case .decrement: rating = max(1, rating - 1)
            @unknown default: break
            }
        }
    }

    /// «4 из 5, хорошо»
    static func value(_ rating: Int) -> String {
        guard (1...5).contains(rating) else { return ReviewText.string("rating.none") }
        return "\(ToursText.string("app.review.stars", ["n": String(rating)])), \(ReviewText.string("rating.\(rating)"))"
    }
}

/// A form that is asked for: of which trip, and with which star. The screen
/// holds it, not the card: the card is gone once the review is published, and
/// the thanks must stay.
struct ReviewForm: Identifiable {
    let trip: ReviewTrip
    let rating: Int
    var id: String { trip.id }
}

/// «Как прошёл тур?»: a star opens the form with that rating already chosen.
/// The top of «В походе» and of the booking's page.
struct ReviewAskCard: View {
    let trip: ReviewTrip
    @Binding var form: ReviewForm?
    /// Under the tour's own row its photo and name are not repeated.
    var namesTour = true
    /// «Не сейчас»; nil — the card cannot be put off here.
    var putOff: (() -> Void)?

    var body: some View {
        GlassCard {
            VStack(alignment: .leading, spacing: Theme.Space.m) {
                if namesTour {
                    ReviewTourLine(trip: trip, title: ReviewText.string("ask.title"))
                } else {
                    Text(verbatim: ReviewText.string("ask.title")).font(.headline)
                }
                TripRatingStars(rating: Binding(get: { 0 }, set: { form = ReviewForm(trip: trip, rating: $0) }))
                    // To VoiceOver the whole row is one button: the form has the value.
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel(Text(verbatim: ReviewText.string("leave")))
                    .accessibilityAddTraits(.isButton)
                    .accessibilityAction { form = ReviewForm(trip: trip, rating: 0) }
                if let putOff {
                    Button { putOff() } label: {
                        Text(verbatim: ReviewText.string("ask.later"))
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(.secondary)
                            .frame(maxWidth: .infinity, minHeight: 44)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                }
            }
        }
    }
}

/// The tour's photo with a line above its name.
struct ReviewTourLine: View {
    let trip: ReviewTrip
    let title: String

    var body: some View {
        HStack(spacing: Theme.Space.m) {
            TourPhoto(url: ToursImage.url(trip.cover, width: 300))
                .frame(width: 56, height: 56)
                .clipShape(RoundedRectangle(cornerRadius: Theme.Radius.control, style: .continuous))
            VStack(alignment: .leading, spacing: 2) {
                Text(verbatim: title).font(.headline)
                Text(verbatim: trip.title).font(.subheadline).foregroundStyle(.secondary).lineLimit(2)
            }
            Spacer(minLength: 0)
        }
        .accessibilityElement(children: .combine)
    }
}

/// «Ваш отзыв» on the booking's page, and a line of «Мои отзывы»: the stars,
/// the text, the organizer's answer, and «Редактировать» for the first seven days.
struct MyReviewCard: View {
    let review: MyReview
    let trip: ReviewTrip?
    let model: ReviewsModel
    /// In the list the card says which tour it is about, and opens its booking.
    var namesTour = false
    var onOpen: (() -> Void)?

    @State private var isEditing = false

    var body: some View {
        GlassCard {
            VStack(alignment: .leading, spacing: Theme.Space.s) {
                if namesTour {
                    Button { onOpen?() } label: { tour }.buttonStyle(.plain).disabled(onOpen == nil)
                    stars
                } else {
                    HStack(spacing: Theme.Space.s) {
                        Text(verbatim: ReviewText.string("mine")).font(.headline).accessibilityAddTraits(.isHeader)
                        Spacer(minLength: Theme.Space.s)
                        stars
                    }
                }
                if review.status == "hidden" { StatusPill(text: ReviewText.string("hidden"), tone: .warning) }
                if let text = review.text, !text.isEmpty { Text(verbatim: text).font(.body) }
                if let reply = review.organizer_reply, !reply.isEmpty {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(verbatim: ToursText.string("reviews.reply")).font(.caption.weight(.semibold))
                        Text(verbatim: reply).font(.callout)
                    }
                    .padding(Theme.Space.m)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(Color(.secondarySystemFill), in: RoundedRectangle(cornerRadius: Theme.Radius.control))
                }
                if let trip, let end = TripReviewRules.editEnd(review), TripReviewRules.canEdit(review, now: Date()) {
                    Button { isEditing = true } label: { Text(verbatim: ReviewText.string("edit")) }
                        .capsuleButton(.secondary)
                        .sheet(isPresented: $isEditing) { ReviewSheet(trip: trip, model: model, editing: review) }
                    Text(verbatim: ReviewText.string("editUntil", ["date": ToursFormat.longDate(end)]))
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                }
            }
        }
    }
    private var stars: some View {
        HStack(spacing: 2) {
            ForEach(1...5, id: \.self) { star in
                Image(systemName: star <= review.rating ? "star.fill" : "star").font(.caption).foregroundStyle(.orange)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(verbatim: TripRatingStars.value(review.rating)))
    }

    private var tour: some View {
        HStack(spacing: Theme.Space.m) {
            TourPhoto(url: ToursImage.url(review.tours?.cover ?? trip?.cover, width: 300))
                .frame(width: 56, height: 56)
                .clipShape(RoundedRectangle(cornerRadius: Theme.Radius.control, style: .continuous))
            VStack(alignment: .leading, spacing: 2) {
                Text(verbatim: review.tours?.title ?? trip?.title ?? ToursText.string("booking.tourUnavailable"))
                    .font(.headline)
                    .multilineTextAlignment(.leading)
                    .lineLimit(2)
                if let date = TripReviewRules.date(review.created_at) {
                    Text(verbatim: ToursFormat.longDate(date)).font(.subheadline).foregroundStyle(.secondary)
                }
            }
            Spacer(minLength: 0)
            Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(.tertiary).accessibilityHidden(true)
        }
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isButton)
    }
}

import SwiftUI

/// The form of a review: the stars, the text, «Опубликовать отзыв» — and the
/// thanks once it is published. What is typed stays on the phone until then.
struct ReviewSheet: View {
    let trip: ReviewTrip
    let model: ReviewsModel
    private let editing: MyReview?

    @Environment(\.dismiss) private var dismiss
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(SessionStore.self) private var session
    @FocusState private var isTyping: Bool
    @State private var rating: Int
    @State private var text: String
    @State private var problem: String?
    @State private var isSending = false
    @State private var isDone = false
    @State private var bursts = 0
    @State private var isStoryOpen = false

    /// A new review; `rating` is the star that was tapped, 0 — none yet.
    init(trip: ReviewTrip, model: ReviewsModel, rating: Int = 0) {
        self.trip = trip
        self.model = model
        editing = nil
        let draft = model.draft(of: trip.id)
        _rating = State(initialValue: rating > 0 ? rating : draft?.rating ?? 0)
        _text = State(initialValue: draft?.text ?? "")
    }

    init(trip: ReviewTrip, model: ReviewsModel, editing review: MyReview) {
        self.trip = trip
        self.model = model
        editing = review
        _rating = State(initialValue: review.rating)
        _text = State(initialValue: review.text ?? "")
    }

    private var isReady: Bool { TripReviewRules.isReady(rating: rating, text: text) }

    var body: some View {
        NavigationStack {
            Group {
                if isDone { thanks } else { form }
            }
            .background(Theme.background.ignoresSafeArea())
            .navigationTitle(Text(verbatim: isDone ? "" : ReviewText.string(editing == nil ? "title" : "title.edit")))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button { dismiss() } label: { Image(systemName: "xmark") }
                        .accessibilityLabel(Text(verbatim: ReviewText.string("close")))
                        .disabled(isSending)
                }
            }
        }
        .presentationDragIndicator(.visible)
        .interactiveDismissDisabled(isSending)
        .onChange(of: model.trips.isEmpty) { _, isEmpty in
            // The person has signed out: the form is not theirs any more.
            if isEmpty, !isSending { dismiss() }
        }
    }

    // MARK: The form

    private var form: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Space.l) {
                ReviewTourLine(trip: trip, title: ReviewText.string("ask.title"))
                VStack(spacing: Theme.Space.xs) {
                    TripRatingStars(rating: $rating, size: 40)
                    Text(verbatim: ReviewText.string((1...5).contains(rating) ? "rating.\(rating)" : "rating.none"))
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(rating > 0 ? .primary : .secondary)
                        .contentTransition(.opacity)
                        .animation(reduceMotion ? nil : .easeOut(duration: 0.2), value: rating)
                        .accessibilityHidden(true)
                }
                .frame(maxWidth: .infinity)
                VStack(alignment: .leading, spacing: Theme.Space.s) {
                    Text(verbatim: ReviewText.string("text")).font(.headline)
                    TextField(
                        ReviewText.string("text"), text: $text,
                        prompt: Text(verbatim: ReviewText.string("text.placeholder")), axis: .vertical
                    )
                    .lineLimit(5...14)
                    .focused($isTyping)
                    .padding(Theme.Space.m)
                    .background(Theme.surface, in: RoundedRectangle(cornerRadius: Theme.Radius.control, style: .continuous))
                    Text(verbatim: hint)
                        .font(.footnote)
                        .monospacedDigit()
                        .foregroundStyle(TripReviewRules.count(text) > TripReviewRules.length.upperBound ? .red : .secondary)
                }
                if editing == nil, trip.needsCompletion {
                    Label { Text(verbatim: ReviewText.string("confirms")) } icon: { Image(systemName: "checkmark.circle") }
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                }
                if let problem { Text(verbatim: problem).font(.callout).foregroundStyle(.red) }
            }
            .padding(Theme.Space.l)
        }
        .scrollDismissesKeyboard(.interactively)
        .safeAreaInset(edge: .bottom) {
            Button { Task { await send() } } label: {
                if isSending {
                    ProgressView()
                } else {
                    Text(verbatim: ReviewText.string(editing == nil ? "submit" : "save"))
                }
            }
            .capsuleButton(.primary)
            .disabled(!isReady || isSending)
            .padding(.horizontal, Theme.Space.l)
            .padding(.vertical, Theme.Space.s)
        }
        .disabled(isSending)
        .onChange(of: text) { _, _ in changed() }
        .onChange(of: rating) { _, _ in changed() }
    }

    /// What is missing: «Ещё знаков: 12», then how much of the longest text is used.
    private var hint: String {
        let count = TripReviewRules.count(text)
        if count < TripReviewRules.length.lowerBound {
            return ReviewText.string("text.left", ["n": String(TripReviewRules.length.lowerBound - count)])
        }
        return "\(ToursFormat.number(count)) / \(ToursFormat.number(TripReviewRules.length.upperBound))"
    }

    private func changed() {
        problem = nil
        if editing == nil { model.keep(.init(rating: rating, text: text), for: trip.id) }
    }

    private func send() async {
        guard isReady, !isSending else { return }
        isTyping = false
        isSending = true
        let failure = if let editing {
            await model.save(editing, rating: rating, text: text)
        } else {
            await model.publish(trip, rating: rating, text: text)
        }
        isSending = false
        problem = failure
        guard failure == nil else { return }
        withAnimation(reduceMotion ? nil : Motion.spring) { isDone = true }
        // Nobody celebrates a bad trip.
        if rating >= 4 { bursts += 1 }
    }

    // MARK: The thanks

    private var thanks: some View {
        VStack(spacing: Theme.Space.l) {
            Spacer()
            HStack(spacing: Theme.Space.s) {
                ForEach(1...5, id: \.self) { star in
                    Image(systemName: star <= rating ? "star.fill" : "star")
                        .font(.system(size: 34, weight: .medium))
                        .foregroundStyle(star <= rating ? AnyShapeStyle(.orange) : AnyShapeStyle(.tertiary))
                }
            }
            .overlay { Burst(trigger: bursts, color: .orange, dots: 18, radius: 120) }
            .sensoryFeedback(.success, trigger: isDone)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(Text(verbatim: TripRatingStars.value(rating)))
            VStack(spacing: Theme.Space.s) {
                Text(verbatim: ReviewText.string(editing == nil ? "thanks" : "saved")).font(.title2.weight(.semibold))
                if editing == nil {
                    Text(verbatim: ReviewText.string(rating <= 2 ? "thanks.low" : "thanks.text"))
                        .font(.callout)
                        .foregroundStyle(.secondary)
                }
            }
            .multilineTextAlignment(.center)
            Spacer()
            if editing == nil, rating >= 4, session.user != nil {
                Button { isStoryOpen = true } label: { Text(verbatim: ReviewText.string("story")) }
                    .capsuleButton(.primary)
            }
            Button { dismiss() } label: { Text(verbatim: ReviewText.string("done")) }
                .capsuleButton(.secondary)
        }
        .padding(Theme.Space.l)
        .frame(maxWidth: .infinity)
        .sheet(isPresented: $isStoryOpen) {
            if let account = session.user?.id.uuidString.lowercased() { BookingStorySheet(bookingID: trip.id, account: account) }
        }
    }
}

import Observation
import SwiftUI

/// «Отзывы»: what travellers wrote about the organizer's tours, with the
/// organizer's one reply to each.
@MainActor
@Observable
final class OrganizerReviewsModel {
    enum State: Equatable {
        case loading
        case ready
        case failed(String)
    }

    private(set) var state: State = .loading
    private(set) var reviews: [OrganizerReview] = []
    /// The review whose reply is being sent.
    private(set) var sending: String?
    @ObservationIgnored private let isSample: Bool

    init(sample: [OrganizerReview]? = nil) {
        isSample = sample != nil
        if let sample {
            reviews = sample
            state = .ready
        }
    }

    func load() async {
        guard !isSample else { return }
        do {
            reviews = try await rpc(OrganizerReviewsCall(_limit: ReviewRules.pageLimit))
            state = .ready
        } catch {
            if reviews.isEmpty { state = .failed(OrgText.error(error, .review)) }
        }
    }

    /// Sends the reply; the text of a failure, or nil when it is published.
    func reply(to review: OrganizerReview, text: String) async -> String? {
        let reply = text.trimmed
        guard ReviewRules.isReplyReady(reply) else { return OrgText.s("error.review.invalid_text") }
        sending = review.id
        defer { sending = nil }
        if !isSample {
            do {
                _ = try await rpc(ReplyToReview(review_id: review.id, reply: reply))
            } catch {
                return OrgText.error(error, .review)
            }
        }
        if let index = reviews.firstIndex(where: { $0.id == review.id }) {
            reviews[index].organizer_reply = reply
        }
        return nil
    }
}

struct OrganizerReviewsScreen: View {
    let organizer: OrganizerProfile
    @State private var model: OrganizerReviewsModel
    @State private var replying: OrganizerReview?

    init(organizer: OrganizerProfile, model: OrganizerReviewsModel? = nil) {
        self.organizer = organizer
        _model = State(initialValue: model ?? OrganizerReviewsModel())
    }

    var body: some View {
        Group {
            switch model.state {
            case .loading:
                LoadingState()
            case .failed(let text):
                OrganizerFailure(text: text) { Task { await model.load() } }
            case .ready:
                if model.reviews.isEmpty {
                    EmptyState(
                        title: "reviews.empty.title",
                        message: "reviews.empty.text",
                        symbol: "text.bubble",
                        table: OrgText.table
                    )
                } else {
                    list
                }
            }
        }
        .background(Theme.background)
        .navigationTitle(Text("reviews.title", tableName: OrgText.table))
        .navigationBarTitleDisplayMode(.inline)
        .task { await model.load() }
        .refreshable { await model.load() }
        .sheet(item: $replying) { review in
            ReviewReplySheet(review: review, model: model)
        }
    }

    private var list: some View {
        ScrollView {
            LazyVStack(spacing: Theme.Space.m) {
                ForEach(model.reviews) { review in
                    ReviewCard(review: review) { replying = review }
                }
            }
            .padding(Theme.Space.l)
        }
    }
}

/// The stars of a review, read to VoiceOver as one value.
struct ReviewStars: View {
    let value: Int

    var body: some View {
        HStack(spacing: 2) {
            ForEach(1...5, id: \.self) { index in
                Image(systemName: index <= value ? "star.fill" : "star")
                    .foregroundStyle(index <= value ? Color.yellow : Color.secondary.opacity(0.5))
            }
        }
        .font(.subheadline)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(verbatim: OrgText.f("reviews.stars", String(value))))
    }
}

private struct ReviewCard: View {
    let review: OrganizerReview
    var onReply: () -> Void

    private var author: String {
        let name = (review.author_name ?? "").trimmed
        return name.isEmpty ? OrgText.s("reviews.anonymous") : name
    }

    private var date: String {
        guard let moment = OrgText.moment(review.created_at) else { return "" }
        return moment.formatted(Date.FormatStyle(locale: OrgText.locale).day().month(.wide).year())
    }

    var body: some View {
        GlassCard {
            VStack(alignment: .leading, spacing: Theme.Space.s) {
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: Theme.Space.m) {
                        ReviewStars(value: review.rating)
                        Text(verbatim: author).font(.subheadline.weight(.semibold))
                        Spacer(minLength: Theme.Space.s)
                        Text(verbatim: date).font(.footnote).foregroundStyle(.secondary)
                    }
                    VStack(alignment: .leading, spacing: Theme.Space.xs) {
                        ReviewStars(value: review.rating)
                        Text(verbatim: author).font(.subheadline.weight(.semibold))
                        Text(verbatim: date).font(.footnote).foregroundStyle(.secondary)
                    }
                }
                if let tour = review.tour_title, !tour.isEmpty {
                    Text(verbatim: tour).font(.footnote).foregroundStyle(.secondary)
                }
                if let text = review.text, !text.trimmed.isEmpty {
                    Text(verbatim: text).font(.body).textSelection(.enabled)
                }
                if let reply = review.organizer_reply, !reply.isEmpty {
                    VStack(alignment: .leading, spacing: Theme.Space.xs) {
                        Text("reviews.reply.yours", tableName: OrgText.table)
                            .font(.footnote.weight(.semibold))
                            .foregroundStyle(Color.accentColor)
                        Text(verbatim: reply).font(.body)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(Theme.Space.m)
                    .background(
                        Color.primary.opacity(0.06),
                        in: RoundedRectangle(cornerRadius: Theme.Radius.control, style: .continuous)
                    )
                    .accessibilityElement(children: .combine)
                } else {
                    Button(action: onReply) {
                        Label {
                            Text("reviews.reply.action", tableName: OrgText.table)
                        } icon: {
                            Image(systemName: "arrowshape.turn.up.left")
                        }
                    }
                    .capsuleButton(.secondary)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

/// The reply's form: one reply, up to a thousand characters.
private struct ReviewReplySheet: View {
    let review: OrganizerReview
    let model: OrganizerReviewsModel

    @Environment(\.dismiss) private var dismiss
    @State private var text = ""
    @State private var failure: String?
    @FocusState private var focused: Bool

    private var isSending: Bool { model.sending == review.id }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: Theme.Space.l) {
                    VStack(alignment: .leading, spacing: Theme.Space.s) {
                        ReviewStars(value: review.rating)
                        if let quote = review.text, !quote.trimmed.isEmpty {
                            Text(verbatim: quote).font(.callout).foregroundStyle(.secondary).lineLimit(6)
                        }
                    }
                    EditorTextField(
                        label: OrgText.s("reviews.reply.action"),
                        text: $text,
                        placeholder: OrgText.s("reviews.reply.placeholder"),
                        hint: OrgText.f("reviews.reply.hint", String(ReviewRules.replyMax))
                            + " · \(text.trimmed.count) / \(ReviewRules.replyMax)",
                        error: failure,
                        limit: ReviewRules.replyMax,
                        lines: 4
                    )
                    .focused($focused)
                    Button {
                        Task {
                            failure = await model.reply(to: review, text: text)
                            if failure == nil { dismiss() }
                        }
                    } label: {
                        if isSending {
                            ProgressView()
                        } else {
                            Text("reviews.reply.submit", tableName: OrgText.table)
                        }
                    }
                    .capsuleButton(.primary, fullWidth: true)
                    .disabled(isSending)
                }
                .padding(Theme.Space.l)
            }
            .background(Theme.background)
            .navigationTitle(Text("reviews.reply.action", tableName: OrgText.table))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button { dismiss() } label: { Text("dialog.cancel") }
                        .disabled(isSending)
                }
            }
            .onAppear { focused = true }
        }
        .presentationDetents([.medium, .large])
    }
}

#Preview("Отзывы") {
    NavigationStack {
        OrganizerReviewsScreen(
            organizer: OrganizerSamples.organizer,
            model: OrganizerReviewsModel(sample: OrganizerSamples.reviews)
        )
    }
    .environment(Navigator())
}

#Preview("Отзывов нет") {
    NavigationStack {
        OrganizerReviewsScreen(organizer: OrganizerSamples.organizer, model: OrganizerReviewsModel(sample: []))
    }
    .environment(Navigator())
}

import SwiftUI

/// «Мои отзывы» (/account/reviews of the site): the trips that wait for a
/// review, then every review the person has written, newest first.
struct MyReviewsScreen: View {
    @Environment(Navigator.self) private var navigator
    @Environment(SessionStore.self) private var session

    @State private var model: ReviewsModel
    @State private var isLoaded: Bool
    @State private var failure: Bool?
    @State private var form: ReviewForm?

    init() {
        _model = State(initialValue: .shared)
        _isLoaded = State(initialValue: false)
    }

    /// For previews.
    init(model: ReviewsModel) {
        _model = State(initialValue: model)
        _isLoaded = State(initialValue: true)
    }

    private var userID: String? { session.user?.id.uuidString.lowercased() }

    var body: some View {
        let waiting = model.waiting()
        let written = model.written
        Group {
            if !waiting.isEmpty || !written.isEmpty {
                list(waiting: waiting, written: written)
            } else if let failure {
                AccountFailure(offline: failure) { Task { await load() } }
            } else if isLoaded {
                EmptyState(
                    title: "list.empty.title", message: "list.empty.text", symbol: "star", table: ReviewText.table,
                    actionTitle: "list.empty.action"
                ) { navigator.show(.tours) }
            } else {
                LoadingState()
            }
        }
        .background(Theme.background.ignoresSafeArea())
        .navigationTitle(Text(verbatim: ReviewText.string("list.title")))
        .navigationBarTitleDisplayMode(.inline)
        .task(id: userID) { await load() }
        .sheet(item: $form) { ReviewSheet(trip: $0.trip, model: model, rating: $0.rating) }
    }

    private func load() async {
        guard !isLoaded || failure != nil else { return }
        failure = nil
        if await model.load(account: userID, force: true) { isLoaded = true } else { failure = !Reachability.shared.isOnline }
    }

    private func list(waiting: [ReviewTrip], written: [MyReview]) -> some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: Theme.Space.m) {
                if !waiting.isEmpty {
                    SectionHeader("list.waiting", table: ReviewText.table)
                    ForEach(waiting) { ReviewAskCard(trip: $0, form: $form) }
                }
                if !written.isEmpty {
                    if !waiting.isEmpty { SectionHeader("list.written", table: ReviewText.table).padding(.top, Theme.Space.m) }
                    ForEach(written) { review in
                        MyReviewCard(review: review, trip: model.trip(review.booking_id), model: model, namesTour: true) {
                            navigator.open(.booking(id: review.booking_id))
                        }
                    }
                }
            }
            .padding(Theme.Space.l)
        }
        .refreshable { await model.load(account: userID, force: true) }
    }
}

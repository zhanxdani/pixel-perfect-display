import SwiftUI

/// «История поездки»: the card of a trip in three styles, and the phone's own
/// «Поделиться» with it as a picture.
struct TripStorySheet: View {
    let trip: Trip
    let passport: Passport

    @Environment(\.dismiss) private var dismiss
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var style = StoryStyle.poster
    /// The picture and what it is of: a card that has changed since, its style
    /// or its numbers, is not shared with the old picture.
    @State private var picture: (of: Subject, file: StoryPicture)?

    private struct Subject: Equatable {
        let trip: Trip
        let facts: [TripFact]
        let style: StoryStyle
    }

    private var facts: [TripFact] { TripFact.of(trip, passport: passport) }
    private var subject: Subject { Subject(trip: trip, facts: facts, style: style) }

    var body: some View {
        NavigationStack {
            VStack(spacing: Theme.Space.l) {
                card
                Picker(selection: $style.animation(reduceMotion ? nil : Motion.spring)) {
                    ForEach(StoryStyle.allCases) { style in
                        Text(verbatim: StoryText.string("style.\(style.rawValue)")).tag(style)
                    }
                } label: {
                    Text(verbatim: StoryText.string("style"))
                }
                .pickerStyle(.segmented)
                share
            }
            .padding(Theme.Space.l)
            .background(Theme.background.ignoresSafeArea())
            .navigationTitle(Text(verbatim: StoryText.string("title")))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button { dismiss() } label: { Image(systemName: "xmark") }
                        .accessibilityLabel(Text(verbatim: StoryText.string("close")))
                }
            }
        }
        .presentationDragIndicator(.visible)
        .task(id: subject) {
            // The card comes in first: making the picture holds the main thread.
            try? await Task.sleep(for: .milliseconds(reduceMotion ? 50 : 900))
            guard !Task.isCancelled, let file = StoryPicture.make(trip: trip, facts: facts, style: style) else { return }
            picture = (subject, file)
        }
    }

    /// As large as the sheet lets it be.
    private var card: some View {
        GeometryReader { frame in
            let scale = min(frame.size.width / StoryCard.size.width, frame.size.height / StoryCard.size.height)
            StoryCard(trip: trip, facts: facts, style: style)
                .id(style)
                .clipShape(RoundedRectangle(cornerRadius: 28, style: .continuous))
                .shadow(color: .black.opacity(0.25), radius: 18, y: 8)
                .scaleEffect(scale)
                .frame(width: frame.size.width, height: frame.size.height)
                .transition(reduceMotion ? .opacity : .scale(scale: 0.86).combined(with: .opacity))
        }
    }

    @ViewBuilder private var share: some View {
        if let picture, picture.of == subject {
            ShareLink(item: picture.file, preview: SharePreview(trip.title, image: Image(uiImage: picture.file.image))) {
                Text(verbatim: StoryText.string("share"))
            }
            .capsuleButton(.primary)
        } else {
            Button {} label: { Text(verbatim: StoryText.string("share")) }
                .capsuleButton(.primary)
                .disabled(true)
        }
    }
}

/// The story of one booking, opened from the booking itself.
struct BookingStorySheet: View {
    let bookingID: String
    let account: String

    @State private var passport = PassportModel()
    @State private var trips = TripsModel()
    @State private var isLoaded = false

    var body: some View {
        Group {
            if let trip = trips.trips.first(where: { $0.id == bookingID }), let book = passport.passport {
                TripStorySheet(trip: trip, passport: book)
            } else if isLoaded {
                ErrorState(title: "failed.title", message: "failed.text", table: StoryText.table) { Task { await load() } }
            } else {
                LoadingState()
            }
        }
        .task { await load() }
    }

    private func load() async {
        isLoaded = false
        await passport.load(account: account)
        if let book = passport.passport { await trips.load(account: account, passport: book) }
        isLoaded = true
    }
}

import SwiftUI

/// The friends' feed (docs/social.md): where they were, where they want to go
/// and what they gather. No likes or comments, only actions.
struct FriendsFeedList<Invite: View>: View {
    let model: FriendsFeedModel
    let isLonely: Bool
    @ViewBuilder var invite: () -> Invite

    var body: some View {
        Group {
            if model.isLoaded {
                let known = model.events.filter { FriendsRules.sentence($0) != nil }
                if known.isEmpty {
                    GlassCard {
                        Label { Text(verbatim: FriendsText.s("feed.empty")) } icon: {
                            Image(systemName: "figure.hiking").foregroundStyle(Color.accentColor)
                        }
                        .font(.callout)
                        .foregroundStyle(.secondary)
                    }
                    if isLonely { invite() }
                } else {
                    if let note = model.note { AccountNote(text: note.text, isProblem: note.isProblem) }
                    ForEach(known) { event in
                        FriendEventCard(event: event, model: model)
                            .task { await model.more(after: event) }
                    }
                }
            } else if let failure = model.failure {
                AccountFailure(offline: failure) { Task { await model.load() } }.frame(minHeight: 320)
            } else {
                LoadingState().frame(minHeight: 240)
            }
        }
        .task { await model.load() }
    }
}

private struct FriendEventCard: View {
    let event: FriendEvent
    let model: FriendsFeedModel

    @Environment(Navigator.self) private var navigator

    var body: some View {
        GlassCard {
            VStack(alignment: .leading, spacing: Theme.Space.m) {
                Button { open(event.actor) } label: { header }.buttonStyle(.plain)
                details
            }
        }
    }

    private var header: some View {
        HStack(alignment: .top, spacing: Theme.Space.m) {
            ChatAvatar(url: event.actor.avatar_url, name: event.actor.displayName)
                .overlay(alignment: .bottomTrailing) {
                    if event.kind == "friends", let other = event.other {
                        ChatAvatar(url: other.avatar_url, name: other.displayName, size: 26)
                            .background(Theme.surface, in: Circle())
                            .padding(2)
                            .background(Theme.surface, in: Circle())
                            .offset(x: 8, y: 6)
                    }
                }
            VStack(alignment: .leading, spacing: 2) {
                Text(FriendsRules.sentence(event) ?? AttributedString()).font(.callout).foregroundStyle(.secondary)
                Text(verbatim: ChatsText.rowTime(ChatDate.parse(event.created_at))).font(.caption).foregroundStyle(.secondary)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder private var details: some View {
        switch event.kind {
        case "completed":
            if let tour = event.tour { FriendTourPicture(tour: tour, meta: [tour.region, FriendsText.month(event.month)]) }
        case "wish":
            wish
        case "trip":
            if let tour = event.tour { FriendTourPicture(tour: tour, meta: [tour.region, ChatsText.day(event.trip?.desired_date)]) }
            if let trip = event.trip { seats(trip) }
        case "review":
            if let review = event.review {
                ReviewStars(value: review.rating)
                if let text = review.text, !text.isEmpty { Text(verbatim: text).font(.callout).lineLimit(5) }
            }
            if let tour = event.tour { FriendTourLine(tour: tour) }
        default:
            EmptyView()
        }
    }

    // MARK: - «Хочу поехать»

    @ViewBuilder private var wish: some View {
        let tours = event.tours ?? []
        if (event.count ?? tours.count) == 1, let tour = tours.first {
            FriendTourPicture(tour: tour, meta: [tour.region])
            goWith
        } else {
            VStack(spacing: Theme.Space.s) {
                ForEach(tours, id: \.id) { FriendTourLine(tour: $0) }
            }
        }
    }

    private var goWith: some View {
        let isOn = event.go_with == true
        return Button { Task { await model.toggleGoWith(event) } } label: {
            Label { Text(verbatim: FriendsText.s(isOn ? "goWith.on" : "goWith")) } icon: {
                Image(systemName: isOn ? "checkmark" : "figure.hiking").contentTransition(.symbolEffect(.replace))
            }
        }
        .capsuleButton(isOn ? .secondary : .primary)
        .overlay { Burst(trigger: model.agreed[event.id] ?? 0, radius: 60) }
        .sensoryFeedback(.success, trigger: model.agreed[event.id] ?? 0)
        .disabled(model.busy.contains(event.id))
        .accessibilityAddTraits(isOn ? .isSelected : [])
    }

    // MARK: - A trip together

    @ViewBuilder private func seats(_ trip: FriendEvent.Trip) -> some View {
        let label = FriendsText.s("trip.seats", ["taken": String(trip.taken), "seats": String(trip.seats)])
        VStack(alignment: .leading, spacing: 6) {
            Text(verbatim: label).font(.footnote.weight(.semibold))
            ProgressView(value: Double(min(trip.taken, trip.seats)), total: Double(max(1, trip.seats)))
                .accessibilityHidden(true)
        }
        .animation(.easeInOut(duration: 0.4), value: trip.taken)
        let open = { navigator.open(.web(path: "/trips/\(PushRoutes.escaped(trip.code))")) }
        switch trip.viewer_status {
        case "joined", "requested":
            Button(action: open) {
                Label { Text(verbatim: FriendsText.s(trip.viewer_status == "joined" ? "trip.in" : "trip.asked")) } icon: {
                    Image(systemName: trip.viewer_status == "joined" ? "checkmark" : "clock")
                }
            }
            .capsuleButton(.secondary)
        default:
            Button { Task { await model.join(event) } } label: { Text(verbatim: FriendsText.s("trip.join")) }
                .capsuleButton(.primary)
                .disabled(model.busy.contains(event.id))
            Button(action: open) { Text(verbatim: FriendsText.s("trip.open")) }
                .capsuleButton(.secondary)
        }
    }

    private func open(_ person: FriendPerson) {
        guard let username = person.username, !username.isEmpty else { return }
        navigator.open(.web(path: FriendsRules.profilePath(username)))
    }
}

/// The tour an event is about: its photo, with the place and the time on it.
/// The sentence over it already has the title.
private struct FriendTourPicture: View {
    let tour: FriendTour
    let meta: [String?]

    var body: some View {
        TourOpener(tour: tour) {
            TourPhoto(url: ToursImage.url(tour.cover_url, width: 800))
                .frame(height: 168)
                .overlay(alignment: .bottomLeading) {
                    if let line = FriendsRules.joined(meta) {
                        Text(verbatim: line)
                            .font(.footnote.weight(.semibold))
                            .foregroundStyle(.white)
                            .padding(Theme.Space.m)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background { LinearGradient(colors: [.clear, .black.opacity(0.65)], startPoint: .top, endPoint: .bottom) }
                    }
                }
                .clipShape(RoundedRectangle(cornerRadius: Theme.Radius.control, style: .continuous))
        }
    }
}

/// A tour in a line: a small photo, the title, the region.
private struct FriendTourLine: View {
    let tour: FriendTour

    var body: some View {
        TourOpener(tour: tour) {
            HStack(spacing: Theme.Space.m) {
                TourPhoto(url: ToursImage.url(tour.cover_url, width: 200))
                    .frame(width: 56, height: 56)
                    .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                VStack(alignment: .leading, spacing: 2) {
                    Text(verbatim: tour.title ?? "").font(.callout.weight(.medium)).foregroundStyle(.primary)
                    if let region = tour.region { Text(verbatim: region).font(.footnote).foregroundStyle(.secondary) }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                if tour.visible != false {
                    Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(.tertiary)
                }
            }
            .contentShape(Rectangle())
        }
    }
}

/// Opens a tour's page; a tour taken off the site is only shown.
private struct TourOpener<Content: View>: View {
    let tour: FriendTour
    @ViewBuilder var content: () -> Content

    @Environment(Navigator.self) private var navigator

    var body: some View {
        if let slug = tour.slug, !slug.isEmpty, tour.visible != false {
            Button { navigator.open(.tour(slug: slug)) } label: { content() }
                .buttonStyle(.plain)
                .accessibilityLabel(Text(verbatim: FriendsText.s("tour.open", ["tour": tour.title ?? ""])))
        } else {
            content()
        }
    }
}

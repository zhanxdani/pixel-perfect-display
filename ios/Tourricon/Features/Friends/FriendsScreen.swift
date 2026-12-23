import SwiftUI

/// «Друзья» (/account/friends of the site, docs/ios-friends.md): the feed of
/// friends' trips and the friends themselves — requests, people from the same
/// tours, the list, my own link. The search is over both.
struct FriendsScreen: View {
    @Environment(Navigator.self) private var navigator
    @Environment(SessionStore.self) private var session

    @State private var model: FriendsModel
    @State private var feed: FriendsFeedModel
    @State private var profile = ProfileModel.shared
    @State private var query = ""
    @State private var card: MyCard?
    @State private var question: Question?

    /// What the person is asked before a friend is gone.
    private struct Question: Equatable {
        var action: FriendAction
        var person: FriendPerson
    }

    init() {
        _model = State(initialValue: FriendsModel())
        _feed = State(initialValue: FriendsFeedModel())
    }

    /// For previews.
    init(model: FriendsModel, feed: FriendsFeedModel) {
        _model = State(initialValue: model)
        _feed = State(initialValue: feed)
    }

    private var userID: String? { session.user?.id.uuidString.lowercased() }

    var body: some View {
        Group {
            if model.isLoaded {
                content
            } else if let failure = model.failure {
                AccountFailure(offline: failure) { Task { await model.load() } }
            } else {
                LoadingState()
            }
        }
        .background(Theme.background.ignoresSafeArea())
        .navigationTitle(Text(verbatim: FriendsText.s("title")))
        .navigationBarTitleDisplayMode(.inline)
        .searchable(
            text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: Text(verbatim: FriendsText.s("search.prompt"))
        )
        .textInputAutocapitalization(.never)
        .autocorrectionDisabled()
        .toolbar { toolbar }
        // Runs again on the way back from a chat or a profile: they change the lists.
        .task(id: userID) {
            async let mine: Bool = profile.load(userID: userID)
            await model.load()
            _ = await mine
        }
        .task(id: query) { await model.search(query) }
        .sheet(item: $card) { MyCardSheet(card: $0) }
        .sensoryFeedback(.success, trigger: model.newFriends)
        .animation(.easeInOut(duration: 0.25), value: model.book)
        .noteToast(model.note ?? feed.note) {
            model.noteWasRead()
            feed.noteWasRead()
        }
    }

    private var questionTitle: String {
        guard let question else { return "" }
        return FriendsText.s(question.action == .block ? "block.title" : "remove.title", ["name": question.person.shortName])
    }

    @ToolbarContentBuilder private var toolbar: some ToolbarContent {
        ToolbarItemGroup(placement: .topBarTrailing) {
            if let mine = MyCard(profile.profile) {
                Button { card = mine } label: { Image(systemName: "qrcode") }
                    .accessibilityLabel(Text(verbatim: FriendsText.s("link.qr")))
            }
            Menu {
                Button { navigator.open(.account(.privacy)) } label: {
                    Label { Text(verbatim: FriendsText.s("menu.privacy")) } icon: { Image(systemName: "eye") }
                }
                Button { navigator.open(.account(.blocked)) } label: {
                    Label { Text(verbatim: FriendsText.s("blocked.title")) } icon: { Image(systemName: "hand.raised") }
                }
            } label: {
                Image(systemName: "ellipsis.circle")
            }
            .accessibilityLabel(Text(verbatim: FriendsText.s("menu")))
        }
    }

    // MARK: - The page

    private var content: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: Theme.Space.xl) {
                if query.trimmingCharacters(in: .whitespaces).isEmpty {
                    page
                } else {
                    results
                }
            }
            .padding(Theme.Space.l)
        }
        .scrollDismissesKeyboard(.immediately)
        .refreshable {
            async let lists: Void = model.load()
            if model.tab == .feed { await feed.load() }
            await lists
        }
    }

    @ViewBuilder private var page: some View {
        Picker(selection: $model.tab) {
            Text(verbatim: FriendsText.s("tab.feed")).tag(FriendsTab.feed)
            Text(verbatim: friendsTitle).tag(FriendsTab.friends)
        } label: {
            Text(verbatim: FriendsText.s("title"))
        }
        .pickerStyle(.segmented)
        if model.counts?.username == nil {
            FriendsHint(
                title: FriendsText.s("nick.title"), text: FriendsText.s("nick.text"), action: FriendsText.s("nick.action"), symbol: "at"
            ) { navigator.open(.account(.details)) }
        } else if model.counts?.onboarded == false {
            FriendsHint(
                title: FriendsText.s("privacy.title"), text: FriendsText.s("privacy.text"), action: FriendsText.s("privacy.action"),
                symbol: "eye"
            ) { navigator.open(.account(.privacy)) }
        }
        switch model.tab {
        case .feed: FriendsFeedList(model: feed, isLonely: model.book.friends.isEmpty) { invite(isLonely: true) }
        case .friends: lists
        }
    }

    private var friendsTitle: String {
        let count = model.book.friends.count
        return count == 0 ? FriendsText.s("tab.friends") : "\(FriendsText.s("tab.friends")) · \(count)"
    }

    @ViewBuilder private var lists: some View {
        if !model.book.incoming.isEmpty {
            section("requests") {
                ForEach(model.book.incoming) { person in
                    if person != model.book.incoming.first { Divider() }
                    requestRow(person)
                }
            }
        }
        if !model.book.suggestions.isEmpty {
            section("suggestions") {
                ForEach(model.book.suggestions) { person in
                    if person != model.book.suggestions.first { Divider() }
                    FriendRow(person: person, line: FriendsRules.suggestionLine(person), onOpen: opener(person)) { addButton(person) }
                }
            }
        }
        if !model.book.friends.isEmpty {
            section("list") {
                ForEach(model.book.friends) { person in
                    if person != model.book.friends.first { Divider() }
                    FriendRow(person: person, line: FriendsRules.friendLine(person), onOpen: opener(person)) { friendButtons(person) }
                }
            }
        }
        if !model.book.outgoing.isEmpty {
            section("outgoing") {
                ForEach(model.book.outgoing) { person in
                    if person != model.book.outgoing.first { Divider() }
                    FriendRow(person: person, line: FriendsRules.friendLine(person), onOpen: opener(person)) {
                        RowButton(FriendsText.s("cancel"), isProminent: false) { act(.cancel, person) }
                            .disabled(model.busy.contains(person.id))
                    }
                }
            }
        }
        invite(isLonely: model.book.isLonely)
    }

    @ViewBuilder private var results: some View {
        if FriendsRules.term(query) == nil {
            Text(verbatim: FriendsText.s("search.hint")).font(.callout).foregroundStyle(.secondary)
        } else if let found = model.found {
            if found.isEmpty, model.foundBy != nil {
                EmptyState(title: "search.empty.title", message: "search.empty.text", symbol: "person.fill.questionmark", table: FriendsText.table)
            } else if !found.isEmpty {
                RowGroup {
                    ForEach(found) { person in
                        if person != found.first { Divider() }
                        foundRow(person)
                    }
                }
            }
        } else {
            LoadingState().frame(minHeight: 160)
        }
    }

    // MARK: - Rows

    private func section<Rows: View>(_ title: LocalizedStringKey, @ViewBuilder rows: @escaping () -> Rows) -> some View {
        VStack(alignment: .leading, spacing: Theme.Space.s) {
            SectionHeader(title, table: FriendsText.table)
            RowGroup(content: rows)
        }
    }

    /// A request is answered here, so its two buttons have a line of their own.
    private func requestRow(_ person: FriendPerson) -> some View {
        VStack(alignment: .leading, spacing: Theme.Space.xs) {
            FriendRow(person: person, line: FriendsRules.requestLine(person), onOpen: opener(person)) { EmptyView() }
            HStack(spacing: Theme.Space.s) {
                RowButton(FriendsText.s("accept"), symbol: "checkmark", isWide: true) { act(.accept, person) }
                RowButton(FriendsText.s("decline"), isProminent: false, isWide: true) { act(.decline, person) }
            }
            .disabled(model.busy.contains(person.id))
            .padding(.bottom, Theme.Space.m)
        }
    }

    private func foundRow(_ person: FriendPerson) -> some View {
        let relation = model.book.relation(of: person)
        let state: String? = switch relation {
        case .friend: FriendsText.s("state.friend")
        case .sent: FriendsText.s("state.sent")
        case .received, .none: nil
        }
        return FriendRow(person: person, line: FriendsRules.joined([FriendsRules.friendLine(person), state]), onOpen: opener(person)) {
            switch relation {
            case .friend: friendButtons(person)
            case .sent:
                Image(systemName: "clock").foregroundStyle(.secondary).frame(width: 44, height: 44).accessibilityHidden(true)
            case .received:
                RowButton(FriendsText.s("accept")) { act(.accept, person) }.disabled(model.busy.contains(person.id))
            case .none: addButton(person)
            }
        }
    }

    private func addButton(_ person: FriendPerson) -> some View {
        RowButton(FriendsText.s("add")) { act(.send, person) }
            .disabled(model.busy.contains(person.id))
            .accessibilityLabel(Text(verbatim: FriendsText.s("add.label", ["name": person.displayName])))
    }

    /// «Написать» with the count of unread, and what else can be done with a friend.
    private func friendButtons(_ person: FriendPerson) -> some View {
        HStack(spacing: 0) {
            if let username = person.username, !username.isEmpty {
                let unread = model.unread[username] ?? 0
                Button { navigator.open(.chat(id: username)) } label: {
                    Image(systemName: "bubble.left")
                        .font(.title3)
                        .frame(width: 44, height: 44)
                        .overlay(alignment: .topTrailing) { if unread > 0 { UnreadBadge(count: unread) } }
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .foregroundStyle(Color.accentColor)
                .accessibilityLabel(Text(verbatim: FriendsText.s("write.label", ["name": person.displayName])))
                .accessibilityValue(Text(verbatim: unread > 0 ? ChatsText.string("list.unread", ["n": String(unread)]) : ""))
            }
            Menu {
                Button(role: .destructive) { question = Question(action: .remove, person: person) } label: {
                    Label { Text(verbatim: FriendsText.s("remove")) } icon: { Image(systemName: "person.badge.minus") }
                }
                .tint(.red)
                Button(role: .destructive) { question = Question(action: .block, person: person) } label: {
                    Label { Text(verbatim: FriendsText.s("block")) } icon: { Image(systemName: "hand.raised") }
                }
                .tint(.red)
            } label: {
                Image(systemName: "ellipsis").font(.body).foregroundStyle(.secondary).frame(width: 36, height: 44).contentShape(Rectangle())
            }
            .accessibilityLabel(Text(verbatim: FriendsText.s("more.label", ["name": person.displayName])))
            // On the row, not on the page: the system draws the question with an
            // arrow to where it is asked, and that must be this person.
            .confirmationDialog(
                Text(verbatim: questionTitle),
                isPresented: Binding(get: { question?.person.id == person.id }, set: { if !$0 { question = nil } }),
                titleVisibility: .visible, presenting: question
            ) { question in
                Button(role: .destructive) {
                    Task { await model.act(question.action, on: question.person) }
                } label: {
                    Text(verbatim: FriendsText.s(question.action == .block ? "block.confirm" : "remove.confirm"))
                }
            } message: { question in
                Text(verbatim: FriendsText.s(question.action == .block ? "block.text" : "remove.text"))
            }
        }
        // The two icons stand side by side; larger, they would run into each other.
        .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
        .disabled(model.busy.contains(person.id))
    }

    @ViewBuilder private func invite(isLonely: Bool) -> some View {
        if let mine = MyCard(profile.profile) { InviteCard(card: mine, isLonely: isLonely) { card = mine } }
    }

    private func act(_ action: FriendAction, _ person: FriendPerson) {
        Task { await model.act(action, on: person) }
    }

    /// Another person's profile is the site's page. Nil: they have no nickname, so no page.
    private func opener(_ person: FriendPerson) -> (() -> Void)? {
        guard let username = person.username, !username.isEmpty else { return nil }
        return { navigator.open(.web(path: FriendsRules.profilePath(username))) }
    }
}

// MARK: - Parts

/// A person in a list: the photo, the name, a line under it, buttons.
struct FriendRow<Buttons: View>: View {
    let person: FriendPerson
    let line: String?
    var onOpen: (() -> Void)?
    @ViewBuilder var buttons: () -> Buttons

    @Environment(\.dynamicTypeSize) private var textSize

    var body: some View {
        // Large text has no room for buttons beside the name.
        let layout = textSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 0))
            : AnyLayout(HStackLayout(spacing: Theme.Space.s))
        layout {
            if let onOpen {
                Button(action: onOpen) { who }.buttonStyle(.plain)
            } else {
                who
            }
            buttons()
        }
        .padding(.vertical, Theme.Space.s)
    }

    private var who: some View {
        HStack(spacing: Theme.Space.m) {
            ChatAvatar(url: person.avatar_url, name: person.displayName)
            VStack(alignment: .leading, spacing: 2) {
                Text(verbatim: person.displayName).font(.body.weight(.medium)).foregroundStyle(.primary)
                if let line { Text(verbatim: line).font(.footnote).foregroundStyle(.secondary) }
                if let organizer = person.organizer {
                    Label { Text(verbatim: organizer.name ?? FriendsText.s("organizer")) } icon: { Image(systemName: "checkmark.seal.fill") }
                        .font(.caption)
                        .foregroundStyle(Color.accentColor)
                        .accessibilityLabel(Text(verbatim: [FriendsText.s("organizer"), organizer.name ?? ""].joined(separator: " ")))
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }
}

/// A small capsule at the end of a row.
struct RowButton: View {
    let title: String
    var symbol: String?
    var isProminent = true
    var isWide = false
    let action: () -> Void

    init(_ title: String, symbol: String? = nil, isProminent: Bool = true, isWide: Bool = false, action: @escaping () -> Void) {
        self.title = title
        self.symbol = symbol
        self.isProminent = isProminent
        self.isWide = isWide
        self.action = action
    }

    var body: some View {
        Button(action: action) {
            HStack(spacing: 6) {
                if let symbol { Image(systemName: symbol).imageScale(.small).accessibilityHidden(true) }
                Text(verbatim: title)
            }
            .font(.subheadline.weight(.semibold))
            .multilineTextAlignment(.center)
            .padding(.horizontal, 14)
            .frame(maxWidth: isWide ? .infinity : nil, minHeight: 36)
            .padding(.vertical, 2)
            .foregroundStyle(isProminent ? Theme.onAccent : Color.primary)
            .background(isProminent ? Color.accentColor : Color(.secondarySystemFill), in: Capsule())
            // The capsule is smaller than a finger: the touch is not.
            .padding(.vertical, 2)
            .contentShape(Rectangle())
        }
        .buttonStyle(RowButtonPress())
    }
}

private struct RowButtonPress: ButtonStyle {
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label.opacity(isEnabled ? (configuration.isPressed ? 0.6 : 1) : 0.45)
    }
}

/// What happened, over the page: the list under the finger does not move, and a
/// person far down it sees it too. Goes by itself; VoiceOver reads it out.
private struct NoteToast: ViewModifier {
    let note: FriendsModel.Note?
    let onEnd: () -> Void

    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func body(content: Content) -> some View {
        content
            .overlay(alignment: .bottom) {
                if let note {
                    HStack(spacing: Theme.Space.s) {
                        Image(systemName: note.isProblem ? "exclamationmark.triangle.fill" : "checkmark.circle.fill")
                            .foregroundStyle(note.isProblem ? Color.red : Color.accentColor)
                            .accessibilityHidden(true)
                        Text(verbatim: note.text).font(.callout.weight(.medium))
                    }
                    .padding(.horizontal, Theme.Space.l)
                    .padding(.vertical, Theme.Space.m)
                    .background(.regularMaterial, in: RoundedRectangle(cornerRadius: Theme.Radius.card, style: .continuous))
                    .shadow(color: .black.opacity(0.2), radius: 12, y: 4)
                    .padding(Theme.Space.l)
                    .onTapGesture(perform: onEnd)
                    .transition(reduceMotion ? .opacity : .move(edge: .bottom).combined(with: .opacity))
                    .id(note.id)
                }
            }
            .animation(Motion.spring, value: note)
            .task(id: note) {
                guard let note else { return }
                AccessibilityNotification.Announcement(note.text).post()
                try? await Task.sleep(for: .seconds(note.isProblem ? 6 : 3))
                if !Task.isCancelled { onEnd() }
            }
    }
}

extension View {
    func noteToast(_ note: FriendsModel.Note?, onEnd: @escaping () -> Void) -> some View {
        modifier(NoteToast(note: note, onEnd: onEnd))
    }
}

/// Something to do before friends can work: a nickname, who sees the profile.
private struct FriendsHint: View {
    let title: String
    let text: String
    let action: String
    let symbol: String
    let onAction: () -> Void

    var body: some View {
        GlassCard {
            VStack(alignment: .leading, spacing: Theme.Space.m) {
                Label { Text(verbatim: title) } icon: { Image(systemName: symbol).foregroundStyle(Color.accentColor) }
                    .font(.headline)
                Text(verbatim: text).font(.callout).foregroundStyle(.secondary)
                Button(action: onAction) { Text(verbatim: action) }.capsuleButton(.primary)
            }
        }
    }
}

// MARK: - «Заблокированные»

/// «Заблокированные»: the way to undo a block.
struct BlockedTravellersScreen: View {
    @State private var model: BlockedModel

    init() { _model = State(initialValue: BlockedModel()) }

    /// For previews.
    init(model: BlockedModel) { _model = State(initialValue: model) }

    var body: some View {
        Group {
            if let people = model.people {
                if people.isEmpty {
                    EmptyState(title: "blocked.empty.title", message: "blocked.empty.text", symbol: "hand.raised", table: FriendsText.table)
                } else {
                    list(people)
                }
            } else if let failure = model.failure {
                AccountFailure(offline: failure) { Task { await model.load() } }
            } else {
                LoadingState()
            }
        }
        .background(Theme.background.ignoresSafeArea())
        .navigationTitle(Text(verbatim: FriendsText.s("blocked.title")))
        .navigationBarTitleDisplayMode(.inline)
        .task { await model.load() }
        .animation(.easeInOut(duration: 0.25), value: model.people)
        .noteToast(model.note) { model.noteWasRead() }
    }

    private func list(_ people: [FriendPerson]) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Space.l) {
                Text(verbatim: FriendsText.s("blocked.text")).font(.callout).foregroundStyle(.secondary)
                RowGroup {
                    ForEach(people) { person in
                        if person != people.first { Divider() }
                        FriendRow(person: person, line: nil) {
                            RowButton(FriendsText.s("unblock"), isProminent: false) { Task { await model.unblock(person) } }
                                .disabled(model.busy.contains(person.id))
                        }
                    }
                }
            }
            .padding(Theme.Space.l)
        }
        .refreshable { await model.load() }
    }
}

// MARK: - Previews

#if DEBUG
enum FriendSamples {
    static func person(_ id: String, _ name: String, _ nick: String, city: String? = nil, mutual: Int? = nil) -> FriendPerson {
        FriendPerson(id: id, username: nick, name: name, first_name: name.components(separatedBy: " ").first, city: city, mutual: mutual)
    }

    static let tour = FriendTour(id: "t", slug: "ala-kul", title: "Озеро Ала-Куль", region: "Иссык-Куль", visible: true)

    static let book = FriendBook(
        incoming: [person("1", "Нурлан Асанов", "nurlan", mutual: 3)],
        outgoing: [person("2", "Дана", "dana_k")],
        friends: [person("3", "Айгерим Токтогулова", "aigerim", city: "Каракол"), person("4", "Бакыт", "bakyt")]
    )

    static let events = [
        FriendEvent(id: "a", kind: "completed", created_at: "2026-12-20T10:00:00Z", actor: book.friends[0], tour: tour, month: "2026-08"),
        FriendEvent(id: "b", kind: "wish", created_at: "2026-12-19T10:00:00Z", actor: book.friends[1], tours: [tour], count: 1, go_with: false),
        FriendEvent(
            id: "c", kind: "trip", created_at: "2026-12-18T10:00:00Z", actor: book.friends[1], tour: tour,
            trip: .init(code: "abc", seats: 6, taken: 2, desired_date: "2027-07-05", viewer_status: nil)
        ),
        FriendEvent(id: "d", kind: "friends", created_at: "2026-12-17T10:00:00Z", actor: book.friends[0], other: book.outgoing[0]),
    ]
}

#Preview("Друзья") {
    NavigationStack {
        FriendsScreen(
            model: FriendsModel(sample: FriendSamples.book, counts: SocialCounts(onboarded: true, username: "aigul")),
            feed: FriendsFeedModel(sample: FriendSamples.events)
        )
    }
    .environment(Navigator())
    .environment(SessionStore.shared)
}
#endif

import SwiftUI

/// The screens of the person's own account (docs/ios-profile.md), by route.
/// A guest is asked to sign in first.
struct AccountDestination: View {
    let part: AccountRoute

    @Environment(SessionStore.self) private var session

    var body: some View {
        // The farewell is shown to somebody who is no longer signed in.
        if session.isSignedIn || part == .deletion {
            switch part {
            case .bookings: MyBookingsScreen()
            case .reviews: MyReviewsScreen()
            case .friends: FriendsScreen()
            case .blocked: BlockedTravellersScreen()
            case .details: TravellerDetailsScreen()
            case .settings: AccountSettingsScreen()
            case .password: AccountPasswordScreen()
            case .privacy: ProfilePrivacyScreen()
            case .messengers: MessengersScreen()
            case .deletion: AccountDeletionScreen()
            }
        } else if session.isReady {
            AccountGuest()
        } else {
            LoadingState()
        }
    }
}

/// A link to an account's screen opened by a guest.
struct AccountGuest: View {
    @Environment(SignInGate.self) private var gate

    var body: some View {
        EmptyState(
            title: "guest.title", message: "guest.text", symbol: "person.crop.circle", table: AccountText.table,
            actionTitle: "guest.signIn"
        ) { gate.signIn() }
            .background(Theme.background.ignoresSafeArea())
    }
}

/// «Настройки»: the account, Telegram, the language, the site's pages that
/// have no screen here, the documents and the way out for good.
struct AccountSettingsScreen: View {
    @Environment(Navigator.self) private var navigator
    @Environment(SessionStore.self) private var session
    @Environment(\.openURL) private var openURL

    @State private var profile = ProfileModel.shared
    @State private var telegram: TelegramStatus?

    private static let table = AccountText.table

    /// An account made with Google, Telegram or WhatsApp has no password to change.
    private var hasPassword: Bool {
        guard let user = session.user, let email = user.email, !TravellerRules.isServiceEmail(email) else { return false }
        return user.identities.map { $0.contains { $0.provider == "email" } } ?? true
    }

    var body: some View {
        ScrollView {
            VStack(spacing: Theme.Space.xl) {
                section("settings.account") {
                    ListRow("settings.details", symbol: "person.text.rectangle", table: Self.table) {
                        navigator.open(.account(.details))
                    }
                    if hasPassword {
                        Divider()
                        ListRow("settings.password", symbol: "key", table: Self.table) { navigator.open(.account(.password)) }
                    }
                    Divider()
                    ListRow("settings.privacy", symbol: "eye", table: Self.table) { navigator.open(.account(.privacy)) }
                }
                section("settings.connect") {
                    ListRow("settings.telegram", symbol: "paperplane", table: Self.table, value: telegramValue) {
                        navigator.open(.account(.messengers))
                    }
                    Divider()
                    ListRow("settings.notifications", symbol: "bell", table: Self.table) { navigator.open(.notificationSettings) }
                }
                section("settings.app") {
                    // The app's language is one of the phone's own settings.
                    ListRow(
                        "settings.language", subtitle: "settings.language.hint", symbol: "globe", table: Self.table,
                        value: AccountText.s("language")
                    ) {
                        if let url = URL(string: UIApplication.openSettingsURLString) { openURL(url) }
                    }
                }
                section("settings.site") {
                    if profile.isOrganizer {
                        ListRow("settings.plan", symbol: "crown", table: Self.table) { navigator.open(.web(path: "/organizer/plan")) }
                        Divider()
                    }
                    ListRow("settings.contests", symbol: "camera", table: Self.table) {
                        navigator.open(.web(path: AccountRoute.details.path))
                    }
                    Divider()
                    ListRow("settings.tutorials", symbol: "play.rectangle", table: Self.table) {
                        navigator.open(.web(path: "/tutorials"))
                    }
                }
                section("settings.about") {
                    ListRow("settings.privacyPolicy", symbol: "hand.raised", table: Self.table) { navigator.open(.web(path: "/privacy")) }
                    Divider()
                    ListRow("settings.terms", symbol: "doc.text", table: Self.table) { navigator.open(.web(path: "/terms")) }
                    Divider()
                    ListRow("settings.version", symbol: "info.circle", table: Self.table, value: Self.version)
                }
                RowGroup {
                    ListRow("settings.delete", symbol: "trash", table: Self.table, tint: .red) { navigator.open(.account(.deletion)) }
                }
            }
            .padding(Theme.Space.l)
        }
        .background(Theme.background.ignoresSafeArea())
        .navigationTitle(Text("settings.title", tableName: Self.table))
        .navigationBarTitleDisplayMode(.inline)
        .task(id: session.user?.id) {
            await profile.load(userID: session.user?.id.uuidString.lowercased())
            telegram = (try? await rpc(MyTelegramStatus())) ?? telegram
        }
    }

    private var telegramValue: String? {
        guard let telegram else { return nil }
        if !telegram.linked { return AccountText.s("telegram.off") }
        return AccountText.s(telegram.connected ? "telegram.on" : "telegram.attention")
    }

    private static let version: String = {
        let info = Bundle.main.infoDictionary
        let version = info?["CFBundleShortVersionString"] as? String ?? "1.0"
        return (info?["CFBundleVersion"] as? String).map { "\(version) (\($0))" } ?? version
    }()

    private func section(_ title: LocalizedStringKey, @ViewBuilder rows: @escaping () -> some View) -> some View {
        VStack(alignment: .leading, spacing: Theme.Space.s) {
            SectionHeader(title, table: Self.table)
            RowGroup(content: rows)
        }
    }
}

// MARK: - Password

/// «Смена пароля»: the current one, the new one twice.
struct AccountPasswordScreen: View {
    @Environment(SessionStore.self) private var session
    @Environment(\.dismiss) private var dismiss

    @State private var current = ""
    @State private var next = ""
    @State private var again = ""
    @State private var problems: [TravellerRules.PasswordField: TravellerRules.PasswordProblem] = [:]
    @State private var problem: String?
    @State private var isSaving = false
    @State private var isDone = false
    @FocusState private var focus: TravellerRules.PasswordField?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Space.l) {
                if isDone {
                    AccountNote(text: AccountText.s("password.changed"))
                    Button { dismiss() } label: { Text(verbatim: AccountText.s("done")) }.capsuleButton(.primary)
                } else {
                    if let problem { AccountNote(text: problem, isProblem: true) }
                    // The system's password app must know whose password it is.
                    if let email = session.user?.email {
                        Text(verbatim: email).font(.callout).foregroundStyle(.secondary).textContentType(.username)
                    }
                    field(.current, "password.current", $current, type: .password)
                    field(.next, "password.next", $next, type: .newPassword, hint: "password.hint")
                    field(.again, "password.again", $again, type: .newPassword)
                    Button(action: save) {
                        if isSaving { ProgressView() } else { Text(verbatim: AccountText.s("password.submit")) }
                    }
                    .capsuleButton(.primary)
                    .disabled(isSaving || current.isEmpty || next.isEmpty || again.isEmpty)
                }
            }
            .padding(Theme.Space.l)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(Theme.background.ignoresSafeArea())
        .navigationTitle(Text(verbatim: AccountText.s("password.title")))
        .navigationBarTitleDisplayMode(.inline)
        .sensoryFeedback(.success, trigger: isDone)
    }

    private func field(
        _ name: TravellerRules.PasswordField, _ label: String, _ text: Binding<String>, type: UITextContentType, hint: String? = nil
    ) -> some View {
        let words = problems[name].map { AccountText.s("password.problem.\($0.rawValue)") }
        return EditorField(label: AccountText.s(label), hint: hint.map { AccountText.s($0) }, error: words) {
            SecureField("", text: text)
                .textContentType(type)
                .focused($focus, equals: name)
                .submitLabel(name == .again ? .go : .next)
                .onSubmit {
                    switch name {
                    case .current: focus = .next
                    case .next: focus = .again
                    case .again: save()
                    }
                }
                .onChange(of: text.wrappedValue) { problems[name] = nil }
                .padding(.horizontal, Theme.Space.m)
                .frame(minHeight: 48)
                .background(
                    Color(.secondarySystemGroupedBackground),
                    in: RoundedRectangle(cornerRadius: Theme.Radius.control, style: .continuous)
                )
                .overlay {
                    RoundedRectangle(cornerRadius: Theme.Radius.control, style: .continuous)
                        .strokeBorder(words == nil ? Color.primary.opacity(0.12) : Color.red, lineWidth: 1)
                }
                .accessibilityLabel(Text(verbatim: AccountText.s(label)))
        }
    }

    private func save() {
        guard !isSaving, let email = session.user?.email else { return }
        problem = nil
        problems = TravellerRules.password(current: current, next: next, again: again)
        guard problems.isEmpty else { return }
        focus = nil
        isSaving = true
        Task {
            defer { isSaving = false }
            do {
                try await AccountPassword.check(email: email, password: current)
            } catch {
                if SignInFailure.codes(error).contains("invalid_credentials") {
                    problems[.current] = .wrongCurrent
                } else {
                    problem = AccountText.failure(error)
                }
                return
            }
            do {
                try await AccountPassword.change(to: next)
                isDone = true
            } catch {
                problem = AccountText.failure(error)
            }
        }
    }
}

// MARK: - Who sees my profile

/// «Кто видит мой профиль»: each part has its own circle of people. A change
/// is saved at once; before the first choice nothing is, until «Готово».
struct ProfilePrivacyScreen: View {
    @Environment(Navigator.self) private var navigator
    @Environment(SessionStore.self) private var session

    @State private var profile = ProfileModel.shared
    @State private var privacy: TravellerPrivacy?
    /// What the server has: a refused change returns to it.
    @State private var stored: TravellerPrivacy?
    @State private var failure: Bool?
    @State private var problem: String?
    @State private var isSaving = false
    @State private var saves = 0
    /// The changes on their way: an older answer must not undo a newer choice.
    @State private var sequence = 0

    private var userID: String? { session.user?.id.uuidString.lowercased() }
    private var isFirstTime: Bool { profile.profile?.social_onboarded_at == nil }

    var body: some View {
        Group {
            if let privacy, profile.profile != nil {
                content(privacy)
            } else if let failure {
                AccountFailure(offline: failure) { Task { await load() } }
            } else {
                LoadingState()
            }
        }
        .background(Theme.background.ignoresSafeArea())
        .navigationTitle(Text(verbatim: AccountText.s("privacy.title")))
        .navigationBarTitleDisplayMode(.inline)
        .task(id: userID) { await load() }
        .sensoryFeedback(.success, trigger: saves)
    }

    private func content(_ privacy: TravellerPrivacy) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Space.l) {
                Text(verbatim: AccountText.s("privacy.text")).font(.callout).foregroundStyle(.secondary)
                if isFirstTime { AccountNote(text: AccountText.s("privacy.likes")) }
                if let problem { AccountNote(text: problem, isProblem: true) }
                RowGroup {
                    ForEach(Array(TravellerPrivacy.sections.enumerated()), id: \.element.name) { index, section in
                        if index > 0 { Divider() }
                        PrivacyRow(
                            title: AccountText.s("privacy.section.\(section.name)"), options: TravellerPrivacy.audiences,
                            words: "privacy.audience", value: binding(section.value)
                        )
                    }
                }
                RowGroup {
                    PrivacyRow(
                        title: AccountText.s("privacy.whoCanAdd"), options: TravellerPrivacy.whoCanAdd,
                        words: "privacy.who", value: binding(\.who_can_add)
                    )
                }
                Text(verbatim: AccountText.s("privacy.everyone")).font(.footnote).foregroundStyle(.secondary)
                    .padding(.horizontal, Theme.Space.xs)
                if isFirstTime {
                    Button { Task { await finish() } } label: {
                        if isSaving { ProgressView() } else { Text(verbatim: AccountText.s("done")) }
                    }
                    .capsuleButton(.primary)
                    .disabled(isSaving)
                } else if let nick = profile.profile?.username, !nick.isEmpty {
                    Button { navigator.open(.web(path: "/u/\(nick)")) } label: { Text(verbatim: AccountText.s("privacy.open")) }
                        .capsuleButton(.secondary)
                }
            }
            .padding(Theme.Space.l)
        }
    }

    private func load() async {
        guard let userID else { return }
        failure = nil
        async let known = profile.load(userID: userID, force: true)
        do {
            let read = try await TravellerPrivacy.load(userID: userID)
            guard await known else {
                failure = !Reachability.shared.isOnline
                return
            }
            privacy = read
            stored = read
        } catch {
            _ = await known
            if privacy == nil { failure = RpcFailure.isOffline(error) }
        }
    }

    private func binding(_ path: WritableKeyPath<TravellerPrivacy, String>) -> Binding<String> {
        Binding(
            get: { privacy?[keyPath: path] ?? "" },
            set: { value in
                guard let privacy, privacy[keyPath: path] != value else { return }
                self.privacy?[keyPath: path] = value
                if !isFirstTime { Task { await save() } }
            }
        )
    }

    private func save() async {
        guard let next = privacy else { return }
        sequence += 1
        let mine = sequence
        problem = nil
        do {
            let answer = try await rpc(SaveProfilePrivacy(next))
            stored = answer
            if mine == sequence { privacy = answer }
        } catch {
            guard mine == sequence else { return }
            privacy = stored
            problem = AccountText.failure(error)
        }
    }

    private func finish() async {
        guard let privacy else { return }
        isSaving = true
        defer { isSaving = false }
        problem = nil
        do {
            // «Достижения» first: once the profile is open, it must be as chosen.
            _ = try await rpc(SaveProfilePrivacy(privacy))
            _ = try await rpc(CompleteSocialOnboarding(privacy))
            await profile.load(userID: userID, force: true)
            saves += 1
        } catch {
            problem = AccountText.failure(error)
        }
    }
}

/// «Отзывы — Все»: a menu of who may see the part.
private struct PrivacyRow: View {
    let title: String
    let options: [String]
    /// The start of the options' keys in Account.strings.
    let words: String
    @Binding var value: String

    @Environment(\.dynamicTypeSize) private var textSize

    var body: some View {
        // Large text has no room for the title beside the value: it goes above.
        let isLarge = textSize.isAccessibilitySize
        let line = isLarge ? AnyLayout(VStackLayout(alignment: .leading, spacing: 0)) : AnyLayout(HStackLayout(spacing: Theme.Space.s))
        line {
            Text(verbatim: title).font(.body).frame(maxWidth: .infinity, alignment: .leading).accessibilityHidden(true)
            Picker(selection: $value) {
                ForEach(options, id: \.self) { Text(verbatim: AccountText.s("\(words).\($0)")).tag($0) }
            } label: {
                Text(verbatim: title)
            }
            .pickerStyle(.menu)
            .labelsHidden()
            .fixedSize()
            .padding(.leading, isLarge ? -Theme.Space.m : 0)
        }
        .padding(.vertical, isLarge ? Theme.Space.s : 0)
        .frame(minHeight: 48)
    }
}

// MARK: - Deleting the account

/// «Удаление аккаунта»: what goes and what stays, the word to type, and the
/// button. An open booking stops it: the reason is said in words.
struct AccountDeletionScreen: View {
    @Environment(Navigator.self) private var navigator
    @Environment(SessionStore.self) private var session

    /// The three symbols are of three widths; their lines start together.
    @ScaledMetric(relativeTo: .callout) private var iconColumn: CGFloat = 26

    @State private var typed = ""
    @State private var problem: String?
    @State private var isDeleting = false
    @State private var isDone = false

    var body: some View {
        Group {
            if isDone {
                EmptyState(
                    title: "delete.done", message: "delete.done.text", symbol: "checkmark.circle", table: AccountText.table,
                    actionTitle: "done"
                ) { navigator.show(.profile) }
            } else if session.isSignedIn {
                form
            } else if session.isReady {
                AccountGuest()
            } else {
                LoadingState()
            }
        }
        .background(Theme.background.ignoresSafeArea())
        .navigationTitle(Text(verbatim: AccountText.s("delete.title")))
        .navigationBarTitleDisplayMode(.inline)
        .navigationBarBackButtonHidden(isDeleting || isDone)
    }

    private var form: some View {
        let word = AccountText.s("delete.word")
        return ScrollView {
            VStack(alignment: .leading, spacing: Theme.Space.l) {
                Text(verbatim: AccountText.s("delete.text")).font(.body)
                GlassCard {
                    VStack(alignment: .leading, spacing: Theme.Space.m) {
                        ForEach(["delete.goes", "delete.stays", "delete.open"], id: \.self) { key in
                            Label {
                                Text(verbatim: AccountText.s(key)).font(.callout)
                            } icon: {
                                Image(systemName: key == "delete.goes" ? "trash" : key == "delete.stays" ? "archivebox" : "hourglass")
                                    .foregroundStyle(.secondary)
                                    .frame(width: iconColumn)
                            }
                        }
                    }
                }
                if let problem { AccountNote(text: problem, isProblem: true) }
                EditorTextField(
                    label: AccountText.s("delete.confirm", ["word": word]), text: $typed, placeholder: word
                )
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .disabled(isDeleting)
                Button(role: .destructive) { Task { await delete() } } label: {
                    if isDeleting { ProgressView() } else { Text(verbatim: AccountText.s("delete.button")) }
                }
                .capsuleButton(.destructive)
                .disabled(isDeleting || !TravellerRules.confirms(typed, word: word))
            }
            .padding(Theme.Space.l)
        }
        .scrollDismissesKeyboard(.interactively)
    }

    private func delete() async {
        guard !isDeleting, let userID = session.user?.id.uuidString.lowercased(),
              TravellerRules.confirms(typed, word: AccountText.s("delete.word")) else { return }
        isDeleting = true
        problem = nil
        defer { isDeleting = false }
        do {
            await ProfileModel.shared.load(userID: userID)
            try await AccountDeletion.run(userID: userID, photo: ProfileModel.shared.profile?.avatar_url)
        } catch {
            problem = AccountText.failure(error)
            return
        }
        isDone = true
        await session.signOut()
        await ProfileModel.shared.load(userID: nil)
    }
}

#Preview("Настройки") {
    NavigationStack { AccountSettingsScreen() }
        .environment(Navigator())
        .environment(SessionStore.shared)
}

#Preview("Удаление") {
    NavigationStack { AccountDeletionScreen() }
        .environment(Navigator())
        .environment(SessionStore.shared)
        .environment(SignInGate.shared)
}

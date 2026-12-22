import Observation
import PhotosUI
import SwiftUI

/// «Личные данные»: the photo, the names, the nickname, the city, the cover,
/// «О себе» and the phone (ProfileCompletePage and ProfilePage of the site).
@MainActor
@Observable
final class TravellerDetailsModel {
    enum Phase: Equatable {
        case loading, ready
        case failed(offline: Bool)
    }

    enum Nick: Equatable { case unknown, checking, free, taken }

    private(set) var phase: Phase = .loading
    var draft = TravellerDraft()
    private(set) var problems: [TravellerField: TravellerProblem] = [:]
    private(set) var nick: Nick = .unknown
    private(set) var isSaving = false
    private(set) var isSendingPhoto = false
    private(set) var problem: String?
    private(set) var note: String?
    /// Grows when «Сохранить» finds something to correct: the form shows it.
    private(set) var refusals = 0
    /// The form as it was read or last saved.
    private var saved = TravellerDraft()

    @ObservationIgnored let profile: ProfileModel
    @ObservationIgnored private let isSample: Bool

    init() {
        profile = .shared
        isSample = false
    }

    /// For previews and tests: no network.
    init(sample: ProfileSummary) {
        profile = ProfileModel(profile: sample)
        isSample = true
        open(sample)
    }

    var isChanged: Bool { draft.clean != saved.clean }

    private func open(_ summary: ProfileSummary) {
        draft = TravellerDraft(summary)
        saved = draft
        phase = .ready
    }

    /// The form opens from what the server says now: what is saved replaces
    /// the whole profile, an old copy would undo a change made elsewhere.
    func load(userID: String?) async {
        guard !isSample, phase != .ready, let userID else { return }
        phase = .loading
        let answered = await profile.load(userID: userID, force: true)
        guard answered, let summary = profile.profile else {
            phase = .failed(offline: !Reachability.shared.isOnline)
            return
        }
        open(summary)
    }

    func words(_ field: TravellerField) -> String? { problems[field].map { AccountText.s("details.problem.\($0.rawValue)") } }

    /// The person corrects a field: its remark goes away.
    func edited(_ field: TravellerField) { problems[field] = nil }

    /// Asks whether the nickname is free, a moment after the last letter.
    func checkNick() async {
        let typed = TravellerRules.nick(draft.nick)
        nick = .unknown
        guard typed != TravellerRules.nick(saved.nick), TravellerRules.isNick(typed), !isSample else { return }
        nick = .checking
        try? await Task.sleep(for: .milliseconds(400))
        guard !Task.isCancelled else { return }
        let isFree = try? await rpc(UsernameAvailable(_username: typed))
        guard !Task.isCancelled, typed == TravellerRules.nick(draft.nick) else { return }
        nick = isFree.map { $0 ? .free : .taken } ?? .unknown
    }

    /// True: saved.
    func save(userID: String?) async -> Bool {
        guard !isSaving else { return false }
        problem = nil
        note = nil
        problems = TravellerRules.validate(draft)
        if nick == .taken, problems[.nick] == nil { problems[.nick] = .nickTaken }
        guard problems.isEmpty else {
            refusals += 1
            return false
        }
        isSaving = true
        defer { isSaving = false }
        let clean = draft.clean
        if !isSample {
            do {
                _ = try await rpc(SaveMyProfile(
                    first_name: clean.firstName, last_name: clean.lastName, username: clean.nick,
                    bio: clean.bio.isEmpty ? nil : clean.bio, phone: clean.phone.isEmpty ? nil : clean.phone,
                    city: clean.city, cover: clean.cover.rawValue
                ))
            } catch {
                if let refusal = ToursFailure.codes(error).lazy.compactMap(TravellerRules.refusal).first {
                    problems[refusal.field] = refusal.problem
                    refusals += 1
                } else {
                    problem = AccountText.failure(error)
                }
                return false
            }
            await profile.load(userID: userID, force: true)
        }
        draft = clean
        saved = clean
        nick = .unknown
        return true
    }

    // MARK: The photo: saved at once, apart from the form

    func setPhoto(_ jpeg: Data, userID: String?) async {
        await changePhoto(userID: userID, done: "photo.uploaded") { try await AvatarStore.set(jpeg, userID: $0) }
    }

    func removePhoto(userID: String?) async {
        await changePhoto(userID: userID, done: "photo.removed") { try await AvatarStore.clear(userID: $0) }
    }

    private func changePhoto(userID: String?, done: String, _ work: (String) async throws -> Void) async {
        guard let userID, !isSendingPhoto, !isSample else { return }
        problem = nil
        note = nil
        isSendingPhoto = true
        defer { isSendingPhoto = false }
        do {
            try await work(userID)
        } catch {
            problem = AccountText.failure(error)
            return
        }
        await profile.load(userID: userID, force: true)
        note = AccountText.s(done)
    }

    func photoIsUnreadable() { problem = AccountText.s("photo.loadError") }
}

struct TravellerDetailsScreen: View {
    @Environment(SessionStore.self) private var session
    @Environment(\.dismiss) private var dismiss

    @State private var model: TravellerDetailsModel
    @State private var picked: PhotosPickerItem?
    @State private var isPicking = false
    @State private var cropping: Picked?
    @State private var asksToLeave = false
    @State private var savedCount = 0
    @FocusState private var focus: TravellerField?

    private struct Picked: Identifiable {
        let id = UUID()
        let image: UIImage
    }

    init(model: TravellerDetailsModel? = nil) { _model = State(initialValue: model ?? TravellerDetailsModel()) }

    private var userID: String? { session.user?.id.uuidString.lowercased() }

    var body: some View {
        Group {
            switch model.phase {
            case .loading:
                LoadingState()
            case .failed(let offline):
                AccountFailure(offline: offline) { Task { await model.load(userID: userID) } }
            case .ready:
                form
            }
        }
        .background(Theme.background.ignoresSafeArea())
        .navigationTitle(Text(verbatim: AccountText.s("details.title")))
        .navigationBarTitleDisplayMode(.inline)
        .navigationBarBackButtonHidden(model.isChanged)
        .toolbar { toolbar }
        .task(id: userID) { await model.load(userID: userID) }
        .task(id: model.draft.nick) { await model.checkNick() }
        .photosPicker(isPresented: $isPicking, selection: $picked, matching: .images)
        .onChange(of: picked) { _, item in
            guard let item else { return }
            picked = nil
            Task { await open(item) }
        }
        .sheet(item: $cropping) { picked in
            PhotoCropSheet(photo: picked.image) { jpeg in Task { await model.setPhoto(jpeg, userID: userID) } }
        }
        .sensoryFeedback(.success, trigger: savedCount)
    }

    @ToolbarContentBuilder private var toolbar: some ToolbarContent {
        if model.isChanged {
            ToolbarItem(placement: .cancellationAction) {
                // A cross: the word leaves no room for the title in Kyrgyz.
                Button { asksToLeave = true } label: { Image(systemName: "xmark") }
                    .accessibilityLabel(Text(verbatim: AccountText.s("cancel")))
                    .confirmationDialog(
                        Text(verbatim: AccountText.s("details.leave")), isPresented: $asksToLeave, titleVisibility: .visible
                    ) {
                        Button(AccountText.s("details.leave.yes"), role: .destructive) { dismiss() }
                        Button(AccountText.s("details.leave.no"), role: .cancel) {}
                    }
            }
        }
        ToolbarItem(placement: .confirmationAction) {
            if model.isSaving {
                ProgressView()
            } else {
                Button(AccountText.s("save"), action: save).disabled(!model.isChanged || model.phase != .ready)
            }
        }
    }

    private var form: some View {
        ScrollViewReader { scroll in
            ScrollView {
                VStack(alignment: .leading, spacing: Theme.Space.l) {
                    card
                    if let problem = model.problem { AccountNote(text: problem, isProblem: true) }
                    if let note = model.note { AccountNote(text: note) }
                    if let profile = model.profile.profile, !profile.isComplete {
                        AccountNote(text: AccountText.s("details.incomplete"))
                    }
                    covers
                    fields
                }
                .padding(Theme.Space.l)
            }
            .scrollDismissesKeyboard(.interactively)
            // The first field with a remark is brought into sight.
            .onChange(of: model.refusals) {
                let order: [TravellerField] = [.firstName, .lastName, .nick, .city, .bio, .phone]
                if let first = order.first(where: { model.problems[$0] != nil }) {
                    withAnimation { scroll.scrollTo(first, anchor: .center) }
                }
            }
        }
    }

    // MARK: - The card and the photo

    private var card: some View {
        let draft = model.draft
        let name = [draft.firstName.trimmed, draft.lastName.trimmed].filter { !$0.isEmpty }.joined(separator: " ")
        let nick = TravellerRules.nick(draft.nick)
        let hasPhoto = !(model.profile.profile?.avatar_url ?? "").isEmpty
        return TravellerCard(
            name: name.isEmpty ? AccountText.s("card.noName") : name,
            line: nick.isEmpty ? nil : "@" + nick,
            city: draft.city.trimmed, bio: draft.bio.trimmed,
            photo: model.profile.profile?.avatar_url, cover: draft.cover, isSendingPhoto: model.isSendingPhoto
        ) {
            Menu {
                Button { isPicking = true } label: {
                    Label { Text(verbatim: AccountText.s(hasPhoto ? "photo.change" : "photo.upload")) } icon: { Image(systemName: "photo") }
                }
                if hasPhoto {
                    Button(role: .destructive) { Task { await model.removePhoto(userID: userID) } } label: {
                        Label { Text(verbatim: AccountText.s("photo.remove")) } icon: { Image(systemName: "trash") }
                    }
                }
            } label: {
                CardCornerLabel(title: AccountText.s("photo.title"), symbol: "camera.fill")
            }
            .disabled(model.isSendingPhoto)
        }
    }

    private func open(_ item: PhotosPickerItem) async {
        guard let data = try? await item.loadTransferable(type: Data.self),
              // The camera's twelve megapixels are more than the window shows.
              let jpeg = TourPhotoFile.prepare(data, maxSide: 2048), let image = UIImage(data: jpeg) else {
            model.photoIsUnreadable()
            return
        }
        cropping = Picked(image: image)
    }

    private var covers: some View {
        EditorField(label: AccountText.s("details.cover")) {
            HStack(spacing: Theme.Space.m) {
                ForEach(TravellerCover.allCases) { cover in
                    let isOn = model.draft.cover == cover
                    Button { model.draft.cover = cover } label: {
                        CoverBand(cover: cover)
                            .frame(height: 48)
                            .clipShape(RoundedRectangle(cornerRadius: Theme.Radius.control, style: .continuous))
                            .overlay {
                                if isOn {
                                    Image(systemName: "checkmark.circle.fill")
                                        .symbolRenderingMode(.palette)
                                        .foregroundStyle(.white, .black.opacity(0.55))
                                        .font(.title3)
                                }
                            }
                            .padding(3)
                            .overlay {
                                RoundedRectangle(cornerRadius: Theme.Radius.control + 3, style: .continuous)
                                    .stroke(isOn ? Color.accentColor : .clear, lineWidth: 2)
                            }
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(Text(verbatim: AccountText.s("cover.\(cover.rawValue)")))
                    .accessibilityAddTraits(isOn ? .isSelected : [])
                }
            }
            .sensoryFeedback(.selection, trigger: model.draft.cover)
        }
    }

    // MARK: - The fields

    @ViewBuilder private var fields: some View {
        EditorTextField(
            label: AccountText.s("details.firstName"), text: text(\.firstName, .firstName),
            error: model.words(.firstName), limit: TravellerRules.nameMax
        )
        .textContentType(.givenName)
        .focused($focus, equals: .firstName)
        .submitLabel(.next)
        .onSubmit { focus = .lastName }
        .id(TravellerField.firstName)

        EditorTextField(
            label: AccountText.s("details.lastName"), text: text(\.lastName, .lastName),
            error: model.words(.lastName), limit: TravellerRules.nameMax
        )
        .textContentType(.familyName)
        .focused($focus, equals: .lastName)
        .submitLabel(.next)
        .onSubmit { focus = .nick }
        .id(TravellerField.lastName)

        VStack(alignment: .leading, spacing: Theme.Space.s) {
            EditorTextField(
                label: AccountText.s("details.nick"), text: text(\.nick, .nick), placeholder: "aigul_travels",
                hint: model.nick == .unknown ? AccountText.s("details.nick.hint") : nil,
                error: model.words(.nick), limit: TravellerRules.nickMax + 1, keyboard: .asciiCapable
            )
            .textInputAutocapitalization(.never)
            .autocorrectionDisabled()
            .textContentType(.username)
            .focused($focus, equals: .nick)
            .submitLabel(.next)
            .onSubmit { focus = .city }
            if model.words(.nick) == nil { nickState }
        }
        .id(TravellerField.nick)

        EditorTextField(
            label: AccountText.s("details.city"), text: text(\.city, .city), placeholder: AccountText.s("details.city.placeholder"),
            hint: AccountText.s("details.friends"), error: model.words(.city), limit: TravellerRules.cityMax
        )
        .textContentType(.addressCity)
        .focused($focus, equals: .city)
        .id(TravellerField.city)

        EditorTextField(
            label: AccountText.s("details.bio"), text: text(\.bio, .bio),
            hint: "\(TravellerRules.count(model.draft.bio)) / \(TravellerRules.bioMax)", error: model.words(.bio), lines: 3
        )
        .focused($focus, equals: .bio)
        .id(TravellerField.bio)

        EditorTextField(
            label: AccountText.s("details.phone"), text: text(\.phone, .phone), placeholder: "+996 555 123 456",
            hint: AccountText.s("details.phone.hint"), error: model.words(.phone), limit: 24, keyboard: .phonePad
        )
        .textContentType(.telephoneNumber)
        .focused($focus, equals: .phone)
        .id(TravellerField.phone)

        if let email = session.user?.email, !email.isEmpty, !TravellerRules.isServiceEmail(email) {
            EditorField(
                label: "E-mail",
                hint: AccountText.s(TravellerRules.isRelayEmail(email) ? "details.email.relay" : "details.email.hint")
            ) {
                Text(verbatim: email)
                    .foregroundStyle(.secondary)
                    .textSelection(.enabled)
                    .frame(maxWidth: .infinity, minHeight: 48, alignment: .leading)
                    .padding(.horizontal, Theme.Space.m)
                    .padding(.vertical, Theme.Space.xs)
                    .background(Color.primary.opacity(0.05), in: RoundedRectangle(cornerRadius: Theme.Radius.control, style: .continuous))
            }
        }
    }

    @ViewBuilder private var nickState: some View {
        switch model.nick {
        case .unknown: EmptyView()
        case .checking: Text(verbatim: AccountText.s("details.nick.checking")).font(.footnote).foregroundStyle(.secondary)
        case .free: state("details.nick.free", symbol: "checkmark.circle.fill", color: .green)
        case .taken: state("details.problem.nickTaken", symbol: "exclamationmark.circle.fill", color: .red)
        }
    }

    private func state(_ key: String, symbol: String, color: Color) -> some View {
        Label { Text(verbatim: AccountText.s(key)) } icon: { Image(systemName: symbol) }
            .font(.footnote)
            .foregroundStyle(color)
    }

    private func text(_ path: WritableKeyPath<TravellerDraft, String>, _ field: TravellerField) -> Binding<String> {
        Binding(
            get: { model.draft[keyPath: path] },
            set: { value in
                guard model.draft[keyPath: path] != value else { return }
                model.draft[keyPath: path] = value
                model.edited(field)
            }
        )
    }

    private func save() {
        focus = nil
        Task {
            guard await model.save(userID: userID) else { return }
            savedCount += 1
            dismiss()
        }
    }
}

/// A small dark capsule on a cover: readable on every one of the four.
struct CardCornerLabel: View {
    let title: String
    let symbol: String

    var body: some View {
        Label { Text(verbatim: title) } icon: { Image(systemName: symbol) }
            .font(.footnote.weight(.semibold))
            .foregroundStyle(.white)
            .padding(.horizontal, Theme.Space.m)
            .frame(minHeight: 34)
            .background(.black.opacity(0.55), in: Capsule())
            .frame(minHeight: 44)
            .contentShape(Rectangle())
    }
}

/// The section's data did not come: why, and «Повторить».
struct AccountFailure: View {
    let offline: Bool
    var retry: () -> Void

    var body: some View {
        ErrorState(
            title: offline ? "state.offline.title" : "state.error.title",
            message: offline ? "state.offline.text" : "state.error.text",
            symbol: offline ? "wifi.slash" : "exclamationmark.triangle",
            table: AccountText.table, retry: retry
        )
    }
}

#Preview("Личные данные") {
    NavigationStack {
        TravellerDetailsScreen(model: TravellerDetailsModel(sample: ProfileSummary(
            id: "u", name: "Айгуль Тестова", username: "aigul", avatar_url: nil, first_name: "Айгуль", last_name: "Тестова",
            city: "Бишкек", bio: "Люблю горы", phone: "+996 555 123 456", cover: "lake"
        )))
    }
    .environment(SessionStore.shared)
}

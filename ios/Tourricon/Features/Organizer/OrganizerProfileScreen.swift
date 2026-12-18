import Observation
import PhotosUI
import SwiftUI

/// «Профиль организатора»: the name, the kind, the region, the description,
/// the logo, the contacts and the links, and the description in the site's
/// other languages. The same fields and checks as the site's form.
@MainActor
@Observable
final class OrganizerProfileModel {
    enum State: Equatable {
        case loading
        case ready
        case failed(String)
    }

    private(set) var state: State = .loading
    private(set) var profile: OrganizerProfileDetails?
    private(set) var regions: [TourRegion] = []
    var draft = ProfileDraft()
    private(set) var problems: [ProfileField: ProfileProblem] = [:]
    private(set) var isSaving = false
    private(set) var isSendingLogo = false
    private(set) var logoProblem: String?
    /// The description in the other languages; a language that could not be
    /// read is not shown, as on the site.
    var translations: [OrganizerTranslation] = []
    private(set) var savingTranslation: String?
    @ObservationIgnored private let isSample: Bool
    @ObservationIgnored private let userID: String

    init(userID: String, sample: (profile: OrganizerProfileDetails, regions: [TourRegion], translations: [OrganizerTranslation])? = nil) {
        self.userID = userID
        isSample = sample != nil
        if let sample {
            profile = sample.profile
            regions = sample.regions
            translations = sample.translations
            draft = ProfileDraft(sample.profile)
            state = .ready
        }
    }

    func load() async {
        guard !isSample, state != .ready else { return }
        do {
            guard let profile = try await OrganizerProfileStore.load() else {
                state = .failed(OrgText.s("error.generic"))
                return
            }
            self.profile = profile
            draft = ProfileDraft(profile)
            state = .ready
            regions = (try? await TourEditorReads.regions()) ?? []
            // The public Telegram contact: the linked account's name, until
            // the person types their own.
            let status = try? await rpc(MyTelegramStatus())
            if let name = status?.telegram_username, !name.isEmpty,
               (profile.telegram ?? "").isEmpty, draft.telegram.isEmpty {
                draft.telegram = "@" + name
            }
            var loaded: [OrganizerTranslation] = []
            for lang in ProfileRules.translationTargets(original: profile.original_language) {
                if let row = try? await OrganizerProfileStore.translation(organizerID: profile.id, lang: lang) {
                    loaded.append(row)
                }
            }
            translations = loaded
        } catch {
            state = .failed(OrgText.error(error, .tour))
        }
    }

    func problem(_ field: ProfileField) -> String? {
        problems[field].map { OrgText.s("profile.problem.\($0.rawValue)") }
    }

    /// Saves the form; what to tell the person.
    func save() async -> OrganizerNotice? {
        guard !isSaving, let profile else { return nil }
        problems = ProfileRules.validate(draft)
        guard problems.isEmpty else { return nil }
        isSaving = true
        defer { isSaving = false }
        let values = ProfileRules.values(draft)
        if !isSample {
            do {
                try await OrganizerProfileStore.save(values, profileID: profile.id)
            } catch {
                return .problem(OrgText.errorOrMessage(error, .profile))
            }
            await OrganizerProfileStore.removeOldLogos(
                userID: userID, keep: ProfileRules.logoPath(fromURL: draft.logoURL)
            )
            await OrganizerCabinet.shared.load(userID: userID, force: true)
        }
        draft = ProfileRules.normalized(draft)
        self.profile?.description = values.description
        return .done(OrgText.s("profile.form.saved"))
    }

    /// A picked picture: made smaller and sent at once; the profile points to
    /// it when the form is saved.
    func setLogo(_ data: Data?) async {
        logoProblem = nil
        guard let data, let jpeg = TourPhotoFile.prepare(data, maxSide: ProfileRules.logoMaxSide) else {
            logoProblem = OrgText.s("profile.photo.loadError")
            return
        }
        isSendingLogo = true
        defer { isSendingLogo = false }
        if isSample { return }
        do {
            draft.logoURL = try await OrganizerProfileStore.uploadLogo(jpeg: jpeg, userID: userID)
        } catch {
            logoProblem = RpcFailure.isOffline(error) ? OrgText.s("error.offline") : OrgText.s("error.generic")
        }
    }

    func removeLogo() {
        logoProblem = nil
        draft.logoURL = nil
    }

    /// Saves a description in another language; an empty one removes it.
    func saveTranslation(_ lang: String) async -> OrganizerNotice? {
        guard savingTranslation == nil, let index = translations.firstIndex(where: { $0.lang == lang }) else { return nil }
        let text = translations[index].description.trimmed
        savingTranslation = lang
        defer { savingTranslation = nil }
        if !isSample {
            do {
                _ = try await rpc(UpsertOrganizerTranslation(p_lang: lang, p_description: text))
            } catch {
                return .problem(OrgText.errorOrMessage(error, .profile))
            }
        }
        translations[index].isAuto = false
        return .done(OrgText.s(text.isEmpty ? "profile.translation.removed" : "profile.translation.saved"))
    }
}

struct OrganizerProfileScreen: View {
    let organizer: OrganizerProfile
    @State private var model: OrganizerProfileModel
    @State private var notice: OrganizerNotice?
    @State private var pickedLogo: PhotosPickerItem?
    @Environment(Navigator.self) private var navigator

    init(organizer: OrganizerProfile, userID: String, model: OrganizerProfileModel? = nil) {
        self.organizer = organizer
        _model = State(initialValue: model ?? OrganizerProfileModel(userID: userID))
    }

    var body: some View {
        Group {
            switch model.state {
            case .loading:
                LoadingState()
            case .failed(let text):
                OrganizerFailure(text: text) { Task { await model.load() } }
            case .ready:
                form
            }
        }
        .background(Theme.background)
        .navigationTitle(Text("profile.title", tableName: OrgText.table))
        .navigationBarTitleDisplayMode(.inline)
        .task { await model.load() }
        .onChange(of: pickedLogo) { _, item in
            guard let item else { return }
            pickedLogo = nil
            Task { await model.setLogo(try? await item.loadTransferable(type: Data.self)) }
        }
    }

    private var form: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Space.l) {
                OrganizerNoticeBar(notice: $notice)
                Button {
                    navigator.open(.web(path: "/organizers/\(organizer.slug)"))
                } label: {
                    Label {
                        Text("profile.viewPublic", tableName: OrgText.table)
                    } icon: {
                        Image(systemName: "arrow.up.right.square")
                    }
                }
                .capsuleButton(.secondary)

                about
                contacts
                links
                Button {
                    Task { notice = await model.save() ?? notice }
                } label: {
                    if model.isSaving { ProgressView() } else { Text("profile.form.save", tableName: OrgText.table) }
                }
                .capsuleButton(.primary, fullWidth: true)
                .disabled(model.isSaving || model.isSendingLogo)

                ForEach($model.translations, id: \.lang) { $translation in
                    TranslationCard(
                        translation: $translation,
                        original: model.profile?.description,
                        isSaving: model.savingTranslation == translation.lang
                    ) {
                        Task { notice = await model.saveTranslation(translation.lang) ?? notice }
                    }
                }

                GlassCard {
                    VStack(alignment: .leading, spacing: Theme.Space.s) {
                        Text("profile.site.note", tableName: OrgText.table).font(.callout)
                        Button {
                            navigator.open(.web(path: OrganizerRoute.profile.path))
                        } label: {
                            Text("profile.site.open", tableName: OrgText.table)
                        }
                        .capsuleButton(.secondary)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
            }
            .padding(Theme.Space.l)
        }
        .scrollDismissesKeyboard(.interactively)
    }

    // MARK: - About

    private var about: some View {
        EditorSection(title: "profile.title") {
            EditorTextField(
                label: OrgText.s("profile.form.displayName"),
                text: $model.draft.displayName,
                placeholder: OrgText.s("profile.form.displayNamePlaceholder"),
                error: model.problem(.display_name),
                limit: ProfileRules.nameMax
            )
            EditorField(label: OrgText.s("profile.form.type")) {
                VStack(spacing: Theme.Space.s) {
                    typeCard("individual")
                    typeCard("company")
                }
            }
            EditorField(label: OrgText.s("profile.form.region"), error: model.problem(.region_id)) {
                Picker(selection: $model.draft.regionID) {
                    Text("profile.form.regionPlaceholder", tableName: OrgText.table).tag("")
                    ForEach(model.regions) { region in
                        Text(verbatim: region.name.text(AppConfig.language)).tag(region.id)
                    }
                } label: {
                    Text("profile.form.region", tableName: OrgText.table)
                }
                .pickerStyle(.menu)
                .frame(minHeight: 44)
            }
            EditorTextField(
                label: OrgText.s("profile.form.city"),
                text: $model.draft.city,
                placeholder: OrgText.s("profile.form.cityPlaceholder"),
                limit: ProfileRules.nameMax
            )
            EditorTextField(
                label: OrgText.s("profile.form.description"),
                text: $model.draft.description,
                placeholder: OrgText.s("profile.form.descriptionPlaceholder"),
                hint: "\(model.draft.description.trimmed.count) / \(ProfileRules.descriptionMax)",
                error: model.problem(.description),
                lines: 5
            )
            logo
        }
    }

    private func typeCard(_ type: String) -> some View {
        let selected = model.draft.type == type
        return Button {
            model.draft.type = type
        } label: {
            HStack(spacing: Theme.Space.m) {
                Image(systemName: selected ? "largecircle.fill.circle" : "circle")
                    .foregroundStyle(selected ? Color.accentColor : Color.secondary)
                VStack(alignment: .leading, spacing: 2) {
                    Text(verbatim: OrgText.s("profile.form.\(type).title")).font(.subheadline.weight(.semibold))
                    Text(verbatim: OrgText.s("profile.form.\(type).text")).font(.footnote).foregroundStyle(.secondary)
                }
                Spacer(minLength: 0)
            }
            .padding(Theme.Space.m)
            .frame(minHeight: 44)
            .background(
                Color.primary.opacity(selected ? 0.08 : 0.04),
                in: RoundedRectangle(cornerRadius: Theme.Radius.control, style: .continuous)
            )
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }

    private var logo: some View {
        EditorField(
            label: OrgText.s("profile.form.logo"),
            hint: OrgText.s("profile.logo.hint"),
            error: model.logoProblem
        ) {
            HStack(spacing: Theme.Space.m) {
                Group {
                    if model.isSendingLogo {
                        ProgressView()
                    } else if let address = model.draft.logoURL, let url = URL(string: address) {
                        AsyncImage(url: url) { image in
                            image.resizable().scaledToFill()
                        } placeholder: {
                            Color.primary.opacity(0.06)
                        }
                    } else {
                        Image(systemName: "photo").font(.title2).foregroundStyle(.secondary)
                    }
                }
                .frame(width: 72, height: 72)
                .background(Color.primary.opacity(0.06))
                .clipShape(RoundedRectangle(cornerRadius: Theme.Radius.control, style: .continuous))
                .accessibilityHidden(true)

                VStack(alignment: .leading, spacing: Theme.Space.s) {
                    PhotosPicker(selection: $pickedLogo, matching: .images) {
                        Text(
                            model.draft.logoURL == nil ? "profile.form.logoUpload" : "profile.form.logoChange",
                            tableName: OrgText.table
                        )
                    }
                    .capsuleButton(.secondary)
                    .disabled(model.isSendingLogo)
                    if model.draft.logoURL != nil {
                        Button(role: .destructive) {
                            model.removeLogo()
                        } label: {
                            Text("profile.form.logoRemove", tableName: OrgText.table)
                        }
                        .frame(minHeight: 44)
                    }
                }
            }
        }
    }

    // MARK: - Contacts and links

    private var contacts: some View {
        EditorSection(title: "profile.form.contacts") {
            Text("profile.form.contactsHint", tableName: OrgText.table).font(.footnote).foregroundStyle(.secondary)
            EditorTextField(
                label: OrgText.s("profile.form.phone"),
                text: $model.draft.phone,
                placeholder: OrgText.s("profile.phone.placeholder"),
                error: model.problem(.phone),
                limit: 24,
                keyboard: .phonePad
            )
            EditorTextField(
                label: OrgText.s("profile.form.whatsapp"),
                text: $model.draft.whatsapp,
                placeholder: OrgText.s("profile.form.whatsappPlaceholder"),
                error: model.problem(.whatsapp),
                limit: 24,
                keyboard: .phonePad
            )
            EditorTextField(
                label: OrgText.s("profile.form.telegram"),
                text: $model.draft.telegram,
                placeholder: OrgText.s("profile.form.telegramPlaceholder"),
                error: model.problem(.telegram),
                limit: 64,
                keyboard: .asciiCapable
            )
            .textInputAutocapitalization(.never)
            .autocorrectionDisabled()
            Toggle(isOn: $model.draft.whatsappPublic) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("profile.form.whatsappPublic", tableName: OrgText.table).font(.subheadline.weight(.semibold))
                    Text("profile.form.whatsappPublicHint", tableName: OrgText.table)
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                }
            }
            .frame(minHeight: 44)
        }
    }

    private var links: some View {
        EditorSection(title: "profile.form.links") {
            Text("profile.form.linksHint", tableName: OrgText.table).font(.footnote).foregroundStyle(.secondary)
            link("instagram", $model.draft.instagram, .instagram, limit: 120)
            link("tiktok", $model.draft.tiktok, .tiktok, limit: 120)
            link("facebook", $model.draft.facebook, .facebook, limit: 200)
            link("website", $model.draft.website, .website, limit: 200)
        }
    }

    private func link(_ name: String, _ text: Binding<String>, _ field: ProfileField, limit: Int) -> some View {
        EditorTextField(
            label: OrgText.s("profile.form.\(name)"),
            text: text,
            placeholder: OrgText.s("profile.form.\(name)Placeholder"),
            error: model.problem(field),
            limit: limit,
            keyboard: .URL
        )
        .textInputAutocapitalization(.never)
        .autocorrectionDisabled()
    }
}

/// The description in another language of the site.
private struct TranslationCard: View {
    @Binding var translation: OrganizerTranslation
    let original: String?
    let isSaving: Bool
    var onSave: () -> Void

    var body: some View {
        GlassCard {
            VStack(alignment: .leading, spacing: Theme.Space.m) {
                Text(verbatim: OrgText.s("profile.translation.title.\(translation.lang)"))
                    .font(.title3.weight(.bold))
                    .accessibilityAddTraits(.isHeader)
                if translation.isAuto {
                    Text("profile.translation.autoNote", tableName: OrgText.table)
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                }
                EditorTextField(
                    label: OrgText.s("profile.form.description"),
                    text: $translation.description,
                    hint: OrgText.s("profile.translation.hint")
                        + " \(translation.description.count)/\(ProfileRules.descriptionMax)",
                    limit: ProfileRules.descriptionMax,
                    lines: 4
                )
                VStack(alignment: .leading, spacing: Theme.Space.xs) {
                    Text("profile.translation.original", tableName: OrgText.table)
                        .font(.footnote.weight(.semibold))
                        .foregroundStyle(.secondary)
                    Text(verbatim: (original ?? "").trimmed.isEmpty ? OrgText.s("profile.translation.noOriginal") : (original ?? ""))
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                }
                Button(action: onSave) {
                    if isSaving { ProgressView() } else { Text("profile.translation.save", tableName: OrgText.table) }
                }
                .capsuleButton(.secondary)
                .disabled(isSaving)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

#Preview("Профиль организатора") {
    NavigationStack {
        OrganizerProfileScreen(
            organizer: OrganizerSamples.organizer,
            userID: "user-1",
            model: OrganizerProfileModel(
                userID: "user-1",
                sample: (OrganizerSamples.profileDetails, OrganizerSamples.regions, OrganizerSamples.profileTranslations)
            )
        )
    }
    .environment(Navigator())
}

import SwiftUI

/// The tour's form: «Создать тур» and «Править» of «Мои туры»
/// (docs/tour-wizard.md, docs/ios-organizer.md).
///
/// A new tour and a draft go through six steps and save themselves; a tour
/// that went to moderation opens the same parts as tabs with «Сохранить
/// изменения». A trip abroad («Вокруг света»), a moderator's edit, the
/// translations and the ram's tips stay on the site.
struct TourEditorScreen: View {
    @Environment(Navigator.self) private var navigator
    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var scenePhase
    @State private var model: TourEditorModel
    private let tourID: String?
    /// Called when the tour went to moderation, before the editor closes.
    var onSubmitted: (() -> Void)?

    init(
        organizer: OrganizerProfile,
        tourID: String?,
        step: EditorStep? = nil,
        model: TourEditorModel? = nil,
        onSubmitted: (() -> Void)? = nil
    ) {
        self.tourID = tourID
        self.onSubmitted = onSubmitted
        let userID = SessionStore.shared.user?.id.uuidString.lowercased() ?? ""
        _model = State(
            initialValue: model ?? TourEditorModel(organizer: organizer, userID: userID, tourID: tourID, step: step)
        )
    }

    var body: some View {
        Group {
            switch model.state {
            case .loading:
                LoadingState()
            case .failed(let text):
                OrganizerFailure(text: text) { Task { await model.load() } }
            case .notFound:
                EmptyState(title: "editor.notFound", symbol: "map", table: OrgText.table)
            case .world:
                WebScreen(path: tourID.map(OrganizerPaths.edit(tourID:)) ?? OrganizerPaths.newTour)
            case .ready:
                form
            }
        }
        .background(Theme.background)
        .navigationTitle(Text(model.tour == nil ? "editor.title.new" : "editor.title.edit", tableName: OrgText.table))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if model.state == .ready {
                ToolbarItem(placement: .primaryAction) {
                    Menu {
                        Button {
                            navigator.open(.web(path: model.sitePath))
                        } label: {
                            Label {
                                Text("editor.openOnSite", tableName: OrgText.table)
                            } icon: {
                                Image(systemName: "safari")
                            }
                        }
                    } label: {
                        Image(systemName: "ellipsis.circle")
                    }
                }
            }
        }
        .task { await model.load() }
        .onChange(of: scenePhase) { _, phase in
            if phase == .background { model.movedToBackground() }
        }
        .onChange(of: TourPhotoShelf.shared.items) { _, _ in model.takeArrivedPhotos() }
        .onChange(of: model.wasSubmitted) { _, sent in
            guard sent else { return }
            onSubmitted?()
            dismiss()
        }
        .onDisappear { model.leaving() }
        .alert(
            Text("tours.telegram.title", tableName: OrgText.table),
            isPresented: Binding(get: { model.needsTelegram }, set: { model.needsTelegram = $0 })
        ) {
            // The site's «Мои туры» connects the bot and sends the tour.
            Button {
                navigator.open(.web(path: OrganizerRoute.tours.path))
            } label: {
                Text("tours.telegram.open", tableName: OrgText.table)
            }
            Button(role: .cancel) {} label: { Text("dialog.cancel") }
        } message: {
            Text("editor.telegram.saved", tableName: OrgText.table)
        }
        .alert(
            Text("editor.world.title", tableName: OrgText.table),
            isPresented: Binding(get: { model.worldAsked }, set: { model.worldAsked = $0 })
        ) {
            Button {
                navigator.open(.web(path: model.sitePath))
            } label: {
                Text("editor.openOnSite", tableName: OrgText.table)
            }
            Button(role: .cancel) {} label: { Text("dialog.cancel") }
        } message: {
            Text("editor.world.text", tableName: OrgText.table)
        }
    }

    // MARK: - The form

    private func name(_ step: EditorStep) -> String { OrgText.s("editor.step.\(step.rawValue)") }

    private var form: some View {
        ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: Theme.Space.l) {
                    Color.clear.frame(height: 0).id("top")
                    OrganizerNoticeBar(notice: Binding(get: { model.notice }, set: { model.notice = $0 }))
                    statusNote
                    if model.restored, model.mode == .wizard { restoredNote }
                    EditorStepBar(model: model, name: name)
                    if model.mode == .wizard, model.step != .start { stepLine }
                    content
                    if model.canSubmit, model.mode == .tabs || model.nextStep == nil { publishHint }
                }
                .padding(Theme.Space.l)
            }
            .scrollDismissesKeyboard(.interactively)
            .onChange(of: model.step) { _, _ in
                withAnimation { proxy.scrollTo("top", anchor: .top) }
            }
            // A refusal names the step it opened: the notice is at the top.
            .onChange(of: model.notice) { _, notice in
                if notice?.kind == .problem { withAnimation { proxy.scrollTo("top", anchor: .top) } }
            }
        }
        .safeAreaInset(edge: .bottom) {
            if model.step != .start || model.mode == .tabs { actionBar }
        }
    }

    @ViewBuilder private var content: some View {
        switch model.step {
        case .start: StartStepView(model: model)
        case .main: MainStepView(model: model)
        case .photos: PhotosStepView(model: model)
        case .price: PriceStepView(model: model)
        case .program: ProgramStepView(model: model)
        case .contact: ContactStepView(model: model, stepName: name)
        }
    }

    /// «Шаг 3 из 6 · Фото» and whether the tour is kept.
    private var stepLine: some View {
        HStack(alignment: .firstTextBaseline) {
            Text(
                verbatim: OrgText.f(
                    "editor.stepOf", String(model.stepNumber), String(model.steps.count), name(model.step)
                )
            )
            Spacer(minLength: Theme.Space.s)
            switch model.autosave.note {
            case .server:
                Label { Text("editor.savedNote", tableName: OrgText.table) } icon: { Image(systemName: "checkmark") }
            case .local:
                Label { Text("editor.savedLocal", tableName: OrgText.table) } icon: { Image(systemName: "iphone") }
            case nil:
                EmptyView()
            }
        }
        .font(.footnote)
        .foregroundStyle(.secondary)
    }

    private var restoredNote: some View {
        GlassCard {
            VStack(alignment: .leading, spacing: Theme.Space.s) {
                Text("editor.restored", tableName: OrgText.table).font(.subheadline)
                Button {
                    model.restart()
                } label: {
                    Text("editor.restart", tableName: OrgText.table)
                        .font(.subheadline.weight(.semibold))
                        .frame(minHeight: 44)
                }
            }
        }
    }

    private var publishHint: some View {
        Text(
            verbatim: model.status == .draft
                ? OrgText.s("editor.autosaveHint") + " " + OrgText.s("editor.submitHint")
                : OrgText.s("editor.submitHint")
        )
        .font(.footnote)
        .foregroundStyle(.secondary)
    }

    // MARK: - What moderation said

    @ViewBuilder private var statusNote: some View {
        if let tour = model.tour {
            switch tour.status {
            case .hidden where !(tour.admin_hidden_reason ?? "").isEmpty:
                note(OrgText.f("editor.hiddenByAdminNote", tour.admin_hidden_reason ?? ""), tint: .red)
            case .published, .hidden:
                note(OrgText.s("editor.republishWarning"), tint: .orange)
            case .pending_review:
                note(OrgText.s("editor.pendingNote"), tint: nil)
            case .rejected where !tour.rejection_codes.isEmpty:
                RejectionCard(tour: tour, name: name, goTo: model.goTo) {
                    navigator.open(.web(path: OrganizerPaths.edit(tourID: tour.id) + "?tab=translation"))
                }
            case .rejected where !(tour.rejection_reason ?? "").isEmpty:
                note(OrgText.f("editor.rejectedNote", tour.rejection_reason ?? ""), tint: .red)
            default:
                EmptyView()
            }
        }
    }

    private func note(_ text: String, tint: Color?) -> some View {
        GlassCard(tint: tint.map { $0.opacity(0.12) }) {
            Text(verbatim: text).font(.subheadline)
        }
    }

    // MARK: - The buttons

    private var actionBar: some View {
        HStack(spacing: Theme.Space.s) {
            if model.mode == .wizard, let next = model.nextStep {
                if model.previousStep != nil {
                    Button { model.back() } label: { Text("editor.back", tableName: OrgText.table) }
                        .capsuleButton(.secondary)
                        .disabled(model.isBusy)
                }
                Button {
                    Task { await model.next() }
                } label: {
                    busyLabel(OrgText.f("editor.next", name(next).lowercased(with: OrgText.locale)), model.busy == .saving)
                }
                .capsuleButton(.primary)
                .disabled(model.isBusy)
            } else {
                if model.canSubmit {
                    Button {
                        Task { await model.publish() }
                    } label: {
                        busyLabel(OrgText.s("editor.submit"), model.busy == .publishing)
                    }
                    .capsuleButton(.primary)
                    .disabled(model.isBusy)
                }
                // A rejected tour keeps «Сохранить изменения» next to «Опубликовать»;
                // a tour that passed moderation has only it; a draft saves itself.
                if !model.canSubmit || model.status == .rejected {
                    Button {
                        Task { await model.save() }
                    } label: {
                        busyLabel(OrgText.s("editor.saveChanges"), model.busy == .saving)
                    }
                    .capsuleButton(model.canSubmit ? .secondary : .primary)
                    .disabled(model.isBusy)
                }
            }
        }
        .padding(.horizontal, Theme.Space.l)
        .padding(.vertical, Theme.Space.s)
        .background(.bar)
    }

    private func busyLabel(_ title: String, _ busy: Bool) -> some View {
        HStack(spacing: Theme.Space.s) {
            if busy { ProgressView().tint(Theme.onAccent) }
            Text(verbatim: title).lineLimit(1).minimumScaleFactor(0.8)
        }
    }
}

/// The steps over the form: numbered circles in the wizard (a done step is
/// ticked, any step can be opened), named tabs for a tour that went to
/// moderation.
struct EditorStepBar: View {
    let model: TourEditorModel
    let name: (EditorStep) -> String

    var body: some View {
        Group {
            if model.mode == .wizard {
                HStack(spacing: 0) {
                    ForEach(Array(model.steps.enumerated()), id: \.element) { index, step in
                        if index > 0 { Spacer(minLength: 0) }
                        circle(index, step)
                    }
                }
            } else {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: Theme.Space.s) {
                        ForEach(model.steps) { step in
                            EditorChip(title: name(step), selected: step == model.step) { model.goTo(step) }
                        }
                    }
                }
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel(Text("editor.steps.label", tableName: OrgText.table))
    }

    private func circle(_ index: Int, _ step: EditorStep) -> some View {
        let current = step == model.step
        let done = model.isDone(step)
        return Button {
            model.goTo(step)
        } label: {
            ZStack {
                Circle().fill(done ? Color.accentColor : Color.primary.opacity(0.06))
                Circle().strokeBorder(current || done ? Color.accentColor : Color.primary.opacity(0.14), lineWidth: 2)
                if done {
                    Image(systemName: "checkmark").font(.footnote.weight(.heavy)).foregroundStyle(Theme.onAccent)
                } else {
                    Text(verbatim: String(index + 1))
                        .font(.footnote.weight(.heavy))
                        .foregroundStyle(current ? Color.accentColor : Color.secondary)
                }
            }
            .frame(width: 32, height: 32)
            .frame(width: 44, height: 44)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(Text(verbatim: done ? OrgText.f("editor.step.done", name(step)) : name(step)))
        .accessibilityAddTraits(current ? .isSelected : [])
    }
}

/// «Тур не прошёл модерацию»: each reason the moderator ticked with its hint
/// and a button to the step where it is fixed, then the moderator's note.
struct RejectionCard: View {
    let tour: EditableTour
    let name: (EditorStep) -> String
    let goTo: (EditorStep) -> Void
    let openTranslation: () -> Void

    /// Where a reason is fixed (REJECTION_TARGET in src/lib/tourRejection.ts).
    nonisolated static func step(for code: String) -> EditorStep? {
        switch code {
        case "no_program", "description", "included", "contacts": .program
        case "photos": .photos
        case "price": .price
        case "misleading_title", "wrong_kind_place": .main
        default: nil
        }
    }

    private var known: [String] {
        tour.rejection_codes.filter { OrgText.s("tour.rejection.\($0)") != "tour.rejection.\($0)" }
    }

    var body: some View {
        GlassCard(tint: Color.red.opacity(0.12)) {
            VStack(alignment: .leading, spacing: Theme.Space.m) {
                Text("editor.rejection.title", tableName: OrgText.table)
                    .font(.headline)
                    .foregroundStyle(.red)
                    .accessibilityAddTraits(.isHeader)
                ForEach(known, id: \.self) { code in
                    VStack(alignment: .leading, spacing: Theme.Space.xs) {
                        Text(verbatim: OrgText.s("tour.rejection.\(code)")).font(.subheadline.weight(.semibold))
                        Text(verbatim: OrgText.s("editor.rejection.hint.\(code)")).font(.subheadline)
                        if let step = Self.step(for: code) {
                            link(OrgText.f("editor.goTo", name(step))) { goTo(step) }
                        } else if code == "translation" {
                            link(OrgText.s("editor.rejection.translation"), action: openTranslation)
                        }
                    }
                }
                if let reason = tour.rejection_reason, !reason.isEmpty {
                    Text(verbatim: OrgText.f("editor.rejection.note", reason)).font(.subheadline)
                }
                Text("editor.rejection.again", tableName: OrgText.table).font(.footnote).foregroundStyle(.secondary)
            }
        }
    }

    private func link(_ title: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(verbatim: title).font(.subheadline.weight(.semibold)).frame(minHeight: 44)
        }
    }
}

// MARK: - Previews

#Preview("New tour: start") {
    NavigationStack {
        TourEditorScreen(
            organizer: OrganizerSamples.organizer,
            tourID: nil,
            model: TourEditorModel(sample: OrganizerSamples.editorStart)
        )
    }
    .environment(Navigator())
}

#Preview("Draft: photos") {
    NavigationStack {
        TourEditorScreen(
            organizer: OrganizerSamples.organizer,
            tourID: "t9",
            model: TourEditorModel(sample: OrganizerSamples.editor(status: .draft, step: .photos))
        )
    }
    .environment(Navigator())
}

#Preview("Draft: checklist") {
    NavigationStack {
        TourEditorScreen(
            organizer: OrganizerSamples.organizer,
            tourID: "t9",
            model: TourEditorModel(sample: OrganizerSamples.editor(status: .draft, step: .contact))
        )
    }
    .environment(Navigator())
}

#Preview("Rejected: tabs") {
    NavigationStack {
        TourEditorScreen(
            organizer: OrganizerSamples.organizer,
            tourID: "t9",
            model: TourEditorModel(sample: OrganizerSamples.editor(status: .rejected, step: .main))
        )
    }
    .environment(Navigator())
}

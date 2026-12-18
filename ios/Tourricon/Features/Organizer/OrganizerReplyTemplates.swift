import Observation
import SwiftUI

/// «Шаблоны ответов»: the ready answers «Шаблоны» in a booking's chat inserts
/// (docs/booking-chat.md). Until the first change the list is the starter set
/// from the app's texts; the first change saves it together with the change.
@MainActor
@Observable
final class ReplyTemplatesModel {
    enum State: Equatable {
        case loading
        case ready
        case failed(String)
    }

    private(set) var state: State = .loading
    /// The list is in the database; false — the starter set.
    private(set) var started = false
    private(set) var templates: [ReplyTemplate] = []
    private(set) var isSaving = false
    @ObservationIgnored private let isSample: Bool

    var isFull: Bool { templates.count >= ReplyTemplateRules.maxCount }

    init(sample: (started: Bool, templates: [ReplyTemplate])? = nil) {
        isSample = sample != nil
        if let sample {
            started = sample.started
            templates = sample.templates
            state = .ready
        }
    }

    /// The starter set in the app's language.
    static func starter(language: String = AppConfig.language) -> [ReplyTemplate] {
        (0..<5).map { index in
            ReplyTemplate(
                id: "starter-\(index)",
                title: OrgText.s("templates.starter.\(index).title"),
                body: OrgText.s("templates.starter.\(index).body"),
                lang: language
            )
        }
    }

    private func adopt(_ answer: ReplyTemplatesAnswer) {
        started = answer.started
        templates = answer.started ? answer.templates : Self.starter()
    }

    func load() async {
        guard !isSample else { return }
        do {
            adopt(try await rpc(MyReplyTemplates()))
            state = .ready
        } catch {
            if state != .ready { state = .failed(OrgText.errorOrMessage(error, .templates)) }
        }
    }

    /// Makes a change; the text of a failure, or nil when it is saved.
    func run(_ edit: ReplyTemplateEdit) async -> String? {
        guard !isSaving else { return nil }
        isSaving = true
        defer { isSaving = false }
        if isSample {
            templates = ReplyTemplateRules.apply(edit, to: templates)
            started = true
            return nil
        }
        do {
            if !started {
                let next = ReplyTemplateRules.apply(edit, to: templates)
                adopt(try await rpc(StartReplyTemplates(p_templates: ReplyTemplateRules.items(next))))
                return nil
            }
            switch edit {
            case .save(let id, let title, let body, let lang):
                _ = try await rpc(SaveReplyTemplate(p_id: id, p_title: title, p_body: body, p_lang: lang))
            case .delete(let id):
                _ = try await rpc(DeleteReplyTemplate(p_id: id))
            case .order(let ids):
                _ = try await rpc(ReorderReplyTemplates(p_ids: ids))
            }
        } catch {
            await load()
            return OrgText.errorOrMessage(error, .templates)
        }
        await load()
        return nil
    }

    func move(_ template: ReplyTemplate, by step: Int) async -> String? {
        let ids = templates.map(\.id)
        guard let index = ids.firstIndex(of: template.id),
              let next = ReplyTemplateRules.moved(ids, from: index, by: step) else { return nil }
        return await run(.order(ids: next))
    }
}

struct OrganizerReplyTemplatesScreen: View {
    let organizer: OrganizerProfile
    @State private var model: ReplyTemplatesModel
    @State private var notice: OrganizerNotice?
    @State private var editing: TemplateForm.Target?
    @State private var removing: ReplyTemplate?

    private var isOn: Bool { isPreview || OrganizerCabinet.shared.isOn("reply_templates") }
    private let isPreview: Bool

    init(organizer: OrganizerProfile, model: ReplyTemplatesModel? = nil) {
        self.organizer = organizer
        isPreview = model != nil
        _model = State(initialValue: model ?? ReplyTemplatesModel())
    }

    var body: some View {
        Group {
            if !isOn {
                EmptyState(title: "templates.off", symbol: "text.badge.checkmark", table: OrgText.table)
            } else {
                switch model.state {
                case .loading:
                    LoadingState()
                case .failed(let text):
                    OrganizerFailure(text: text) { Task { await model.load() } }
                case .ready:
                    list
                }
            }
        }
        .background(Theme.background)
        .navigationTitle(Text("templates.title", tableName: OrgText.table))
        .navigationBarTitleDisplayMode(.inline)
        .task { if isOn { await model.load() } }
        .refreshable { if isOn { await model.load() } }
        .sheet(item: $editing) { target in
            TemplateForm(target: target, isSaving: model.isSaving) { title, body, lang in
                let failure = await model.run(.save(id: target.template?.id, title: title, body: body, lang: lang))
                if failure == nil { notice = .done(OrgText.s("templates.saved")) }
                return failure
            }
        }
        .alert(
            Text(verbatim: OrgText.f("templates.removeConfirm", removing?.title ?? "")),
            isPresented: Binding(get: { removing != nil }, set: { if !$0 { removing = nil } }),
            presenting: removing
        ) { template in
            Button(role: .destructive) {
                Task {
                    let failure = await model.run(.delete(id: template.id))
                    notice = failure.map(OrganizerNotice.problem) ?? .done(OrgText.s("templates.removed"))
                }
            } label: {
                Text("templates.remove", tableName: OrgText.table)
            }
            Button(role: .cancel) {} label: { Text("dialog.cancel") }
        } message: { template in
            Text(verbatim: String(template.body.prefix(160)))
        }
    }

    private var list: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: Theme.Space.m) {
                OrganizerNoticeBar(notice: $notice)
                help
                if !model.started {
                    Text("templates.starterNote", tableName: OrgText.table)
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                        .padding(.horizontal, Theme.Space.xs)
                }
                Text(verbatim: OrgText.f(
                    "templates.count", String(model.templates.count), String(ReplyTemplateRules.maxCount)
                ))
                .font(.footnote.weight(.semibold))
                .foregroundStyle(.secondary)
                .padding(.horizontal, Theme.Space.xs)

                ForEach(Array(model.templates.enumerated()), id: \.element.id) { index, template in
                    TemplateCard(
                        template: template,
                        canMoveUp: index > 0,
                        canMoveDown: index < model.templates.count - 1,
                        isBusy: model.isSaving,
                        onMove: { step in
                            Task {
                                if let failure = await model.move(template, by: step) { notice = .problem(failure) }
                            }
                        },
                        onEdit: { editing = .edit(template) },
                        onRemove: { removing = template }
                    )
                }

                if model.isFull {
                    Text(verbatim: OrgText.f("templates.limit", String(ReplyTemplateRules.maxCount)))
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                } else {
                    Button {
                        editing = .new
                    } label: {
                        Label {
                            Text("templates.add", tableName: OrgText.table)
                        } icon: {
                            Image(systemName: "plus")
                        }
                    }
                    .capsuleButton(.primary, fullWidth: true)
                    .disabled(model.isSaving)
                }
            }
            .padding(Theme.Space.l)
        }
    }

    private var help: some View {
        GlassCard {
            VStack(alignment: .leading, spacing: Theme.Space.s) {
                Text("templates.intro", tableName: OrgText.table).font(.callout)
                Text("templates.placeholders", tableName: OrgText.table)
                    .font(.subheadline.weight(.semibold))
                    .padding(.top, Theme.Space.xs)
                ForEach(["name", "tour", "date", "point"], id: \.self) { key in
                    Text(verbatim: OrgText.s("templates.help.\(key)")).font(.footnote)
                }
                Text("templates.aliases", tableName: OrgText.table).font(.footnote).foregroundStyle(.secondary)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

private struct TemplateCard: View {
    let template: ReplyTemplate
    let canMoveUp: Bool
    let canMoveDown: Bool
    let isBusy: Bool
    var onMove: (Int) -> Void
    var onEdit: () -> Void
    var onRemove: () -> Void

    var body: some View {
        GlassCard {
            VStack(alignment: .leading, spacing: Theme.Space.s) {
                HStack(alignment: .firstTextBaseline, spacing: Theme.Space.s) {
                    Text(verbatim: template.title).font(.headline)
                    StatusPill(text: template.lang.uppercased())
                        .accessibilityLabel(Text(verbatim: OrgText.s("templates.lang.\(template.lang)")))
                    Spacer(minLength: 0)
                }
                Text(verbatim: template.body).font(.callout).foregroundStyle(.secondary).lineLimit(5)
                HStack(spacing: Theme.Space.xs) {
                    icon("arrow.up", "templates.up", disabled: !canMoveUp || isBusy) { onMove(-1) }
                    icon("arrow.down", "templates.down", disabled: !canMoveDown || isBusy) { onMove(1) }
                    Spacer(minLength: 0)
                    icon("pencil", "templates.edit", disabled: isBusy, action: onEdit)
                    icon("trash", "templates.remove", disabled: isBusy, tint: .red, action: onRemove)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private func icon(
        _ symbol: String, _ label: String, disabled: Bool, tint: Color = .accentColor, action: @escaping () -> Void
    ) -> some View {
        Button(action: action) {
            Image(systemName: symbol)
                .font(.body.weight(.semibold))
                .frame(width: 44, height: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .foregroundStyle(disabled ? Color.secondary.opacity(0.5) : tint)
        .disabled(disabled)
        .accessibilityLabel(Text(verbatim: OrgText.s(label)))
    }
}

/// A template's form: a title, a text and the language it is written in.
private struct TemplateForm: View {
    enum Target: Identifiable {
        case new
        case edit(ReplyTemplate)

        var id: String { template?.id ?? "new" }
        var template: ReplyTemplate? {
            if case .edit(let template) = self { return template }
            return nil
        }
    }

    let target: Target
    let isSaving: Bool
    /// Saves; the text of a failure, or nil.
    var onSave: (String, String, String) async -> String?

    @Environment(\.dismiss) private var dismiss
    @State private var title: String
    @State private var text: String
    @State private var lang: String
    @State private var failure: String?

    init(target: Target, isSaving: Bool, onSave: @escaping (String, String, String) async -> String?) {
        self.target = target
        self.isSaving = isSaving
        self.onSave = onSave
        _title = State(initialValue: target.template?.title ?? "")
        _text = State(initialValue: target.template?.body ?? "")
        _lang = State(initialValue: target.template?.lang ?? ReplyTemplateRules.language(AppConfig.language))
    }

    private var isReady: Bool { ReplyTemplateRules.isReady(title: title, body: text) }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: Theme.Space.l) {
                    EditorTextField(
                        label: OrgText.s("templates.field.title"),
                        text: $title,
                        limit: ReplyTemplateRules.titleMax
                    )
                    EditorTextField(
                        label: OrgText.s("templates.field.body"),
                        text: $text,
                        hint: "\(text.count) / \(ReplyTemplateRules.bodyMax)",
                        error: failure,
                        limit: ReplyTemplateRules.bodyMax,
                        lines: 5
                    )
                    EditorField(label: OrgText.s("templates.field.lang")) {
                        FlowLayout {
                            ForEach(ReplyTemplateRules.languages, id: \.self) { code in
                                EditorChip(title: OrgText.s("templates.lang.\(code)"), selected: lang == code) {
                                    lang = code
                                }
                            }
                        }
                    }
                    Button {
                        Task {
                            failure = await onSave(title.trimmed, text.trimmed, lang)
                            if failure == nil { dismiss() }
                        }
                    } label: {
                        if isSaving { ProgressView() } else { Text("templates.save", tableName: OrgText.table) }
                    }
                    .capsuleButton(.primary, fullWidth: true)
                    .disabled(!isReady || isSaving)
                }
                .padding(Theme.Space.l)
            }
            .background(Theme.background)
            .navigationTitle(Text(target.template == nil ? "templates.add" : "templates.edit", tableName: OrgText.table))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button { dismiss() } label: { Text("dialog.cancel") }.disabled(isSaving)
                }
            }
        }
    }
}

#Preview("Шаблоны ответов") {
    NavigationStack {
        OrganizerReplyTemplatesScreen(
            organizer: OrganizerSamples.organizer,
            model: ReplyTemplatesModel(sample: (false, ReplyTemplatesModel.starter()))
        )
    }
    .environment(Navigator())
}

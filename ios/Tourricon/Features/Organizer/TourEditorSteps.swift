import PhotosUI
import SwiftUI

// The six steps of the tour's form (docs/tour-wizard.md): what is on each is
// what the site has on it.

// MARK: - 1. Старт

/// «Как начнём?»: an empty form first, then a copy of one of the latest
/// tours, then the templates.
struct StartStepView: View {
    let model: TourEditorModel

    private let columns = [GridItem(.flexible(), spacing: Theme.Space.m), GridItem(.flexible(), spacing: Theme.Space.m)]

    var body: some View {
        VStack(alignment: .leading, spacing: Theme.Space.xl) {
            VStack(alignment: .leading, spacing: Theme.Space.xs) {
                Text("editor.start.title", tableName: OrgText.table)
                    .font(.title2.weight(.bold))
                    .accessibilityAddTraits(.isHeader)
                Text("editor.start.text", tableName: OrgText.table).foregroundStyle(.secondary)
            }

            Button {
                model.goTo(.main)
            } label: {
                HStack(spacing: Theme.Space.m) {
                    Image(systemName: "doc.badge.plus").font(.title2).accessibilityHidden(true)
                    VStack(alignment: .leading, spacing: 2) {
                        Text("editor.start.empty", tableName: OrgText.table).font(.headline)
                        Text("editor.start.emptyHint", tableName: OrgText.table).font(.subheadline).opacity(0.85)
                    }
                    Spacer(minLength: 0)
                    Image(systemName: "chevron.right").accessibilityHidden(true)
                }
                .multilineTextAlignment(.leading)
                .foregroundStyle(Theme.onAccent)
                .padding(Theme.Space.l)
                .frame(maxWidth: .infinity, minHeight: 72)
                .background(Color.accentColor, in: RoundedRectangle(cornerRadius: Theme.Radius.card, style: .continuous))
            }
            .buttonStyle(.plain)

            if !model.myTours.isEmpty {
                VStack(alignment: .leading, spacing: Theme.Space.m) {
                    heading("editor.start.copy")
                    GlassCard(padding: 0) {
                        VStack(spacing: 0) {
                            ForEach(Array(model.myTours.prefix(3).enumerated()), id: \.element.id) { index, tour in
                                if index > 0 { Divider() }
                                copyRow(tour)
                            }
                        }
                    }
                }
            }

            VStack(alignment: .leading, spacing: Theme.Space.m) {
                heading("editor.start.templates")
                LazyVGrid(columns: columns, spacing: Theme.Space.m) {
                    ForEach(TourTemplates.all()) { template in
                        Button {
                            model.choose(template)
                        } label: {
                            VStack(alignment: .leading, spacing: Theme.Space.xs) {
                                Text(verbatim: template.emoji).font(.title).accessibilityHidden(true)
                                Text(verbatim: template.title).font(.headline)
                                Text(verbatim: template.hint).font(.footnote).foregroundStyle(.secondary)
                            }
                            .multilineTextAlignment(.leading)
                            .padding(Theme.Space.l)
                            .frame(maxWidth: .infinity, minHeight: 120, alignment: .topLeading)
                            .glass(in: RoundedRectangle(cornerRadius: Theme.Radius.card, style: .continuous))
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
        }
    }

    private func heading(_ key: LocalizedStringKey) -> some View {
        Text(key, tableName: OrgText.table)
            .font(.footnote.weight(.bold))
            .textCase(.uppercase)
            .foregroundStyle(.secondary)
            .accessibilityAddTraits(.isHeader)
    }

    private func copyRow(_ tour: OrganizerTour) -> some View {
        Button {
            Task { await model.copy(tour) }
        } label: {
            HStack(spacing: Theme.Space.m) {
                ZStack {
                    Color.primary.opacity(0.06)
                    if let url = AppConfig.mediaURL(tour.cover_url) {
                        AsyncImage(url: url) { image in
                            image.resizable().scaledToFill()
                        } placeholder: {
                            Color.clear
                        }
                    }
                }
                .frame(width: 52, height: 40)
                .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
                .accessibilityHidden(true)
                Text(verbatim: tour.title).font(.body.weight(.semibold)).lineLimit(1)
                Spacer(minLength: 0)
                if model.busy == .copying(tour.id) {
                    ProgressView()
                } else {
                    Label {
                        Text("editor.start.copyAction", tableName: OrgText.table)
                    } icon: {
                        Image(systemName: "doc.on.doc")
                    }
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(Color.accentColor)
                }
            }
            .padding(.horizontal, Theme.Space.l)
            .frame(minHeight: 56)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(model.isBusy)
    }
}

// MARK: - 2. Основное

struct MainStepView: View {
    let model: TourEditorModel

    var body: some View {
        EditorSection(title: "editor.section.main") {
            if let template = model.template, model.mode == .wizard {
                Text(verbatim: OrgText.f("editor.templateNote", template.title))
                    .font(.footnote)
                    .padding(Theme.Space.m)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(
                        Color.accentColor.opacity(0.1),
                        in: RoundedRectangle(cornerRadius: Theme.Radius.control, style: .continuous)
                    )
            }
            EditorTextField(
                label: OrgText.s("editor.field.title"),
                text: model.binding(\.title, clearing: .title),
                placeholder: OrgText.s("editor.field.title.placeholder"),
                error: model.errorText(.title),
                limit: 120
            )
            KindPicker(model: model)
            PlacesPicker(model: model)
            DurationSteppers(
                value: model.binding(\.duration_hours, clearing: .duration_hours),
                error: model.errorText(.duration_hours)
            )
            EditorField(label: OrgText.s("editor.field.format")) {
                SegmentedControl(
                    selection: model.binding(\.format),
                    options: [(.group, "editor.format.group"), (.individual, "editor.format.individual")],
                    table: OrgText.table
                )
            }
            SeasonPicker(model: model)
        }
    }
}

// MARK: - 3. Фото

/// The photos: from the gallery, the first is the cover. A photo picked
/// without a network waits on the phone and is sent when the connection is
/// back.
struct PhotosStepView: View {
    let model: TourEditorModel
    @State private var picked: [PhotosPickerItem] = []
    @State private var reading = false

    private var network: Reachability { Reachability.shared }
    private let columns = Array(repeating: GridItem(.flexible(), spacing: Theme.Space.s), count: 3)

    var body: some View {
        EditorSection(title: "editor.section.photos") {
            let room = model.photoRoom
            if room > 0 {
                PhotosPicker(selection: $picked, maxSelectionCount: room, matching: .images) {
                    VStack(spacing: Theme.Space.xs) {
                        if reading {
                            ProgressView()
                        } else {
                            Image(systemName: "photo.on.rectangle.angled").font(.title2).accessibilityHidden(true)
                        }
                        Text("editor.photos.pick", tableName: OrgText.table).font(.headline)
                        Text(verbatim: OrgText.f("editor.photos.pick.room", String(room))).font(.footnote)
                    }
                    .foregroundStyle(Color.accentColor)
                    .frame(maxWidth: .infinity, minHeight: 92)
                    .background(
                        Color.accentColor.opacity(0.12),
                        in: RoundedRectangle(cornerRadius: Theme.Radius.card, style: .continuous)
                    )
                }
                .disabled(reading)
            } else {
                Text(verbatim: OrgText.f("editor.photos.full", String(TourPhotoRules.maxPhotos)))
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }

            if !model.draft.photos.isEmpty || !model.waitingPhotos.isEmpty {
                LazyVGrid(columns: columns, spacing: Theme.Space.s) {
                    ForEach(Array(model.draft.photos.enumerated()), id: \.element) { index, url in
                        savedTile(index, url)
                    }
                    ForEach(model.waitingPhotos) { item in
                        waitingTile(item)
                    }
                }
            }

            Text(verbatim: OrgText.f("editor.photos.hint", String(TourPhotoRules.maxPhotos)))
                .font(.footnote)
                .foregroundStyle(.secondary)
        }
        .onChange(of: picked) { _, items in
            guard !items.isEmpty else { return }
            reading = true
            Task {
                var files: [Data] = []
                for item in items {
                    if let data = try? await item.loadTransferable(type: Data.self) { files.append(data) }
                }
                await model.addPhotos(files)
                picked = []
                reading = false
            }
        }
    }

    private func tile<Picture: View>(@ViewBuilder _ picture: () -> Picture) -> some View {
        Color.primary.opacity(0.06)
            .aspectRatio(1, contentMode: .fit)
            .overlay { picture() }
            .clipShape(RoundedRectangle(cornerRadius: Theme.Radius.control, style: .continuous))
    }

    private func savedTile(_ index: Int, _ raw: String) -> some View {
        let count = model.draft.photos.count
        return tile {
            if let url = AppConfig.mediaURL(raw) {
                AsyncImage(url: url) { image in
                    image.resizable().scaledToFill()
                } placeholder: {
                    ProgressView()
                }
            }
        }
        .overlay(alignment: .topLeading) {
            if index == 0 {
                Text("editor.photos.cover", tableName: OrgText.table)
                    .font(.caption2.weight(.bold))
                    .padding(.horizontal, 8)
                    .padding(.vertical, 3)
                    .background(.background, in: Capsule())
                    .padding(6)
            }
        }
        .overlay(alignment: .bottomTrailing) {
            Menu {
                if index > 0 {
                    menuItem("editor.photos.makeCover", "star") { model.makeCover(index) }
                    menuItem("editor.photos.left", "arrow.left") { model.movePhoto(index, by: -1) }
                }
                if index < count - 1 {
                    menuItem("editor.photos.right", "arrow.right") { model.movePhoto(index, by: 1) }
                }
                Button(role: .destructive) {
                    model.removePhoto(at: index)
                } label: {
                    Label { Text("editor.photos.remove", tableName: OrgText.table) } icon: { Image(systemName: "trash") }
                }
            } label: {
                Image(systemName: "ellipsis.circle.fill")
                    .font(.title2)
                    .symbolRenderingMode(.palette)
                    .foregroundStyle(.white, .black.opacity(0.55))
                    .frame(width: 44, height: 44)
                    .contentShape(Rectangle())
            }
            .accessibilityLabel(Text("editor.photos.actions", tableName: OrgText.table))
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel(
            Text(
                verbatim: OrgText.f("editor.photos.item", String(index + 1))
                    + (index == 0 ? ", " + OrgText.s("editor.photos.cover") : "")
            )
        )
    }

    private func waitingTile(_ item: TourPhotoShelf.Item) -> some View {
        let state = item.failed ? "editor.photos.failed" : network.isOnline ? "editor.photos.sending" : "editor.photos.waiting"
        return tile {
            if let picture = model.picture(item) {
                Image(uiImage: picture).resizable().scaledToFill().opacity(0.55)
            }
        }
        .overlay {
            VStack(spacing: Theme.Space.xs) {
                if item.failed {
                    Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(.red)
                } else if network.isOnline {
                    ProgressView()
                } else {
                    Image(systemName: "wifi.slash")
                }
                Text(verbatim: OrgText.s(state)).font(.caption2.weight(.semibold)).multilineTextAlignment(.center)
                if item.failed {
                    Button {
                        model.sendAgain(item)
                    } label: {
                        Text("editor.photos.again", tableName: OrgText.table)
                            .font(.caption2.weight(.semibold))
                            .multilineTextAlignment(.center)
                            .foregroundStyle(Color.accentColor)
                            .padding(.horizontal, 8)
                            .padding(.vertical, 4)
                            .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                            .frame(maxWidth: .infinity, minHeight: 44)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(6)
        }
        .overlay(alignment: .topTrailing) {
            Button {
                model.removeWaiting(item)
            } label: {
                Image(systemName: "xmark.circle.fill")
                    .font(.title2)
                    .symbolRenderingMode(.palette)
                    .foregroundStyle(.white, .black.opacity(0.55))
                    .frame(width: 44, height: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(Text("editor.photos.remove", tableName: OrgText.table))
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel(Text(verbatim: OrgText.s(state)))
    }

    private func menuItem(_ title: LocalizedStringKey, _ symbol: String, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Label { Text(title, tableName: OrgText.table) } icon: { Image(systemName: symbol) }
        }
    }
}

// MARK: - 4. Цена и группа

struct PriceStepView: View {
    let model: TourEditorModel
    @State private var moreOpen: Bool

    init(model: TourEditorModel) {
        self.model = model
        let d = model.draft
        // Open when the tour already has any of it.
        _moreOpen = State(
            initialValue: model.tour != nil
                && [d.min_participants, d.min_age, d.start_point, d.end_point, d.requirements].contains { !$0.trimmed.isEmpty }
        )
    }

    private var hiddenProblem: Bool { model.errors[.min_participants] != nil || model.errors[.min_age] != nil }

    var body: some View {
        EditorSection(title: "editor.section.price") {
            number("editor.field.price", \.price_kgs, .price_kgs)
            number("editor.field.max", \.max_participants, .max_participants)
            EditorField(label: OrgText.s("editor.field.difficulty")) {
                SegmentedControl(
                    selection: model.binding(\.difficulty),
                    options: [
                        (.easy, "editor.difficulty.easy"), (.medium, "editor.difficulty.medium"),
                        (.hard, "editor.difficulty.hard"),
                    ],
                    table: OrgText.table
                )
            }
            DisclosureGroup(isExpanded: $moreOpen) {
                VStack(alignment: .leading, spacing: Theme.Space.l) {
                    number("editor.field.min", \.min_participants, .min_participants)
                    number("editor.field.minAge", \.min_age, .min_age)
                    EditorTextField(label: OrgText.s("editor.field.start"), text: model.binding(\.start_point), limit: 200)
                    EditorTextField(label: OrgText.s("editor.field.end"), text: model.binding(\.end_point), limit: 200)
                    EditorTextField(
                        label: OrgText.s("editor.field.requirements"),
                        text: model.binding(\.requirements),
                        limit: 2000,
                        lines: 3
                    )
                }
                .padding(.top, Theme.Space.m)
            } label: {
                Text("editor.more", tableName: OrgText.table)
                    .font(.subheadline.weight(.semibold))
                    .multilineTextAlignment(.leading)
                    .frame(minHeight: 44)
            }
        }
        // A problem in a folded field must be seen.
        .onChange(of: hiddenProblem) { _, problem in
            if problem { moreOpen = true }
        }
    }

    private func number(_ label: String, _ keyPath: WritableKeyPath<TourDraft, String>, _ field: TourField) -> some View {
        EditorTextField(
            label: OrgText.s(label),
            text: model.binding(keyPath, clearing: field),
            error: model.errorText(field),
            limit: 9,
            keyboard: .numberPad
        )
    }
}

// MARK: - 5. Программа

struct ProgramStepView: View {
    let model: TourEditorModel

    var body: some View {
        let draft = model.draft
        VStack(spacing: Theme.Space.l) {
            if draft.isMultiDay || draft.hasProgram {
                EditorSection(title: "editor.section.program") {
                    ForEach(draft.days.indices, id: \.self) { index in
                        day(index, canRemove: draft.days.count > 1)
                        if index < draft.days.count - 1 { Divider() }
                    }
                    Button {
                        model.addDay()
                    } label: {
                        Label { Text("editor.day.add", tableName: OrgText.table) } icon: { Image(systemName: "plus") }
                    }
                    .capsuleButton(.secondary)
                }
            }

            EditorSection(title: "editor.section.description") {
                EditorTextField(
                    label: OrgText.s("editor.field.short"),
                    text: model.binding(\.short_description),
                    hint: OrgText.s("editor.field.short.hint"),
                    limit: 300,
                    lines: 2
                )
                EditorTextField(
                    label: OrgText.s(draft.isMultiDay ? "editor.field.description" : "editor.oneDay"),
                    text: model.binding(\.description),
                    hint: draft.isMultiDay ? nil : OrgText.s("editor.oneDayHint"),
                    limit: 5000,
                    lines: 7
                )
            }

            EditorSection(title: "editor.section.details") {
                list("editor.field.included", \.included)
                list("editor.field.notIncluded", \.not_included)
                list("editor.field.bring", \.what_to_bring)
            }
        }
    }

    private func day(_ index: Int, canRemove: Bool) -> some View {
        VStack(alignment: .leading, spacing: Theme.Space.m) {
            HStack {
                Text(verbatim: OrgText.f("editor.day.n", String(index + 1))).font(.headline)
                Spacer()
                if canRemove {
                    Button(role: .destructive) {
                        model.removeDay(at: index)
                    } label: {
                        Image(systemName: "trash").frame(width: 44, height: 44).contentShape(Rectangle())
                    }
                    .accessibilityLabel(Text("editor.day.remove", tableName: OrgText.table))
                }
            }
            EditorTextField(label: OrgText.s("editor.day.title"), text: model.dayBinding(index, \.title), limit: 200)
            EditorTextField(
                label: OrgText.s("editor.day.description"),
                text: model.dayBinding(index, \.description),
                limit: 5000,
                lines: 3
            )
        }
    }

    private func list(_ label: String, _ keyPath: WritableKeyPath<TourDraft, String>) -> some View {
        EditorTextField(
            label: OrgText.s(label),
            text: model.binding(keyPath),
            hint: OrgText.s("editor.field.list.hint"),
            lines: 4
        )
    }
}

// MARK: - 6. Связь

struct ContactStepView: View {
    let model: TourEditorModel
    let stepName: (EditorStep) -> String

    var body: some View {
        VStack(spacing: Theme.Space.l) {
            EditorSection(title: "editor.section.contact") {
                EditorTextField(
                    label: OrgText.s("editor.whatsapp.label"),
                    text: model.whatsappBinding,
                    placeholder: model.profileWhatsapp.map(WaNumber.format) ?? OrgText.s("editor.whatsapp.placeholder"),
                    hint: model.profileWhatsapp.map { OrgText.f("editor.whatsapp.fromProfile", WaNumber.format($0)) }
                        ?? OrgText.s("editor.whatsapp.none"),
                    error: model.whatsappInvalid ? OrgText.s("editor.whatsapp.invalid") : nil,
                    limit: 24,
                    keyboard: .phonePad
                )
                Text(
                    verbatim: OrgText.f(
                        "editor.whatsapp.hint",
                        model.draft.title.trimmed.isEmpty ? "…" : model.draft.title.trimmed
                    )
                )
                .font(.footnote)
                .foregroundStyle(.secondary)
            }
            QualityCard(hints: model.hints, stepName: stepName, goTo: model.goTo)
        }
    }
}

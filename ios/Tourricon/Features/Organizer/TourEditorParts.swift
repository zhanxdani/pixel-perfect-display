import SwiftUI

// The pieces the steps of the tour's form are built from: a titled block, a
// field with its label, hint and error, chips, the duration steppers, the
// pickers of the kind, the places and the season, the checklist.

/// A block of the form with its title.
struct EditorSection<Content: View>: View {
    let title: LocalizedStringKey
    @ViewBuilder var content: () -> Content

    var body: some View {
        GlassCard {
            VStack(alignment: .leading, spacing: Theme.Space.l) {
                Text(title, tableName: OrgText.table)
                    .font(.title3.weight(.bold))
                    .accessibilityAddTraits(.isHeader)
                content()
            }
        }
    }
}

/// A label over a control, with a hint or — in its place — what is wrong.
struct EditorField<Content: View>: View {
    let label: String
    var hint: String?
    var error: String?
    @ViewBuilder var content: () -> Content

    var body: some View {
        VStack(alignment: .leading, spacing: Theme.Space.s) {
            Text(verbatim: label).font(.subheadline.weight(.semibold))
            content()
            if let error {
                Label {
                    Text(verbatim: error)
                } icon: {
                    Image(systemName: "exclamationmark.circle.fill")
                }
                .font(.footnote)
                .foregroundStyle(.red)
            } else if let hint {
                Text(verbatim: hint).font(.footnote).foregroundStyle(.secondary)
            }
        }
        .accessibilityElement(children: .contain)
    }
}

/// A text field of the form: one line, or several that grow.
struct EditorTextField: View {
    let label: String
    @Binding var text: String
    var placeholder = ""
    var hint: String?
    var error: String?
    /// The site's limit of characters; nil — none.
    var limit: Int?
    /// 1 — one line; more — a text that starts so many lines tall.
    var lines = 1
    var keyboard: UIKeyboardType = .default

    private var limited: Binding<String> {
        Binding(
            get: { text },
            set: { value in text = limit.map { String(value.prefix($0)) } ?? value }
        )
    }

    var body: some View {
        EditorField(label: label, hint: hint, error: error) {
            Group {
                if lines > 1 {
                    TextField(placeholder, text: limited, axis: .vertical).lineLimit(lines...12)
                } else {
                    TextField(placeholder, text: limited)
                }
            }
            .keyboardType(keyboard)
            .padding(.horizontal, Theme.Space.m)
            .padding(.vertical, Theme.Space.m)
            .frame(minHeight: 48)
            .background(
                Color(.secondarySystemGroupedBackground),
                in: RoundedRectangle(cornerRadius: Theme.Radius.control, style: .continuous)
            )
            .overlay {
                RoundedRectangle(cornerRadius: Theme.Radius.control, style: .continuous)
                    .strokeBorder(error == nil ? Color.primary.opacity(0.12) : Color.red, lineWidth: 1)
            }
            .accessibilityLabel(Text(verbatim: label))
        }
    }
}

/// A choice in a capsule: a kind of tour, a place, a month.
struct EditorChip: View {
    let title: String
    let selected: Bool
    var symbol: String?
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: Theme.Space.xs) {
                if selected { Image(systemName: "checkmark").font(.footnote.weight(.bold)) }
                Text(verbatim: title).font(.subheadline.weight(.semibold)).multilineTextAlignment(.leading)
                if let symbol { Image(systemName: symbol).font(.footnote.weight(.bold)) }
            }
            .padding(.horizontal, Theme.Space.m)
            .frame(minHeight: 44)
            .foregroundStyle(selected ? Theme.onAccent : Color.primary)
            .background(selected ? Color.accentColor : Color.primary.opacity(0.07), in: Capsule())
            .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}

/// Lays its views out in rows, wrapping to the next row when one is full.
struct FlowLayout: Layout {
    var spacing: CGFloat = Theme.Space.s

    private func rows(_ subviews: Subviews, width: CGFloat) -> [[(index: Int, size: CGSize)]] {
        var rows: [[(index: Int, size: CGSize)]] = [[]]
        var used: CGFloat = 0
        for (index, view) in subviews.enumerated() {
            var size = view.sizeThatFits(.unspecified)
            if size.width > width { size = view.sizeThatFits(ProposedViewSize(width: width, height: nil)) }
            let next = used == 0 ? size.width : used + spacing + size.width
            if next > width, used > 0 {
                rows.append([(index, size)])
                used = size.width
            } else {
                rows[rows.count - 1].append((index, size))
                used = next
            }
        }
        return rows
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.width ?? .infinity
        let lines = rows(subviews, width: width)
        var height: CGFloat = 0
        var widest: CGFloat = 0
        for row in lines {
            var rowHeight: CGFloat = 0
            var rowWidth: CGFloat = 0
            for item in row {
                rowHeight = max(rowHeight, item.size.height)
                rowWidth += item.size.width
            }
            let gaps = CGFloat(max(0, row.count - 1))
            rowWidth += spacing * gaps
            height += rowHeight
            widest = max(widest, rowWidth)
        }
        height += spacing * CGFloat(max(0, lines.count - 1))
        return CGSize(width: proposal.width ?? widest, height: height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var y = bounds.minY
        for row in rows(subviews, width: bounds.width) {
            var x = bounds.minX
            var height: CGFloat = 0
            for item in row { height = max(height, item.size.height) }
            for item in row {
                subviews[item.index].place(
                    at: CGPoint(x: x, y: y),
                    proposal: ProposedViewSize(width: item.size.width, height: item.size.height)
                )
                x += item.size.width + spacing
            }
            y += height + spacing
        }
    }
}

// MARK: - Duration

/// «Длительность»: days and hours over one number of hours. An hour less
/// than zero takes a day, as on the site.
struct DurationSteppers: View {
    @Binding var value: String
    var error: String?

    private var parts: (days: Int, hours: Int) { DurationRules.split(value) }
    private var total: Int { DurationRules.total(value) }

    private func set(days: Int, hours: Int) {
        value = DurationRules.value(days: days, hours: hours)
    }

    static func summary(hours total: Int) -> String {
        let formatter = DateComponentsFormatter()
        var calendar = Calendar(identifier: .gregorian)
        calendar.locale = OrgText.locale
        formatter.calendar = calendar
        formatter.unitsStyle = .full
        formatter.allowedUnits = [.day, .hour]
        return formatter.string(from: DateComponents(day: total / 24, hour: total % 24)) ?? ""
    }

    var body: some View {
        EditorField(
            label: OrgText.s("editor.field.duration"),
            hint: total > 0
                ? OrgText.f("editor.duration.total", Self.summary(hours: total))
                : OrgText.s("editor.duration.hint"),
            error: error
        ) {
            VStack(spacing: 0) {
                Stepper {
                    row("editor.duration.days", parts.days)
                } onIncrement: {
                    if parts.days < DurationRules.maxDays { set(days: parts.days + 1, hours: parts.hours) }
                } onDecrement: {
                    if parts.days > 0 { set(days: parts.days - 1, hours: parts.hours) }
                }
                .frame(minHeight: 48)
                Divider()
                Stepper {
                    row("editor.duration.hours", parts.hours)
                } onIncrement: {
                    if total < DurationRules.maxHours { set(days: parts.days, hours: parts.hours + 1) }
                } onDecrement: {
                    if total > 0 { set(days: parts.days, hours: parts.hours - 1) }
                }
                .frame(minHeight: 48)
            }
        }
    }

    private func row(_ key: LocalizedStringKey, _ number: Int) -> some View {
        HStack {
            Text(key, tableName: OrgText.table)
            Spacer()
            Text(verbatim: String(number)).font(.body.weight(.semibold)).monospacedDigit()
        }
        .accessibilityElement(children: .combine)
    }
}

// MARK: - Kind, places, season

/// «Вид тура»: one tour — one kind.
struct KindPicker: View {
    let model: TourEditorModel

    var body: some View {
        EditorField(
            label: OrgText.s("editor.field.kind"),
            hint: OrgText.s("editor.field.kind.hint"),
            error: model.errorText(.category_ids)
        ) {
            FlowLayout {
                ForEach(model.kinds) { kind in
                    EditorChip(
                        title: kind.name.text(),
                        selected: model.draft.category_ids.contains(kind.id),
                        symbol: kind.isWorld ? "arrow.up.forward" : nil
                    ) {
                        model.pick(kind)
                    }
                }
            }
        }
    }
}

/// «Места»: a region, then its places; the chosen places of other regions
/// stay in sight above.
struct PlacesPicker: View {
    let model: TourEditorModel
    @State private var region = ""

    private var chosen: [String] { model.draft.location_ids }
    private var elsewhere: [String] {
        chosen.filter { id in region.isEmpty || model.places.first { $0.id == id }?.region_id != region }
    }
    private var inRegion: [TourPlace] { model.places.filter { $0.region_id == region } }

    var body: some View {
        EditorField(label: OrgText.s("editor.field.places"), hint: OrgText.s("editor.field.places.hint")) {
            VStack(alignment: .leading, spacing: Theme.Space.m) {
                if !elsewhere.isEmpty {
                    FlowLayout {
                        ForEach(elsewhere, id: \.self) { id in
                            EditorChip(title: model.placeName(id), selected: true, symbol: "xmark") {
                                model.togglePlace(id)
                            }
                        }
                    }
                }
                Picker(selection: $region) {
                    Text("editor.field.region", tableName: OrgText.table).tag("")
                    ForEach(model.regions) { item in
                        Text(verbatim: item.name.text()).tag(item.id)
                    }
                } label: {
                    Text("editor.field.region", tableName: OrgText.table)
                }
                .pickerStyle(.menu)
                .frame(minHeight: 44)
                if !inRegion.isEmpty {
                    FlowLayout {
                        ForEach(inRegion) { place in
                            EditorChip(title: place.name.text(), selected: chosen.contains(place.id)) {
                                model.togglePlace(place.id)
                            }
                        }
                    }
                }
            }
        }
    }
}

/// «Лучший сезон»: the months the tour is best in. None ticked — the tour's
/// page shows the season of its kind.
struct SeasonPicker: View {
    let model: TourEditorModel

    static var monthNames: [String] {
        var calendar = Calendar(identifier: .gregorian)
        calendar.locale = OrgText.locale
        return calendar.shortStandaloneMonthSymbols
    }

    private let columns = Array(repeating: GridItem(.flexible(), spacing: Theme.Space.s), count: 4)

    var body: some View {
        let names = Self.monthNames
        let months = model.draft.season_months
        EditorField(
            label: OrgText.s("editor.season.label") + " · " + OrgText.s("editor.season.optional"),
            hint: months.isEmpty
                ? OrgText.f("editor.season.hint", SeasonRules.text(model.defaultSeason, names: names))
                : OrgText.f("editor.season.chosen", String(months.count))
        ) {
            LazyVGrid(columns: columns, spacing: Theme.Space.s) {
                ForEach(1...12, id: \.self) { month in
                    let on = months.contains(month)
                    Button {
                        model.toggleMonth(month)
                    } label: {
                        Text(verbatim: names.indices.contains(month - 1) ? names[month - 1] : String(month))
                            .font(.subheadline.weight(.semibold))
                            .frame(maxWidth: .infinity, minHeight: 44)
                            .foregroundStyle(on ? Theme.onAccent : Color.primary)
                            .background(
                                on ? Color.accentColor : Color.primary.opacity(0.07),
                                in: RoundedRectangle(cornerRadius: Theme.Radius.control, style: .continuous)
                            )
                    }
                    .buttonStyle(.plain)
                    .accessibilityAddTraits(on ? .isSelected : [])
                }
            }
            if !months.isEmpty {
                Button {
                    model.set(\.season_months, [])
                } label: {
                    Text("editor.season.clear", tableName: OrgText.table).frame(minHeight: 44)
                }
            }
        }
    }
}

// MARK: - The checklist

/// «Проверка перед модерацией»: hints, not bans — the tour can be saved and
/// sent as it is.
struct QualityCard: View {
    let hints: [QualityHint]
    let stepName: (EditorStep) -> String
    let goTo: (EditorStep) -> Void

    var body: some View {
        EditorSection(title: "editor.quality.title") {
            if hints.isEmpty {
                Label {
                    Text("editor.quality.ok", tableName: OrgText.table)
                } icon: {
                    Image(systemName: "checkmark.circle.fill").foregroundStyle(.green)
                }
            } else {
                Text("editor.quality.intro", tableName: OrgText.table).font(.footnote).foregroundStyle(.secondary)
                ForEach(hints) { hint in
                    VStack(alignment: .leading, spacing: Theme.Space.xs) {
                        StatusPill(
                            hint.level == .warn ? "editor.quality.warn" : "editor.quality.tip",
                            table: OrgText.table,
                            tone: hint.level == .warn ? .warning : .accent
                        )
                        Text(verbatim: OrgText.s("editor.quality.hint.\(hint.kind.rawValue)")).font(.subheadline)
                        Button {
                            goTo(hint.step)
                        } label: {
                            Text(verbatim: OrgText.f("editor.goTo", stepName(hint.step)))
                                .font(.subheadline.weight(.semibold))
                                .frame(minHeight: 44)
                        }
                    }
                }
            }
        }
    }
}

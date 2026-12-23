import SwiftUI

/// The title over a group of rows or cards.
///
///     SectionHeader("Путешествия")
///     SectionHeader("Заявки", action: "Все") { … }
struct SectionHeader: View {
    let title: LocalizedStringKey
    var table: String?
    var action: LocalizedStringKey?
    var onAction: (() -> Void)?

    init(_ title: LocalizedStringKey, table: String? = nil, action: LocalizedStringKey? = nil, onAction: (() -> Void)? = nil) {
        self.title = title
        self.table = table
        self.action = action
        self.onAction = onAction
    }

    var body: some View {
        HStack(alignment: .firstTextBaseline) {
            Text(title, tableName: table)
                .font(.footnote.weight(.semibold))
                .textCase(.uppercase)
                .foregroundStyle(.secondary)
                .accessibilityAddTraits(.isHeader)
            Spacer(minLength: Theme.Space.m)
            if let action, let onAction {
                Button(action: onAction) { Text(action, tableName: table).font(.footnote.weight(.semibold)) }
            }
        }
        .padding(.horizontal, Theme.Space.xs)
    }
}

/// One row of a list: an icon, a title, an optional second line, a value or a
/// badge on the right, a chevron when the row opens something.
///
///     ListRow("Мои отзывы", symbol: "star", table: "Profile") { navigator.open(.web(path: "/account/reviews")) }
struct ListRow: View {
    let title: LocalizedStringKey
    var subtitle: LocalizedStringKey?
    /// A line under the title as it is: an address, a number.
    var note: String?
    var symbol: String?
    var table: String?
    var value: String?
    var badge: Int = 0
    var tint: Color = .accentColor
    var action: (() -> Void)?

    @Environment(\.dynamicTypeSize) private var textSize
    /// The icons keep one column at every text size.
    @ScaledMetric(relativeTo: .body) private var iconColumn: CGFloat = 28

    init(
        _ title: LocalizedStringKey,
        subtitle: LocalizedStringKey? = nil,
        note: String? = nil,
        symbol: String? = nil,
        table: String? = nil,
        value: String? = nil,
        badge: Int = 0,
        tint: Color = .accentColor,
        action: (() -> Void)? = nil
    ) {
        self.title = title
        self.subtitle = subtitle
        self.note = note
        self.symbol = symbol
        self.table = table
        self.value = value
        self.badge = badge
        self.tint = tint
        self.action = action
    }

    var body: some View {
        if let action {
            Button(action: action) { row(chevron: true) }.buttonStyle(.plain)
        } else {
            row(chevron: false)
        }
    }

    @ViewBuilder private var valueText: some View {
        if let value { Text(value).font(.callout).foregroundStyle(.secondary) }
    }

    private func row(chevron: Bool) -> some View {
        HStack(spacing: Theme.Space.m) {
            if let symbol {
                Image(systemName: symbol)
                    .font(.body.weight(.medium))
                    .foregroundStyle(tint)
                    .frame(width: iconColumn)
                    .accessibilityHidden(true)
            }
            VStack(alignment: .leading, spacing: 2) {
                Text(title, tableName: table).font(.body).foregroundStyle(.primary)
                if let subtitle {
                    Text(subtitle, tableName: table).font(.footnote).foregroundStyle(.secondary)
                }
                if let note { Text(verbatim: note).font(.footnote).foregroundStyle(.secondary) }
                // Side by side, large text would break the words of both.
                if textSize.isAccessibilitySize { valueText }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if !textSize.isAccessibilitySize { valueText }
            if badge > 0 { StatusPill(text: badge > 9 ? "9+" : String(badge), tone: .accent) }
            if chevron {
                Image(systemName: "chevron.right")
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(.tertiary)
                    .accessibilityHidden(true)
            }
        }
        // One line keeps the 44 points; two lines do not touch the dividers.
        .padding(.vertical, Theme.Space.s)
        .frame(minHeight: 44)
        .contentShape(Rectangle())
    }
}

/// Rows in one glass card. Put `Divider()` between the rows.
///
///     RowGroup { ListRow(…); Divider(); ListRow(…) }
struct RowGroup<Content: View>: View {
    @ViewBuilder var content: () -> Content

    var body: some View {
        GlassCard(padding: 0) {
            VStack(spacing: 0) { content() }
                .padding(.horizontal, Theme.Space.l)
                .padding(.vertical, Theme.Space.xs)
        }
    }
}

/// A short state in a capsule: «Ждёт ответа», «Подтверждена», a count.
///
///     StatusPill("Подтверждена", tone: .good)
struct StatusPill: View {
    enum Tone { case neutral, accent, good, warning, bad }

    private let label: Text
    var tone: Tone

    init(_ title: LocalizedStringKey, table: String? = nil, tone: Tone = .neutral) {
        label = Text(title, tableName: table)
        self.tone = tone
    }

    /// Text that is already in the person's language (a number, a name).
    init(text: String, tone: Tone = .neutral) {
        label = Text(verbatim: text)
        self.tone = tone
    }

    var body: some View {
        label
            .font(.caption.weight(.semibold))
            .padding(.horizontal, 10)
            .padding(.vertical, 4)
            .foregroundStyle(color)
            .background(color.opacity(0.14), in: Capsule())
    }

    private var color: Color {
        switch tone {
        case .neutral: .secondary
        case .accent: .accentColor
        case .good: .green
        case .warning: .orange
        case .bad: .red
        }
    }
}

/// A choice between a few values, as the system's segmented control (glass on
/// iOS 26).
///
///     SegmentedControl(selection: $filter, options: [(.all, "Все"), (.mine, "Мои")])
struct SegmentedControl<Value: Hashable>: View {
    @Binding var selection: Value
    let options: [(value: Value, title: LocalizedStringKey)]
    var table: String?

    var body: some View {
        Picker("", selection: $selection) {
            ForEach(options, id: \.value) { option in
                Text(option.title, tableName: table).tag(option.value)
            }
        }
        .pickerStyle(.segmented)
        .labelsHidden()
    }
}

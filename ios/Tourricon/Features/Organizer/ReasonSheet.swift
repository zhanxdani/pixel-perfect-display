import SwiftUI

/// «Отклонить заявку», «Отменить заявку», «Отменить выезд»: the reason the
/// traveller will read. A ready reason or «Другое» with one's own words; the
/// rules are the site's ReasonDialog (BookingRules.reason).
struct ReasonSheet: View {
    let title: String
    let text: String
    let reasons: [String]
    let submitTitle: String
    /// Sends the reason. Answers the text of a failure, or nil when done.
    let submit: (String) async -> String?

    @Environment(\.dismiss) private var dismiss
    @State private var choice: String?
    @State private var isOther = false
    @State private var details = ""
    @State private var problem: String?
    @State private var busy = false
    @FocusState private var detailsFocused: Bool

    init(
        title: String,
        text: String,
        reasons: [String],
        submitTitle: String,
        submit: @escaping (String) async -> String?
    ) {
        self.title = title
        self.text = text
        self.reasons = reasons
        self.submitTitle = submitTitle
        self.submit = submit
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: Theme.Space.l) {
                    Text(verbatim: text).font(.callout).foregroundStyle(.secondary)

                    VStack(alignment: .leading, spacing: Theme.Space.s) {
                        Text("reason.choose", tableName: OrgText.table)
                            .font(.footnote.weight(.semibold))
                            .foregroundStyle(.secondary)
                            .accessibilityAddTraits(.isHeader)
                        RowGroup {
                            ForEach(Array(reasons.enumerated()), id: \.offset) { index, reason in
                                if index > 0 { Divider() }
                                option(reason, selected: !isOther && choice == reason) {
                                    choice = reason
                                    isOther = false
                                    problem = nil
                                }
                            }
                            Divider()
                            option(OrgText.s("reason.other"), selected: isOther) {
                                choice = nil
                                isOther = true
                                problem = nil
                                detailsFocused = true
                            }
                        }
                    }

                    VStack(alignment: .leading, spacing: Theme.Space.s) {
                        Text("reason.details", tableName: OrgText.table)
                            .font(.footnote.weight(.semibold))
                            .foregroundStyle(.secondary)
                        TextField(
                            text: $details,
                            prompt: Text("reason.details.placeholder", tableName: OrgText.table),
                            axis: .vertical
                        ) {
                            Text("reason.details", tableName: OrgText.table)
                        }
                        .lineLimit(3...6)
                        .focused($detailsFocused)
                        .padding(Theme.Space.m)
                        .background(
                            .background,
                            in: RoundedRectangle(cornerRadius: Theme.Radius.control, style: .continuous)
                        )
                    }

                    if let problem {
                        Text(verbatim: problem)
                            .font(.footnote)
                            .foregroundStyle(.red)
                    }

                    Button(role: .destructive, action: send) {
                        if busy { ProgressView() } else { Text(verbatim: submitTitle) }
                    }
                    .capsuleButton(.destructive)
                    .disabled(busy)
                }
                .padding(Theme.Space.l)
            }
            .scrollDismissesKeyboard(.interactively)
            .background(Theme.background)
            .navigationTitle(Text(verbatim: title))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button { dismiss() } label: { Text("reason.back", tableName: OrgText.table) }
                }
            }
        }
        .interactiveDismissDisabled(busy)
    }

    private func option(_ title: String, selected: Bool, pick: @escaping () -> Void) -> some View {
        Button(action: pick) {
            HStack(spacing: Theme.Space.m) {
                Image(systemName: selected ? "largecircle.fill.circle" : "circle")
                    .foregroundStyle(selected ? Color.accentColor : Color.secondary)
                    .accessibilityHidden(true)
                Text(verbatim: title).foregroundStyle(.primary).multilineTextAlignment(.leading)
                Spacer(minLength: 0)
            }
            .frame(minHeight: 44)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }

    private func send() {
        switch BookingRules.reason(choice: choice, isOther: isOther, details: details) {
        case .failure(.chooseReason):
            problem = OrgText.s("reason.problem.choose")
        case .failure(.describeReason):
            problem = OrgText.s("reason.problem.describe")
            detailsFocused = true
        case .failure(.tooLong):
            problem = OrgText.s("error.booking.reason_too_long")
        case .success(let reason):
            problem = nil
            busy = true
            detailsFocused = false
            Task {
                let failure = await submit(reason)
                busy = false
                if let failure { problem = failure } else { dismiss() }
            }
        }
    }
}

#Preview("Reason") {
    ReasonSheet(
        title: "Отклонить заявку",
        text: "Причину увидит турист.",
        reasons: ["Нет свободных мест", "Даты не подходят"],
        submitTitle: "Подтвердить"
    ) { _ in nil }
}

import SwiftUI

/// «Пожаловаться на отзыв» on a tour's page: a reason and a comment go to the
/// moderators, as from the site's dialog (src/components/reviews/ReportDialog.tsx).
struct ReviewReportSheet: View {
    let reviewID: String

    @Environment(\.dismiss) private var dismiss
    @State private var draft = ReviewReportDraft()
    @State private var busy = false
    @State private var sent = false
    @State private var problem: String?
    @FocusState private var writing: Bool

    var body: some View {
        NavigationStack {
            Group {
                if sent { done } else { form }
            }
            .background(Theme.background.ignoresSafeArea())
            .navigationTitle(Text(verbatim: ReviewText.string("report.title")))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button { dismiss() } label: { Text(verbatim: ReviewText.string("close")) }
                }
            }
        }
        .interactiveDismissDisabled(busy)
    }

    private var form: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Space.l) {
                Text(verbatim: ReviewText.string("report.text")).font(.callout).foregroundStyle(.secondary)
                RowGroup {
                    ForEach(Array(ReviewReportDraft.reasons.enumerated()), id: \.element) { index, reason in
                        if index > 0 { Divider() }
                        ReasonRow(title: ReviewText.string("report.reason.\(reason)"), selected: draft.reason == reason) {
                            draft.reason = reason
                            problem = nil
                        }
                    }
                }
                VStack(alignment: .leading, spacing: Theme.Space.s) {
                    Text(verbatim: ReviewText.string("report.comment")).font(.subheadline.weight(.semibold))
                    TextField(text: $draft.comment, axis: .vertical) {
                        Text(verbatim: ReviewText.string("report.comment"))
                    }
                    .lineLimit(3 ... 8)
                    .focused($writing)
                    .padding(Theme.Space.m)
                    .background(
                        Theme.surface, in: RoundedRectangle(cornerRadius: Theme.Radius.control, style: .continuous)
                    )
                }
                if let problem {
                    Text(verbatim: problem).font(.footnote).foregroundStyle(.red)
                }
                Button { Task { await send() } } label: {
                    if busy { ProgressView() } else { Text(verbatim: ReviewText.string("report.send")) }
                }
                .capsuleButton(.primary)
                .disabled(busy)
            }
            .padding(Theme.Space.l)
        }
        .scrollDismissesKeyboard(.interactively)
    }

    private var done: some View {
        VStack(spacing: Theme.Space.l) {
            Image(systemName: "checkmark.circle.fill")
                .font(.system(size: 48))
                .foregroundStyle(Color.accentColor)
                .accessibilityHidden(true)
            Text(verbatim: ReviewText.string("report.sent")).font(.headline).multilineTextAlignment(.center)
            Button { dismiss() } label: { Text(verbatim: ReviewText.string("done")) }
                .capsuleButton(.secondary)
        }
        .padding(Theme.Space.xl)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private func send() async {
        if let missing = draft.problem {
            problem = ReviewText.string(missing)
            writing = draft.reason != nil
            return
        }
        guard let reason = draft.reason else { return }
        busy = true
        problem = nil
        defer { busy = false }
        do {
            _ = try await rpc(ReportReview(_review_id: reviewID, _reason: reason, _comment: draft.text))
            writing = false
            sent = true
        } catch {
            problem = ReviewText.failure(error)
        }
    }
}

/// What the database asks of a report (report_review), checked before sending.
struct ReviewReportDraft: Equatable {
    static let reasons = ["insult", "spam", "off_topic", "other"]
    static let commentMax = 1000

    var reason: String?
    var comment = ""

    /// The comment as it is sent; nil when there is none.
    var text: String? {
        let trimmed = comment.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? nil : String(trimmed.prefix(Self.commentMax))
    }

    /// A key of Reviews.strings for what is missing.
    var problem: String? {
        guard let reason else { return "error.invalid_reason" }
        return reason == "other" && text == nil ? "error.comment_required" : nil
    }
}

struct ReportReview: RpcFunction {
    static let name = "report_review"
    typealias Answer = NoAnswer
    var _review_id: String
    /// insult, spam, off_topic, other.
    var _reason: String
    var _comment: String?
}

#Preview {
    ReviewReportSheet(reviewID: "1")
}

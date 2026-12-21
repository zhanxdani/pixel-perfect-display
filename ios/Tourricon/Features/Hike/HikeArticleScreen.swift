import SwiftUI
import UIKit

/// One article, drawn from its blocks with the system's own views
/// (docs/hike-guides.md, «Формат текста»). It reads only the phone's copy.
struct HikeArticleScreen: View {
    let id: String
    let model: HikeModel

    var body: some View {
        Group {
            if let guide = model.guides.first(where: { $0.id == id }) {
                HikeArticleView(guide: guide, cover: model.covers[id])
            } else {
                // Hidden on the site while it was open here.
                EmptyState(title: "article.gone", symbol: "doc.text", table: HikeText.table)
            }
        }
        .background(Theme.background.ignoresSafeArea())
        .navigationBarTitleDisplayMode(.inline)
    }
}

struct HikeArticleView: View {
    let guide: HikeGuide
    var cover: URL?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Space.l) {
                if let cover, let image = UIImage(contentsOfFile: cover.path) {
                    Image(uiImage: image)
                        .resizable()
                        .scaledToFill()
                        .frame(maxWidth: .infinity)
                        .frame(height: 200)
                        .clipShape(RoundedRectangle(cornerRadius: Theme.Radius.card, style: .continuous))
                        .accessibilityHidden(true)
                }
                VStack(alignment: .leading, spacing: Theme.Space.s) {
                    Text(HikeCategory.title(guide.category), tableName: HikeText.table)
                        .font(.footnote.weight(.semibold))
                        .textCase(.uppercase)
                        .foregroundStyle(Color.accentColor)
                    Text(verbatim: guide.title)
                        .font(.title.weight(.bold))
                        .accessibilityAddTraits(.isHeader)
                    if let summary = guide.summary {
                        Text(verbatim: summary).font(.title3).foregroundStyle(.secondary)
                    }
                    if guide.lang != HikeText.language {
                        Text("article.fallback", tableName: HikeText.table).font(.footnote).foregroundStyle(.secondary)
                    }
                }
                if guide.isSafety { HikeEmergencyCard() }
                ForEach(Array(guide.body.enumerated()), id: \.offset) { _, block in
                    HikeBlockView(block: block)
                }
                if let reviewer = guide.reviewedBy {
                    Text(verbatim: HikeText.string("article.reviewedBy", ["name": reviewer]))
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                }
            }
            .padding(Theme.Space.l)
            .frame(maxWidth: 700, alignment: .leading)
            .frame(maxWidth: .infinity)
        }
    }
}

struct HikeBlockView: View {
    let block: HikeBlock

    var body: some View {
        switch block {
        case .heading(let text):
            Text(verbatim: text)
                .font(.title3.weight(.semibold))
                .padding(.top, Theme.Space.s)
                .accessibilityAddTraits(.isHeader)
        case .paragraph(let text):
            Text(verbatim: text).font(.body)
        case .steps(let items):
            lines(items) { index in
                Text(verbatim: "\(index + 1).").font(.body.weight(.semibold).monospacedDigit()).foregroundStyle(Color.accentColor)
            }
        case .list(let items):
            lines(items) { _ in
                Text(verbatim: "•").font(.body.weight(.bold)).foregroundStyle(Color.accentColor).accessibilityHidden(true)
            }
        case .warning(let text):
            HStack(alignment: .firstTextBaseline, spacing: Theme.Space.m) {
                Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(.orange).accessibilityHidden(true)
                Text(verbatim: text).font(.body)
                Spacer(minLength: 0)
            }
            .padding(Theme.Space.l)
            .background(Color.orange.opacity(0.14), in: RoundedRectangle(cornerRadius: Theme.Radius.control, style: .continuous))
            .accessibilityElement(children: .combine)
            .accessibilityLabel(Text(verbatim: HikeText.string("article.warning", ["text": text])))
        }
    }

    private func lines<Mark: View>(_ items: [String], @ViewBuilder mark: @escaping (Int) -> Mark) -> some View {
        VStack(alignment: .leading, spacing: Theme.Space.s) {
            ForEach(Array(items.enumerated()), id: \.offset) { index, item in
                HStack(alignment: .firstTextBaseline, spacing: Theme.Space.s) {
                    mark(index).frame(minWidth: 24, alignment: .leading)
                    Text(verbatim: item).font(.body)
                    Spacer(minLength: 0)
                }
                .accessibilityElement(children: .combine)
            }
        }
    }
}

/// The emergency block of a safety article: one button that calls the rescue
/// number. The number and the words live in Hike.strings («emergency.…») and
/// wait for the owner's confirmation; the block gives no advice of its own.
struct HikeEmergencyCard: View {
    @Environment(\.openURL) private var openURL

    var body: some View {
        let number = HikeText.string("emergency.number")
        VStack(alignment: .leading, spacing: Theme.Space.m) {
            Label {
                Text("emergency.title", tableName: HikeText.table).font(.headline)
            } icon: {
                Image(systemName: "phone.fill").foregroundStyle(.red)
            }
            Text("emergency.text", tableName: HikeText.table).font(.subheadline).foregroundStyle(.secondary)
            Button {
                let digits = number.filter { $0.isNumber || $0 == "+" }
                if let url = URL(string: "tel:\(digits)") { openURL(url) }
            } label: {
                Text(verbatim: HikeText.string("emergency.call", ["number": number]))
            }
            .capsuleButton(.destructive)
        }
        .padding(Theme.Space.l)
        .background(Color.red.opacity(0.08), in: RoundedRectangle(cornerRadius: Theme.Radius.card, style: .continuous))
        .overlay {
            RoundedRectangle(cornerRadius: Theme.Radius.card, style: .continuous).stroke(Color.red.opacity(0.3), lineWidth: 1)
        }
    }
}

enum HikeCategory {
    /// The section's name; a section this version does not know is «Другое».
    static func title(_ category: String) -> LocalizedStringKey {
        HikeGuidesRules.categories.contains(category) ? LocalizedStringKey("category." + category) : "category.other"
    }

    static func symbol(_ category: String) -> String {
        switch category {
        case "clothing": "tshirt"
        case "gear": "backpack"
        case "safety": "shield.lefthalf.filled"
        case "health": "cross.case"
        default: "lightbulb"
        }
    }
}

#Preview("Article") {
    NavigationStack { HikeArticleView(guide: HikeSamples.guides[2]) }
}

#Preview("Article, largest text") {
    NavigationStack { HikeArticleView(guide: HikeSamples.guides[0]) }
        .environment(\.dynamicTypeSize, .accessibility3)
}

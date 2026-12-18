import SwiftUI

/// What a screen of the tab shows while its data is on the way, missing or failed.
enum Loadable<Value> {
    case loading
    case loaded(Value)
    case failed(String)

    var value: Value? { if case .loaded(let value) = self { value } else { nil } }
}

struct BattleLoading: View {
    var body: some View {
        ProgressView()
            .controlSize(.large)
            .frame(maxWidth: .infinity, minHeight: 160)
            .accessibilityLabel(BT.s("state.loading"))
    }
}

/// A failure with «Повторить», or an empty block with one action.
struct BattleNotice: View {
    var symbol = "exclamationmark.triangle"
    let title: String
    var text: String?
    var actionTitle: String?
    var action: (() -> Void)?

    var body: some View {
        VStack(spacing: Theme.Space.m) {
            Image(systemName: symbol).font(.largeTitle).foregroundStyle(BattleTheme.accentSoft).accessibilityHidden(true)
            Text(title).font(.headline).multilineTextAlignment(.center)
            if let text {
                Text(text).font(.callout).foregroundStyle(BattleTheme.secondaryText).multilineTextAlignment(.center)
            }
            if let actionTitle, let action {
                Button(actionTitle, action: action).capsuleButton(.secondary, fullWidth: false)
            }
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, Theme.Space.xl)
    }
}

/// A small label: a status, a league.
struct BattlePill: View {
    let text: String
    var color: Color = BattleTheme.accentSoft

    var body: some View {
        Text(text)
            .font(.caption.weight(.semibold))
            .padding(.horizontal, Theme.Space.s)
            .padding(.vertical, 3)
            .foregroundStyle(color)
            .background(color.opacity(0.16), in: Capsule())
    }
}

/// A picture of the site by its address, cropped to the frame it is given.
struct RemotePhoto: View {
    let url: URL?
    var label: String?

    var body: some View {
        AsyncImage(url: url) { phase in
            switch phase {
            case .success(let image): image.resizable().scaledToFill()
            case .failure: Image(systemName: "photo").foregroundStyle(BattleTheme.secondaryText)
            default: Color.white.opacity(0.06)
            }
        }
        .accessibilityLabel(label ?? BT.s("photo.label"))
        .accessibilityHidden(label == nil)
    }
}

/// A row that leads further: 44 pt and more, a chevron at the end.
struct BattleLinkRow: View {
    let symbol: String
    let title: String
    var value: String?

    var body: some View {
        HStack(spacing: Theme.Space.m) {
            Image(systemName: symbol).frame(width: 28).foregroundStyle(BattleTheme.accentSoft).accessibilityHidden(true)
            Text(title).font(.body)
            Spacer(minLength: Theme.Space.s)
            if let value { Text(value).font(.callout).foregroundStyle(BattleTheme.secondaryText) }
            Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(BattleTheme.secondaryText).accessibilityHidden(true)
        }
        .frame(minHeight: 44)
        .contentShape(Rectangle())
    }
}

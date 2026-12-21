import SwiftUI

/// The round picture of the other side: their photo, or the first letter of
/// their name; the team's chat has the app's mark.
struct ChatAvatar: View {
    var url: String?
    var name: String?
    var isTeam = false
    var size: CGFloat = 44

    var body: some View {
        ZStack {
            Circle().fill(isTeam ? Color.orange.opacity(0.2) : Color.accentColor.opacity(0.15))
            if isTeam {
                Image(systemName: "checkmark.seal.fill")
                    .font(.system(size: size * 0.45))
                    .foregroundStyle(.orange)
            } else if let letter = name?.trimmingCharacters(in: .whitespaces).first {
                Text(verbatim: String(letter).uppercased())
                    .font(.system(size: size * 0.4, weight: .bold))
                    .foregroundStyle(Color.accentColor)
            } else {
                Image(systemName: "person.fill")
                    .font(.system(size: size * 0.4))
                    .foregroundStyle(Color.accentColor)
            }
            if !isTeam, let address = AppConfig.mediaURL(url) {
                AsyncImage(url: address) { image in
                    image.resizable().scaledToFill()
                } placeholder: {
                    Color.clear
                }
            }
        }
        .frame(width: size, height: size)
        .clipShape(Circle())
        .accessibilityHidden(true)
    }
}

/// The count of unread in a row: the tab bar's style, «9+» after nine.
struct UnreadBadge: View {
    let count: Int

    var body: some View {
        if count > 0 {
            Text(verbatim: count > 99 ? "99+" : String(count))
                .font(.caption.weight(.bold))
                .monospacedDigit()
                .padding(.horizontal, 6)
                .frame(minWidth: 20, minHeight: 20)
                .foregroundStyle(Theme.onAccent)
                .background(Color.accentColor, in: Capsule())
                .accessibilityLabel(Text(verbatim: ChatsText.string("list.unread", ["n": String(count)])))
        }
    }
}

/// A line of advice or of state inside a screen: an icon and a text on a tint.
struct ChatNote: View {
    enum Tone { case info, caution, problem }

    let text: String
    var title: String?
    var tone: Tone = .info

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: Theme.Space.s) {
            Image(systemName: symbol)
                .foregroundStyle(color)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                if let title {
                    Text(verbatim: title).font(.footnote.weight(.semibold)).foregroundStyle(color)
                }
                Text(verbatim: text).font(.footnote).foregroundStyle(.primary)
            }
            Spacer(minLength: 0)
        }
        .padding(Theme.Space.m)
        .background(color.opacity(0.12), in: RoundedRectangle(cornerRadius: Theme.Radius.control, style: .continuous))
        .accessibilityElement(children: .combine)
    }

    private var symbol: String {
        switch tone {
        case .info: "info.circle"
        case .caution: "exclamationmark.shield"
        case .problem: "exclamationmark.triangle"
        }
    }

    private var color: Color {
        switch tone {
        case .info: .accentColor
        case .caution: .orange
        case .problem: .red
        }
    }
}

/// «Войдите…» in place of a screen that needs an account.
struct ChatsGuest: View {
    @Environment(SignInGate.self) private var gate

    var body: some View {
        EmptyState(
            title: "guest.title",
            message: "guest.text",
            symbol: "bubble.left.and.bubble.right",
            table: ChatsText.table,
            actionTitle: "guest.signIn",
            action: { gate.require("auth.reason.chat") {} }
        )
    }
}

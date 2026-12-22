import SwiftUI
import UIKit

/// Where a person writes or calls when something is wrong. The App Store asks
/// for a way to reach us inside the app (App Review 1.2, 1.5); the same
/// contacts stand on the site's «О нас» (contacts in src/i18n).
enum Support {
    static let email = "support@tourricon.com"
    static let phone = "+996 222 900 800"

    static var emailURL: URL? { URL(string: "mailto:\(email)") }
    static var phoneURL: URL? { URL(string: "tel:\(phone.filter { $0.isNumber || $0 == "+" })") }
}

/// «Поддержка»: the address and the number, for a guest too. On a phone with
/// no mail app, and on an iPad that cannot call, a tap copies them.
struct SupportRows: View {
    @Environment(\.openURL) private var openURL
    @State private var copied: String?

    var body: some View {
        VStack(alignment: .leading, spacing: Theme.Space.s) {
            SectionHeader("support.title", table: AccountText.table)
            RowGroup {
                ListRow("support.email", symbol: "envelope", table: AccountText.table, value: Support.email) {
                    open(Support.emailURL, text: Support.email)
                }
                Divider()
                ListRow("support.phone", symbol: "phone", table: AccountText.table, value: Support.phone) {
                    open(Support.phoneURL, text: Support.phone)
                }
            }
            if let copied {
                Text(verbatim: AccountText.s("support.copied", ["text": copied]))
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                    .padding(.horizontal, Theme.Space.l)
            }
        }
    }

    private func open(_ url: URL?, text: String) {
        guard let url else { return }
        copied = nil
        openURL(url) { accepted in
            guard !accepted else { return }
            UIPasteboard.general.string = text
            copied = text
            UIAccessibility.post(notification: .announcement, argument: AccountText.s("support.copied", ["text": text]))
        }
    }
}

#Preview {
    SupportRows().padding()
}

import SwiftUI

/// Nothing here yet: an icon, a line, an optional action.
///
///     EmptyState(title: "Заявок пока нет", message: "…", symbol: "ticket", table: "Tours")
struct EmptyState: View {
    let title: LocalizedStringKey
    var message: LocalizedStringKey?
    var symbol: String = "tray"
    var table: String?
    var actionTitle: LocalizedStringKey?
    var action: (() -> Void)?

    var body: some View {
        StateLayout(symbol: symbol, tint: .secondary, title: title, message: message, table: table) {
            if let actionTitle, let action {
                Button(action: action) { Text(actionTitle, tableName: table) }
                    .capsuleButton(.secondary, fullWidth: false)
            }
        }
    }
}

/// The screen is waiting for its data.
struct LoadingState: View {
    var title: LocalizedStringKey?
    var table: String?

    var body: some View {
        VStack(spacing: Theme.Space.m) {
            ProgressView().controlSize(.large)
            if let title { Text(title, tableName: table).font(.callout).foregroundStyle(.secondary) }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

/// The data did not come: what happened and «Повторить».
///
///     ErrorState(title: "Не удалось загрузить", retry: { await load() })
struct ErrorState: View {
    let title: LocalizedStringKey
    var message: LocalizedStringKey?
    var symbol: String = "exclamationmark.triangle"
    var table: String?
    var retryTitle: LocalizedStringKey = "state.retry"
    var retry: (() -> Void)?

    var body: some View {
        StateLayout(symbol: symbol, tint: .accentColor, title: title, message: message, table: table) {
            if let retry {
                // «state.retry» is the app's shared word (Localizable.strings).
                Button(action: retry) { Text(retryTitle) }
                    .capsuleButton(.primary)
                    .padding(.top, Theme.Space.s)
            }
        }
    }
}

private struct StateLayout<Action: View>: View {
    let symbol: String
    let tint: Color
    let title: LocalizedStringKey
    let message: LocalizedStringKey?
    let table: String?
    @ViewBuilder var action: () -> Action

    var body: some View {
        VStack(spacing: Theme.Space.l) {
            Image(systemName: symbol)
                .font(.system(size: 40, weight: .regular))
                .foregroundStyle(tint)
                .accessibilityHidden(true)
            Text(title, tableName: table).font(.title2.weight(.semibold)).multilineTextAlignment(.center)
            if let message {
                Text(message, tableName: table)
                    .font(.body)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
            }
            action()
        }
        .padding(32)
        .frame(maxWidth: 420)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

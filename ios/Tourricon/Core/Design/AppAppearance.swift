import SwiftUI
import UIKit

/// Light or dark: as the phone is set (the default), or always one of them.
/// Chosen in «Профиль» → «Оформление» and kept on this phone.
///
/// It is applied to the app's windows (`overrideUserInterfaceStyle`) rather
/// than with `preferredColorScheme`: going back from a forced theme to the
/// phone's one is reliable there, and sheets and alerts follow too.
enum AppAppearance: String, CaseIterable, Identifiable {
    case system, light, dark

    static let storageKey = "appearance"

    var id: String { rawValue }

    /// The choice kept on this phone; anything unknown is «as the phone».
    static func stored(_ raw: String?) -> AppAppearance {
        raw.flatMap(AppAppearance.init(rawValue:)) ?? .system
    }

    var interfaceStyle: UIUserInterfaceStyle {
        switch self {
        case .system: .unspecified
        case .light: .light
        case .dark: .dark
        }
    }

    /// The key of its name in Profile.strings.
    var titleKey: LocalizedStringKey {
        switch self {
        case .system: "profile.appearance.system"
        case .light: "profile.appearance.light"
        case .dark: "profile.appearance.dark"
        }
    }

    var symbol: String {
        switch self {
        case .system: "circle.lefthalf.filled"
        case .light: "sun.max"
        case .dark: "moon.stars"
        }
    }

    /// Puts the choice on every window of the app.
    @MainActor
    func apply() {
        for scene in UIApplication.shared.connectedScenes {
            guard let windowScene = scene as? UIWindowScene else { continue }
            for window in windowScene.windows {
                window.overrideUserInterfaceStyle = interfaceStyle
            }
        }
    }
}

extension View {
    /// Keeps the app's windows in the appearance chosen in «Профиль».
    func followsAppAppearance() -> some View {
        modifier(AppAppearanceFollower())
    }
}

private struct AppAppearanceFollower: ViewModifier {
    @AppStorage(AppAppearance.storageKey) private var raw = AppAppearance.system.rawValue

    func body(content: Content) -> some View {
        content
            // After the first appearance, when the window is on the screen.
            .task { AppAppearance.stored(raw).apply() }
            .onChange(of: raw) { AppAppearance.stored(raw).apply() }
    }
}

import Testing
import UIKit
@testable import Tourricon

/// «Оформление» in «Профиль» (Core/Design/AppAppearance.swift): what is kept on
/// the phone and the window style it gives.
@Suite struct AppearanceTests {
    @Test func nothingKeptOrUnknownMeansAsThePhone() {
        #expect(AppAppearance.stored(nil) == .system)
        #expect(AppAppearance.stored("") == .system)
        #expect(AppAppearance.stored("sepia") == .system)
    }

    @Test func eachChoiceIsKeptAndRead() {
        for appearance in AppAppearance.allCases {
            #expect(AppAppearance.stored(appearance.rawValue) == appearance)
        }
    }

    @Test func windowStyles() {
        #expect(AppAppearance.system.interfaceStyle == .unspecified)
        #expect(AppAppearance.light.interfaceStyle == .light)
        #expect(AppAppearance.dark.interfaceStyle == .dark)
    }

    /// A UIUserInterfaceStyle key in Info.plist pins the whole app to one theme,
    /// under any window override: "As on iPhone" would then never turn dark.
    @Test func infoPlistDoesNotPinTheTheme() {
        #expect(Bundle.main.object(forInfoDictionaryKey: "UIUserInterfaceStyle") == nil)
    }
}

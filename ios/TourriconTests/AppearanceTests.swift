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
}

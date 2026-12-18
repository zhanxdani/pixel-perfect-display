import SwiftUI

/// The look shared by every screen (docs/ios-native-plan.md, «Вид»): the
/// system font, the site's teal as the accent (AccentColor in the assets),
/// Liquid Glass on iOS 26 and a frosted material before it.
enum Theme {
    /// The site's page background, #FAFAF7.
    static let background = Color("LaunchBackground")
    static let accent = Color.accentColor

    enum Space {
        static let xs: CGFloat = 4
        static let s: CGFloat = 8
        static let m: CGFloat = 12
        static let l: CGFloat = 16
        static let xl: CGFloat = 24
    }

    enum Radius {
        static let card: CGFloat = 20
        static let control: CGFloat = 14
    }
}

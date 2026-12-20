import SwiftUI

/// The look shared by every screen (docs/ios-native-plan.md, «Вид»): the
/// system font, the site's teal as the accent, Liquid Glass on iOS 26 and a
/// frosted material before it.
///
/// Every colour here has a light and a dark version in the assets: the app
/// follows the phone's appearance, or the one chosen in «Профиль»
/// (`AppAppearance`). Dark is «night in the mountains»: a deep blue-green
/// page, cards a step lighter, a brighter teal. The «Батл» tab is dark in both
/// (BattleTheme); the site's own pages inside the app stay light (WebScreen).
enum Theme {
    /// The page under the screens: #FAFAF7 like the site / #0B1216.
    static let background = Color("LaunchBackground")
    /// A card on the page: white / #152027 — lighter than the page in both
    /// themes, unlike `systemBackground`, which is black in the dark one.
    static let surface = Color("Surface")
    /// AccentColor: #0F6E74 / #2AA0A6 (6.0:1 on the dark page).
    static let accent = Color.accentColor
    /// Text and icons on a fill of the accent: white / #04181A. White on the
    /// dark accent would be 3.1:1; the dark ink is 5.8:1.
    static let onAccent = Color("OnAccent")
    /// The site's page background, #FAFAF7 in both themes: under a WebScreen.
    static let siteBackground = Color("SiteBackground")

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

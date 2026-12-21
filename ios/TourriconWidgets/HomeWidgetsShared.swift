import SwiftUI
import WidgetKit

/// What both home-screen widgets share (docs/ios-widgets.md): the data the app
/// left in the App Group, the words in the app's language and the colours.
struct HomeEntry: TimelineEntry {
    let date: Date
    /// nil — the app has not been opened since it was installed.
    let data: HomeWidgetData?

    var language: String { data?.language ?? WidgetText.systemLanguage }
}

enum WidgetText {
    static var systemLanguage: String {
        let code = Locale.preferredLanguages.first.map { String($0.prefix(2)) } ?? "ru"
        return ["ru", "en", "ky"].contains(code) ? code : "en"
    }

    /// A line of Widgets.strings in `language`, with {name} blanks filled in.
    static func string(_ key: String, _ language: String, _ values: [String: String] = [:]) -> String {
        let bundle = Bundle.main.path(forResource: language, ofType: "lproj").flatMap(Bundle.init(path:)) ?? .main
        var text = bundle.localizedString(forKey: key, value: nil, table: "Widgets")
        for (name, value) in values {
            text = text.replacingOccurrences(of: "{\(name)}", with: value)
        }
        return text
    }

    /// «через 3 дня», «ещё 5 дней», «12 очков»: `key` without its ending.
    static func counted(_ key: String, _ n: Int, _ language: String) -> String {
        string("\(key).\(WidgetPlural.form(n, language: language))", language, ["n": number(n, language)])
    }

    static func number(_ n: Int, _ language: String) -> String {
        n.formatted(.number.locale(Locale(identifier: language)))
    }
}

/// The app's teal (#0F6E74) with the light tone of the Live Activity, and the
/// medals of the battle.
enum WidgetColors {
    static let teal = Color(red: 15 / 255, green: 110 / 255, blue: 116 / 255)
    static let deep = Color(red: 9 / 255, green: 66 / 255, blue: 74 / 255)
    static let mint = Color(red: 140 / 255, green: 224 / 255, blue: 226 / 255)
    static let gold = Color(red: 0.96, green: 0.77, blue: 0.26)
    static let silver = Color(red: 0.80, green: 0.83, blue: 0.86)
    static let bronze = Color(red: 0.84, green: 0.55, blue: 0.33)

    static func medal(_ place: Int?) -> Color {
        switch place {
        case 1: gold
        case 2: silver
        case 3: bronze
        default: mint
        }
    }

    static let background = LinearGradient(colors: [teal, deep], startPoint: .topLeading, endPoint: .bottomTrailing)
}

enum WidgetLinks {
    static let tours = URL(string: "https://tourricon.com/tours")
    static let battle = URL(string: "https://tourricon.com/battle")
    static let account = URL(string: "https://tourricon.com/account")
}

/// A small caption above the main line, as on the Live Activity.
struct WidgetCaption: View {
    let text: String
    let symbol: String

    var body: some View {
        Label {
            Text(verbatim: text).lineLimit(1)
        } icon: {
            Image(systemName: symbol)
        }
        .font(.caption2.weight(.semibold))
        .textCase(.uppercase)
        .foregroundStyle(WidgetColors.mint)
    }
}

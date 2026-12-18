import SwiftUI

/// The look of the «Батл» tab: dark, like the site's arena (src/components/battle/battle.css)
/// and the prototype's artboard «2. Батл». The rest of the app is light.
enum BattleTheme {
    static let background = Color(red: 0.043, green: 0.071, blue: 0.086)   // #0B1216
    static let accent = Color(red: 0.122, green: 0.639, blue: 0.663)       // #1FA3A9
    static let accentSoft = Color(red: 0.498, green: 0.839, blue: 0.851)   // #7FD6D9
    /// The filled button: dark enough for its white label (5.3:1), unlike the page's tint.
    static let button = Color(red: 0.071, green: 0.471, blue: 0.490)       // #12787D
    static let gold = Color(red: 0.910, green: 0.773, blue: 0.416)         // #E8C56A
    static let card = Color.white.opacity(0.08)
    static let stroke = Color.white.opacity(0.14)
    static let secondaryText = Color.white.opacity(0.68)
}

extension View {
    /// A screen of the tab: the dark page, light text, the bars in the dark scheme.
    func battleScreen() -> some View {
        self
            .background(BattleTheme.background.ignoresSafeArea())
            .scrollContentBackground(.hidden)
            .environment(\.colorScheme, .dark)
            .foregroundStyle(.white)
            .tint(BattleTheme.accentSoft)
            .toolbarColorScheme(.dark, for: .navigationBar, .tabBar)
            .toolbarBackground(BattleTheme.background, for: .navigationBar)
            // The bar takes the dark scheme (a white title) only over a visible background.
            .toolbarBackground(.visible, for: .navigationBar)
    }
}

/// A card on the dark page.
struct BattleCard<Content: View>: View {
    var padding: CGFloat = Theme.Space.l
    var highlighted = false
    @ViewBuilder var content: () -> Content

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: Theme.Radius.card, style: .continuous)
        content()
            .padding(padding)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(highlighted ? BattleTheme.accent.opacity(0.22) : BattleTheme.card, in: shape)
            .overlay { shape.stroke(highlighted ? BattleTheme.accent.opacity(0.6) : BattleTheme.stroke, lineWidth: 0.5) }
    }
}

/// A title over a block of the dark page.
struct BattleHeader: View {
    let key: String
    var body: some View {
        Text(BT.s(key))
            .font(.title3.weight(.semibold))
            .accessibilityAddTraits(.isHeader)
            .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// A text field of the tab's forms.
struct BattleField<Content: View>: View {
    let label: String
    var hint: String?
    @ViewBuilder var content: () -> Content

    var body: some View {
        VStack(alignment: .leading, spacing: Theme.Space.xs) {
            Text(label).font(.subheadline.weight(.semibold))
            content()
                .padding(.horizontal, Theme.Space.m)
                .frame(minHeight: 48)
                .background(Color.white.opacity(0.06), in: RoundedRectangle(cornerRadius: Theme.Radius.control, style: .continuous))
                .overlay {
                    RoundedRectangle(cornerRadius: Theme.Radius.control, style: .continuous)
                        .stroke(BattleTheme.stroke, lineWidth: 0.5)
                }
            if let hint {
                Text(hint).font(.footnote).foregroundStyle(BattleTheme.secondaryText)
            }
        }
    }
}

/// A switch with a long label: the whole row is the control (44 pt and more).
struct BattleCheck: View {
    let label: String
    @Binding var isOn: Bool

    var body: some View {
        Toggle(isOn: $isOn) {
            Text(label).font(.callout).fixedSize(horizontal: false, vertical: true)
        }
        .frame(minHeight: 44)
    }
}

/// A red line under a form.
struct BattleProblem: View {
    let text: String?
    var body: some View {
        if let text {
            Label(text, systemImage: "exclamationmark.triangle.fill")
                .font(.callout)
                .foregroundStyle(Color(red: 1, green: 0.55, blue: 0.5))
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityAddTraits(.isStaticText)
        }
    }
}

// MARK: - Texts

/// The tab's texts: Battle.strings in ru, en and ky.
enum BT {
    static let table = "Battle"

    static func s(_ key: String) -> String {
        Bundle.main.localizedString(forKey: key, value: nil, table: table)
    }

    /// A text with blanks: «%@» in order, or «%1$@», «%2$@».
    static func f(_ key: String, _ args: String...) -> String {
        String(format: s(key), arguments: args.map { $0 as CVarArg })
    }

    static func has(_ key: String) -> Bool { s(key) != key }

    /// A rule's text with its params, as the site's ruleLabel fills it:
    /// «{min_days}» → 2, «{places}» → «300 / 150 / 75».
    static func put(_ key: String, _ params: [String: JSONValue]?) -> String {
        var text = s(key)
        for (name, value) in params ?? [:] {
            if let label = value.label { text = text.replacingOccurrences(of: "{\(name)}", with: label) }
        }
        return text
    }

    private static var locale: Locale { Locale(identifier: AppConfig.language) }

    /// 12840 → «12 840».
    static func number(_ value: Int) -> String {
        let formatter = NumberFormatter()
        formatter.numberStyle = .decimal
        formatter.locale = locale
        return formatter.string(from: NSNumber(value: value)) ?? String(value)
    }

    static func xp(_ value: Int) -> String { f("xp.amount", number(value)) }

    static let bishkek = TimeZone(identifier: "Asia/Bishkek") ?? TimeZone(secondsFromGMT: 6 * 3600)!

    /// A moment or a day of the server as a date in Bishkek: «17 декабря 2026».
    static func date(_ iso: String?, time: Bool = false) -> String {
        guard let iso, let date = BattleDates.parse(iso) else { return iso ?? "" }
        return self.date(date, time: time)
    }

    static func date(_ date: Date, time: Bool = false, zone: TimeZone = bishkek) -> String {
        let formatter = DateFormatter()
        formatter.locale = locale
        formatter.timeZone = zone
        formatter.dateStyle = .long
        formatter.timeStyle = time ? .short : .none
        return formatter.string(from: date)
    }

    /// «11:42» on the phone's clock.
    static func time(_ date: Date) -> String {
        let formatter = DateFormatter()
        formatter.locale = locale
        formatter.dateStyle = .none
        formatter.timeStyle = .short
        return formatter.string(from: date)
    }

    /// «5 мин назад».
    static func ago(_ iso: String, now: Date = Date()) -> String {
        guard let date = BattleDates.parse(iso) else { return "" }
        let minutes = Int(now.timeIntervalSince(date) / 60)
        if minutes < 1 { return s("live.justNow") }
        if minutes < 60 { return f("live.minAgo", String(minutes)) }
        if minutes < 60 * 24 { return f("live.hourAgo", String(minutes / 60)) }
        return f("live.dayAgo", String(minutes / (60 * 24)))
    }
}

enum BattleDates {
    /// «2026-12-07T10:00:00.123456+00:00», «2026-12-07T10:00:00Z» or «2026-12-07»
    /// (a day in Bishkek).
    static func parse(_ raw: String) -> Date? {
        if raw.count == 10 { return day(raw) }
        let plain = raw.replacingOccurrences(of: #"\.\d+"#, with: "", options: .regularExpression)
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime]
        return formatter.date(from: plain)
    }

    private static func dayFormatter() -> DateFormatter {
        let formatter = DateFormatter()
        formatter.calendar = Calendar(identifier: .gregorian)
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = BT.bishkek
        formatter.dateFormat = "yyyy-MM-dd"
        return formatter
    }

    static func day(_ raw: String) -> Date? { dayFormatter().date(from: raw) }

    /// The day of a moment in Bishkek, «2026-12-17»: what the server compares a hike's date with.
    static func bishkekDay(_ date: Date) -> String { dayFormatter().string(from: date) }

    /// Whole days until a moment (0 on the last day), as the site's countdown counts them.
    static func daysLeft(until iso: String, now: Date = Date()) -> Int? {
        guard let end = parse(iso) else { return nil }
        return max(0, Int((end.timeIntervalSince(now) / 86_400).rounded(.down)))
    }
}

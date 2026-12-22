import Foundation

/// What the person has typed into «Личные данные».
struct TravellerDraft: Equatable, Sendable {
    var firstName = ""
    var lastName = ""
    var nick = ""
    var city = ""
    var bio = ""
    var phone = ""
    var cover = TravellerCover.teal

    init() {}

    /// The form as it opens. An account made with Telegram or Google may have
    /// only one name: it is split, as on the site.
    init(_ profile: ProfileSummary) {
        let parts = (profile.name ?? "").trimmed.split(whereSeparator: \.isWhitespace).map(String.init)
        firstName = profile.first_name ?? parts.first ?? ""
        lastName = profile.last_name ?? parts.dropFirst().joined(separator: " ")
        nick = profile.username ?? ""
        city = profile.city ?? ""
        bio = profile.bio ?? ""
        phone = profile.phone ?? ""
        cover = TravellerCover(profile.cover)
    }

    /// As it is sent: without spaces around, the nickname in small letters and without «@».
    var clean: TravellerDraft {
        var draft = self
        draft.firstName = firstName.trimmed
        draft.lastName = lastName.trimmed
        draft.nick = TravellerRules.nick(nick)
        draft.city = city.trimmed
        draft.bio = bio.trimmed
        draft.phone = phone.trimmed
        return draft
    }
}

enum TravellerField: Hashable { case firstName, lastName, nick, city, bio, phone }

enum TravellerProblem: String, Equatable {
    case required, firstNameLong, lastNameLong, nickInvalid, nickTaken, cityLong, bioLong, phoneInvalid
}

/// The checks of save_my_profile(), said before the form is sent.
enum TravellerRules {
    static let nameMax = 60
    static let cityMax = 60
    static let bioMax = 500
    static let nickMax = 32
    static let passwordMin = 8

    /// username_normalize() of the database.
    static func nick(_ typed: String) -> String {
        let text = typed.trimmed.lowercased()
        return text.hasPrefix("@") ? String(text.dropFirst()) : text
    }

    static func isNick(_ nick: String) -> Bool {
        nick.range(of: "^[a-z0-9_]{5,32}$", options: .regularExpression) != nil
    }

    /// Characters as the database counts them (char_length): an emoji may be several.
    static func count(_ text: String) -> Int { text.trimmed.unicodeScalars.count }

    static func validate(_ typed: TravellerDraft) -> [TravellerField: TravellerProblem] {
        let draft = typed.clean
        var problems: [TravellerField: TravellerProblem] = [:]
        if draft.firstName.isEmpty { problems[.firstName] = .required }
        else if count(draft.firstName) > nameMax { problems[.firstName] = .firstNameLong }
        if draft.lastName.isEmpty { problems[.lastName] = .required }
        else if count(draft.lastName) > nameMax { problems[.lastName] = .lastNameLong }
        if draft.nick.isEmpty { problems[.nick] = .required }
        else if !isNick(draft.nick) { problems[.nick] = .nickInvalid }
        if count(draft.city) > cityMax { problems[.city] = .cityLong }
        if count(draft.bio) > bioMax { problems[.bio] = .bioLong }
        if !draft.phone.isEmpty, !ContactRules.isPhone(draft.phone) { problems[.phone] = .phoneInvalid }
        return problems
    }

    /// The field a refusal of the database is about, by its hint.
    static func refusal(_ code: String) -> (field: TravellerField, problem: TravellerProblem)? {
        switch code {
        case "invalid_first_name": (.firstName, .firstNameLong)
        case "invalid_last_name": (.lastName, .lastNameLong)
        case "username_invalid": (.nick, .nickInvalid)
        case "username_taken": (.nick, .nickTaken)
        case "invalid_city": (.city, .cityLong)
        case "invalid_bio": (.bio, .bioLong)
        case "invalid_phone": (.phone, .phoneInvalid)
        default: nil
        }
    }

    // MARK: Addresses

    /// The address an account made with Telegram or WhatsApp gets: not the person's own.
    static func isServiceEmail(_ email: String) -> Bool { email.lowercased().hasSuffix("@users.tourricon.app") }

    /// «Скрыть e-mail» of the sign-in with Apple.
    static func isRelayEmail(_ email: String) -> Bool { email.lowercased().hasSuffix("@privaterelay.appleid.com") }

    // MARK: Password

    enum PasswordProblem: String, Equatable { case currentRequired, short, same, mismatch, wrongCurrent }
    enum PasswordField: Hashable { case current, next, again }

    static func password(current: String, next: String, again: String) -> [PasswordField: PasswordProblem] {
        var problems: [PasswordField: PasswordProblem] = [:]
        if current.isEmpty { problems[.current] = .currentRequired }
        if next.count < passwordMin { problems[.next] = .short }
        else if next == current { problems[.next] = .same }
        if again != next { problems[.again] = .mismatch }
        return problems
    }

    // MARK: Deletion

    /// The typed word is the one asked for, in any case and with spaces around.
    static func confirms(_ typed: String, word: String) -> Bool {
        !word.isEmpty && typed.trimmed.lowercased() == word.lowercased()
    }

    // MARK: Telegram

    /// https://t.me/<bot>?start=<token>: the person presses «Start», the bot links the chat.
    static func botLink(_ bot: String, token: String) -> URL? {
        let name = bot.hasPrefix("@") ? String(bot.dropFirst()) : bot
        return URL(string: "https://t.me/\(name)?start=\(token)")
    }
}

/// The square cut out of a picked photo: where the photo stands under the
/// round window, and how much it is enlarged. Points of the window.
struct PhotoCrop: Equatable {
    static let maxZoom: CGFloat = 4

    /// The photo's own size and the window's side.
    let photo: CGSize
    private(set) var side: CGFloat
    private(set) var zoom: CGFloat = 1
    /// The photo's middle from the window's middle.
    private(set) var offset: CGSize = .zero

    init(photo: CGSize, side: CGFloat) {
        self.photo = photo
        self.side = side
    }

    /// The photo as drawn: at no zoom its short side fills the window.
    var size: CGSize {
        let scale = side / max(1, min(photo.width, photo.height)) * zoom
        return CGSize(width: photo.width * scale, height: photo.height * scale)
    }

    /// The window has another side: a sheet that opens starts from nothing. The
    /// same part of the photo stays in it.
    mutating func fit(side: CGFloat) {
        guard side > 0, side != self.side else { return }
        let ratio = self.side > 0 ? side / self.side : 0
        self.side = side
        move(to: CGSize(width: offset.width * ratio, height: offset.height * ratio))
    }

    /// Moves the photo; the window never sees past its edge.
    mutating func move(to offset: CGSize) {
        let (x, y) = (max(0, (size.width - side) / 2), max(0, (size.height - side) / 2))
        self.offset = CGSize(width: min(x, max(-x, offset.width)), height: min(y, max(-y, offset.height)))
    }

    /// Enlarges around the middle of the window: the same point stays under it.
    mutating func enlarge(to zoom: CGFloat) {
        let next = min(Self.maxZoom, max(1, zoom))
        let ratio = next / self.zoom
        self.zoom = next
        move(to: CGSize(width: offset.width * ratio, height: offset.height * ratio))
    }

    /// Where to draw the photo in a square picture of `output` pixels.
    func frame(output: CGFloat) -> CGRect {
        let k = output / side
        return CGRect(
            x: ((side - size.width) / 2 + offset.width) * k, y: ((side - size.height) / 2 + offset.height) * k,
            width: size.width * k, height: size.height * k
        )
    }
}

// MARK: - Words

enum AccountText {
    static let table = "Account"

    static func s(_ key: String) -> String {
        Bundle.main.localizedString(forKey: key, value: nil, table: table)
    }

    static func s(_ key: String, _ values: [String: String]) -> String {
        values.reduce(s(key)) { $0.replacingOccurrences(of: "{\($1.key)}", with: $1.value) }
    }

    /// The words for a refusal: of the database by its code or its hint, of
    /// the sign-in service by its code.
    static func failure(_ error: Error) -> String {
        if RpcFailure.isOffline(error) { return s("error.offline") }
        for code in ToursFailure.codes(error) + SignInFailure.codes(error) {
            let key = "error.\(code)"
            let text = s(key)
            if text != key { return text }
        }
        return s("error.generic")
    }
}

import Foundation

/// Whose things this phone keeps. The sections keep copies of a person's
/// trips, chats and drafts; those go when this person is no longer the one
/// signed in, however it came: «Выйти» in the app or on a page of the site,
/// the account deleted, the session ended by the server.
///
/// The id is kept between launches and changed only after the cleaning: one
/// that was cut short (the app was closed) is done again at the next launch.
struct PhoneOwner {
    static let key = "tourricon.phoneOwner"
    var defaults = UserDefaults.standard

    var person: String? { defaults.string(forKey: Self.key) }

    func change(to person: String?, forget: () -> Void) {
        let before = self.person
        guard before != person else { return }
        if before != nil { forget() }
        defaults.set(person, forKey: Self.key)
    }
}

extension UserDefaults {
    /// Drops what a section keeps per account, whoever's it is.
    func removeKeys(startingWith prefix: String) {
        for key in dictionaryRepresentation().keys where key.hasPrefix(prefix) { removeObject(forKey: key) }
    }
}

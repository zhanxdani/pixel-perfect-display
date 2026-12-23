import Foundation
import Supabase
import Testing
import UIKit
@testable import Tourricon

/// The person's own account (docs/ios-profile.md): the form of «Личные
/// данные», the photo's crop, the password, the word that deletes the account.
@Suite struct ProfileTests {
    private func profile(_ json: String) throws -> ProfileSummary {
        try JSONDecoder().decode(ProfileSummary.self, from: Data(json.utf8))
    }

    private func draft(_ change: (inout TravellerDraft) -> Void = { _ in }) -> TravellerDraft {
        var draft = TravellerDraft()
        draft.firstName = "Айгуль"
        draft.lastName = "Тестова"
        draft.nick = "aigul"
        change(&draft)
        return draft
    }

    // MARK: Personal details

    /// An account made with Telegram has one name; the form splits it as the site does.
    @Test func theFormOpensWithWhatIsKnown() throws {
        let telegram = TravellerDraft(try profile(#"{"id": "u", "name": "Айгуль Тестова кызы", "cover": "gold"}"#))
        #expect(telegram.firstName == "Айгуль")
        #expect(telegram.lastName == "Тестова кызы")
        #expect(telegram.cover == .gold)

        let full = TravellerDraft(try profile(
            #"{"id": "u", "name": "x", "first_name": "Нур", "last_name": "Асан", "bio": "Горы", "phone": "+996555123456", "city": "Ош", "cover": "other"}"#
        ))
        #expect([full.firstName, full.lastName, full.bio, full.phone, full.city] == ["Нур", "Асан", "Горы", "+996555123456", "Ош"])
        #expect(full.cover == .teal)
    }

    @Test func aProfileIsCompleteWithNamesNicknameAndPhoto() throws {
        let whole = #"{"id": "u", "first_name": "А", "last_name": "Б", "username": "aigul", "avatar_url": "https://x/y.jpg"}"#
        #expect(try profile(whole).isComplete)
        #expect(try !profile(whole.replacingOccurrences(of: "https://x/y.jpg", with: "")).isComplete)
        #expect(try !profile(#"{"id": "u", "name": "Айгуль"}"#).isComplete)
    }

    @Test func whatIsTypedIsSentClean() {
        let clean = draft { $0.firstName = "  Айгуль "; $0.nick = " @Aigul_Travels "; $0.city = " " }.clean
        #expect(clean.firstName == "Айгуль")
        #expect(clean.nick == "aigul_travels")
        #expect(clean.city.isEmpty)
        // Spaces around are not a change to save.
        #expect(draft { $0.nick = "@AIGUL" }.clean == draft().clean)
    }

    @Test func theFormSaysWhatToCorrect() {
        #expect(TravellerRules.validate(draft()).isEmpty)
        let empty = TravellerRules.validate(TravellerDraft())
        #expect(empty == [.firstName: .required, .lastName: .required, .nick: .required])

        let long = String(repeating: "я", count: 61)
        let wrong = TravellerRules.validate(draft {
            $0.firstName = long; $0.lastName = long; $0.nick = "айгуль"; $0.city = long
            $0.bio = String(repeating: "я", count: 501); $0.phone = "12"
        })
        #expect(wrong == [
            .firstName: .firstNameLong, .lastName: .lastNameLong, .nick: .nickInvalid, .city: .cityLong,
            .bio: .bioLong, .phone: .phoneInvalid,
        ])
        #expect(TravellerRules.validate(draft { $0.bio = String(repeating: "я", count: 500); $0.phone = "+996 555 123 456" }).isEmpty)
    }

    @Test(arguments: [("aigul", true), ("aig", false), ("aigul-t", false), ("a_1_2", true), (String(repeating: "a", count: 33), false)])
    func nicknames(nick: String, isRight: Bool) { #expect(TravellerRules.isNick(nick) == isRight) }

    @Test func aRefusalOfTheDatabaseGoesToItsField() {
        #expect(TravellerRules.refusal("username_taken")?.field == .nick)
        #expect(TravellerRules.refusal("username_taken")?.problem == .nickTaken)
        #expect(TravellerRules.refusal("invalid_phone")?.field == .phone)
        #expect(TravellerRules.refusal("blocked") == nil)
    }

    /// An empty «О себе» and phone are erased on purpose; the city is erased by an empty text.
    @Test func whatIsLeftOutOfTheRequest() throws {
        let body = try JSONEncoder().encode(SaveMyProfile(
            first_name: "А", last_name: "Б", username: "aigul", bio: nil, phone: nil, city: "", cover: "lake"
        ))
        let sent = try #require(try JSONSerialization.jsonObject(with: body) as? [String: String])
        #expect(sent == ["first_name": "А", "last_name": "Б", "username": "aigul", "city": "", "cover": "lake"])
    }

    @MainActor @Test func aSavedFormHasNothingToSave() async throws {
        let model = TravellerDetailsModel(sample: try profile(
            #"{"id": "u", "first_name": "Айгуль", "last_name": "Тестова", "username": "aigul"}"#
        ))
        #expect(!model.isChanged)
        model.draft.nick = "a"
        #expect(model.isChanged)
        #expect(await !model.save(userID: "u"))
        #expect(model.words(.nick) != nil)
        #expect(model.refusals == 1)
        model.draft.nick = "@Aigul_2"
        model.edited(.nick)
        #expect(model.words(.nick) == nil)
        #expect(await model.save(userID: "u"))
        #expect(!model.isChanged)
        #expect(model.draft.nick == "aigul_2")
    }

    // MARK: The photo

    @Test func theCropNeverLeavesThePhoto() {
        // A lying photo twice as wide as the window: it may go only sideways.
        var crop = PhotoCrop(photo: CGSize(width: 2000, height: 1000), side: 300)
        #expect(crop.size == CGSize(width: 600, height: 300))
        crop.move(to: CGSize(width: 1000, height: 50))
        #expect(crop.offset == CGSize(width: 150, height: 0))

        // Zooming in keeps the point under the middle, zooming out comes back inside.
        crop.move(to: CGSize(width: 100, height: 0))
        crop.enlarge(to: 2)
        #expect(crop.offset == CGSize(width: 200, height: 0))
        crop.enlarge(to: 0.2)
        #expect(crop.zoom == 1)
        #expect(crop.offset == CGSize(width: 100, height: 0))
        crop.enlarge(to: 99)
        #expect(crop.zoom == PhotoCrop.maxZoom)
    }

    /// A sheet is laid out at no size first: the photo must not stay at nothing.
    @Test func theCropGrowsWithItsWindow() {
        var crop = PhotoCrop(photo: CGSize(width: 2000, height: 1000), side: 0)
        crop.fit(side: 0)
        crop.fit(side: 300)
        #expect(crop.size == CGSize(width: 600, height: 300))
        #expect(crop.offset == .zero)
        crop.move(to: CGSize(width: 100, height: 0))
        crop.fit(side: 150)
        #expect(crop.size == CGSize(width: 300, height: 150))
        #expect(crop.offset == CGSize(width: 50, height: 0))
    }

    @Test func thePictureIsWhatTheWindowShows() throws {
        var crop = PhotoCrop(photo: CGSize(width: 200, height: 100), side: 100)
        #expect(crop.frame(output: 512) == CGRect(x: -256, y: 0, width: 1024, height: 512))
        // To the left edge of the photo.
        crop.move(to: CGSize(width: 50, height: 0))
        #expect(crop.frame(output: 512) == CGRect(x: 0, y: 0, width: 1024, height: 512))

        let format = UIGraphicsImageRendererFormat()
        format.scale = 3
        let photo = UIGraphicsImageRenderer(size: CGSize(width: 200, height: 100), format: format).image { context in
            UIColor.red.setFill()
            context.fill(CGRect(x: 0, y: 0, width: 200, height: 100))
        }
        let picture = try #require(PhotoCropSheet.picture(of: photo, crop: crop).flatMap(UIImage.init(data:)))
        #expect(picture.size == CGSize(width: 512, height: 512))
    }

    @Test func aPhotoLiesInTheOwnersFolder() {
        #expect(AvatarStore.path(userID: "u-1", now: Date(timeIntervalSince1970: 1_700_000_000.5)) == "u-1/1700000000500.jpg")
    }

    // MARK: Addresses, password, deletion

    @Test func anAddressOfTheServiceIsNotThePersons() {
        #expect(TravellerRules.isServiceEmail("tg-1@Users.Tourricon.app"))
        #expect(!TravellerRules.isServiceEmail("aigul@example.com"))
        #expect(TravellerRules.isRelayEmail("x@privaterelay.appleid.com"))
    }

    @Test func aNewPasswordIsChecked() {
        #expect(TravellerRules.password(current: "", next: "1234567", again: "1") == [
            .current: .currentRequired, .next: .short, .again: .mismatch,
        ])
        #expect(TravellerRules.password(current: "same-same", next: "same-same", again: "same-same") == [.next: .same])
        #expect(TravellerRules.password(current: "old", next: "new-password", again: "new-password").isEmpty)
    }

    @Test func theAccountIsDeletedOnlyByTheWord() {
        #expect(TravellerRules.confirms(" Удалить ", word: "удалить"))
        #expect(!TravellerRules.confirms("удали", word: "удалить"))
        #expect(!TravellerRules.confirms("", word: ""))
    }

    // MARK: Telegram and privacy

    @Test func theBotOpensWithTheToken() {
        #expect(TravellerRules.botLink("@TourriconBot", token: "abc")?.absoluteString == "https://t.me/TourriconBot?start=abc")
        #expect(TravellerRules.botLink("TourriconBot", token: "abc")?.absoluteString == "https://t.me/TourriconBot?start=abc")
    }

    @Test func aSwitchNeedsAWayToWrite() throws {
        let json = """
        {"linked": true, "bot_can_message": false, "bot_blocked": false, "telegram_username": null, "notify_bookings": true,
         "notify_social": false, "notify_ops": null, "notify_email": true, "telegram_only_login": true, "bot_username": "TourriconBot"}
        """
        let status = try JSONDecoder().decode(TelegramStatus.self, from: Data(json.utf8))
        #expect(MessengersModel.isOn(.ops, in: status) == nil)
        #expect(MessengersModel.isOn(.bookings, in: status) == true)
        #expect(!MessengersModel.isAvailable(.bookings, in: status))
        // Letters have nowhere to go: the account has no address of its own.
        #expect(!MessengersModel.isAvailable(.email, in: status))
    }

    @Test func theWholePrivacyIsSent() throws {
        var privacy = TravellerPrivacy()
        privacy.reviews = "only_me"
        privacy.who_can_add = "nobody"
        let body = try JSONEncoder().encode(SaveProfilePrivacy(privacy))
        let sent = try #require(try JSONSerialization.jsonObject(with: body) as? [String: String])
        #expect(sent.count == 7)
        #expect(sent["p_reviews"] == "only_me")
        #expect(sent["p_who_can_add"] == "nobody")
        #expect(sent["p_wishlist"] == "friends")
        // The first choice has no «Достижения»: the function does not know them.
        let first = try JSONSerialization.jsonObject(with: try JSONEncoder().encode(CompleteSocialOnboarding(privacy))) as? [String: String]
        #expect(first?.count == 6)
    }

    // MARK: Words

    @Test func aRefusalIsSaidInWords() {
        let open = PostgrestError(hint: "tourist_open_bookings", code: "42501", message: "tourist_open_bookings: Сначала отмените")
        #expect(AccountText.failure(open) == AccountText.s("error.tourist_open_bookings"))
        // Why an account is not deleted: requests for a stay, on either side.
        for hint in ["hotel_open_requests", "hotel_host_open_requests"] {
            let stay = PostgrestError(hint: hint, code: "42501", message: "\(hint): Сначала закройте")
            #expect(AccountText.failure(stay) == AccountText.s("error.\(hint)"))
            #expect(AccountText.s("error.\(hint)") != "error.\(hint)")
        }
        #expect(AccountText.failure(URLError(.notConnectedToInternet)) == AccountText.s("error.offline"))
        #expect(AccountText.failure(PostgrestError(message: "what")) == AccountText.s("error.generic"))
        #expect(AccountText.s("error.generic") != "error.generic")
    }

    @Test func everyWordIsInEveryLanguage() throws {
        func words(_ language: String) throws -> [String: String] {
            let path = try #require(Bundle.main.path(forResource: "Account", ofType: "strings", inDirectory: nil, forLocalization: language))
            return try #require(NSDictionary(contentsOfFile: path) as? [String: String])
        }
        let ru = try words("ru")
        for language in ["en", "ky"] {
            let other = try words(language)
            #expect(Set(other.keys) == Set(ru.keys))
            for (key, text) in ru { #expect(text.contains("{") == (other[key] ?? "").contains("{"), "\(language) \(key)") }
        }
        // Keys put together from the values of the code.
        let fields: [TravellerProblem] = [
            .required, .firstNameLong, .lastNameLong, .nickInvalid, .nickTaken, .cityLong, .bioLong, .phoneInvalid,
        ]
        let passwords: [TravellerRules.PasswordProblem] = [.currentRequired, .short, .same, .mismatch, .wrongCurrent]
        let keys = fields.map { "details.problem.\($0.rawValue)" } + passwords.map { "password.problem.\($0.rawValue)" }
            + TravellerCover.allCases.map { "cover.\($0.rawValue)" }
            + TravellerPrivacy.sections.map { "privacy.section.\($0.name)" }
            + TravellerPrivacy.audiences.map { "privacy.audience.\($0)" } + TravellerPrivacy.whoCanAdd.map { "privacy.who.\($0)" }
            + MessengersModel.Channel.allCases.flatMap { ["telegram.channel.\($0.rawValue)", "telegram.channel.\($0.rawValue).text"] }
        for key in keys { #expect(ru[key] != nil, "\(key)") }
    }
}

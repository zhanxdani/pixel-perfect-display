import AuthenticationServices
import Foundation
import Testing
@testable import Tourricon

/// What the App Store asks of the app (docs/ios-app-store.md): Sign in with
/// Apple, a report of a review, whose contest it is, a way to reach us.
struct AppStoreTests {
    // MARK: Sign in with Apple

    @Test func appleIsGivenTheHashOfTheNonce() {
        // SHA-256 of "abc": Supabase Auth compares it with the token's own.
        #expect(SignInNonce.hash("abc") == "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad")
        let request = AppleSignIn.Request()
        let asked = ASAuthorizationAppleIDProvider().createRequest()
        request.fill(asked)
        #expect(asked.nonce == SignInNonce.hash(request.nonce))
        #expect(asked.nonce != request.nonce)
        #expect(asked.requestedScopes == [.fullName, .email])
        #expect(AppleSignIn.Request().nonce != request.nonce)
        #expect(request.nonce.count == 48)
    }

    /// A build without Google's client id has no request to look at.
    @Test(.enabled(if: !AppConfig.googleClientID.isEmpty)) func googleKeepsTheSameRule() throws {
        let request = try GoogleSignIn.Request()
        let nonce = URLComponents(url: request.url, resolvingAgainstBaseURL: false)?
            .queryItems?.first { $0.name == "nonce" }?.value
        #expect(nonce == SignInNonce.hash(request.nonce))
    }

    @Test func applesAnswerIsRead() throws {
        var name = PersonNameComponents()
        name.givenName = " Айгүл "
        name.familyName = "Осмонова"
        let answer = try AppleSignIn.Answer(person: "001", idToken: Data("token".utf8), code: Data("code".utf8), name: name)
        #expect(answer.idToken == "token" && answer.code == "code")
        #expect(answer.name == AppleSignIn.Name(given: "Айгүл", family: "Осмонова"))

        // Every sign-in but the first: no name. The code may be missing too.
        let next = try AppleSignIn.Answer(person: "001", idToken: Data("token".utf8), code: nil, name: PersonNameComponents())
        #expect(next.name == nil && next.code == nil)

        #expect(throws: AppleSignIn.Failure.noAnswer) {
            try AppleSignIn.Answer(person: "001", idToken: nil, code: Data("code".utf8), name: name)
        }
        #expect(throws: AppleSignIn.Failure.noAnswer) {
            try AppleSignIn.Answer(person: "001", idToken: Data(), code: nil, name: nil)
        }
    }

    @Test func oneOfTheTwoNamesIsEnough() {
        #expect(AppleSignIn.Name(given: "Айгүл", family: nil)?.last == "")
        #expect(AppleSignIn.Name(given: " ", family: "\n") == nil)
        #expect(AppleSignIn.Name(given: nil, family: nil) == nil)
    }

    @Test func theNameIsKeptUntilTheServerHasIt() throws {
        let suite = "AppStoreTests.name"
        let defaults = try #require(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        let shelf = AppleSignIn.NameShelf(defaults: defaults)
        let name = try #require(AppleSignIn.Name(given: "Айгүл", family: "Осмонова"))
        #expect(shelf.name(of: "001") == nil)
        shelf.keep(name, of: "001")
        #expect(shelf.name(of: "001") == name)
        // Another person's Apple account on the same phone does not get it.
        #expect(shelf.name(of: "002") == nil)
        shelf.clear()
        #expect(shelf.name(of: "001") == nil)
    }

    @Test func aHiddenAddressIsNotOfferedForTheBooking() {
        #expect(BookingForm.contactEmail("aigul@example.com") == "aigul@example.com")
        #expect(BookingForm.contactEmail("x7@privaterelay.appleid.com") == "")
        #expect(BookingForm.contactEmail("tg1@users.tourricon.app") == "")
        #expect(BookingForm.contactEmail(nil) == "")
    }

    // MARK: A report of a review

    @Test func aReportHasAReasonAndOtherIsExplained() {
        var draft = ReviewReportDraft()
        #expect(draft.problem == "error.invalid_reason")
        draft.reason = "spam"
        #expect(draft.problem == nil && draft.text == nil)
        draft.reason = "other"
        draft.comment = "  \n"
        #expect(draft.problem == "error.comment_required")
        draft.comment = " Это не отзыв "
        #expect(draft.problem == nil && draft.text == "Это не отзыв")
        draft.comment = String(repeating: "а", count: 1200)
        #expect(draft.text?.count == ReviewReportDraft.commentMax)
        for reason in ReviewReportDraft.reasons {
            #expect(ReviewText.string("report.reason.\(reason)") != "report.reason.\(reason)")
        }
    }

    @Test func theReportIsSentUnderTheServersNames() throws {
        let sent = try JSONSerialization.jsonObject(
            with: JSONEncoder().encode(ReportReview(_review_id: "7", _reason: "other", _comment: "Не о туре"))
        ) as? [String: String]
        #expect(sent == ["_review_id": "7", "_reason": "other", "_comment": "Не о туре"])
    }

    // MARK: Articles

    @Test func nothingIsPromisedWhileThereAreNoArticles() {
        #expect(HikeGuidesState().neverLoaded)
        #expect(!HikeGuidesState(syncedAt: Date()).neverLoaded)
        #expect(!HikeGuidesState(missingOnServer: true).neverLoaded)
    }

    @Test func nobodyIsInvitedToABattleThatIsNotOn() throws {
        #expect(!Battle.closed.running)
        let off = try JSONDecoder().decode(Battle.self, from: Data(#"{"open":false}"#.utf8))
        #expect(!off.running)
        // On, but no season was ever made.
        #expect(!Battle(open: true).running)
        #expect(BattleSamples.battle.running)
    }

    // MARK: Words and files

    private func words(_ table: String, _ language: String) throws -> [String: String] {
        let path = try #require(Bundle.main.path(forResource: table, ofType: "strings", inDirectory: nil, forLocalization: language))
        return try #require(NSDictionary(contentsOfFile: path) as? [String: String])
    }

    @Test func theSignInAndTheContestSayWhatAppleAsks() throws {
        let ru = try words("Auth", "ru")
        for language in ["ru", "en", "ky"] {
            let auth = try words("Auth", language)
            #expect(Set(auth.keys) == Set(ru.keys))
            let legal = try AttributedString(markdown: #require(auth["auth.legal"]))
            #expect(legal.runs.compactMap(\.link?.path) == ["/terms", "/privacy"])
            let contest = try #require(try words("Battle", language)["contest.apple"])
            #expect(contest.contains("Apple") && contest.contains("Tourricon"))
        }
    }

    @Test func supportCanBeReached() {
        #expect(Support.emailURL?.absoluteString == "mailto:support@tourricon.com")
        #expect(Support.phoneURL?.absoluteString == "tel:+996222900800")
    }

    @Test func thePrivacyManifestNamesWhatIsCollected() throws {
        let url = try #require(Bundle.main.url(forResource: "PrivacyInfo", withExtension: "xcprivacy"))
        let manifest = try #require(NSDictionary(contentsOf: url) as? [String: Any])
        #expect(manifest["NSPrivacyTracking"] as? Bool == false)
        let types = try #require(manifest["NSPrivacyCollectedDataTypes"] as? [[String: Any]])
        let names = types.compactMap { $0["NSPrivacyCollectedDataType"] as? String }
        #expect(names.count == Set(names).count)
        for name in ["PreciseLocation", "PhotosorVideos", "EmailsOrTextMessages", "DeviceID", "PhoneNumber"] {
            #expect(names.contains("NSPrivacyCollectedDataType\(name)"))
        }
        #expect(types.allSatisfy { $0["NSPrivacyCollectedDataTypeTracking"] as? Bool == false })
    }
}

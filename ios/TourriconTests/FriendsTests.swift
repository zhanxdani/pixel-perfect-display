import CoreImage
import Foundation
import Supabase
import Testing
@testable import Tourricon

/// «Друзья» (docs/ios-friends.md): how the lists change, what is said and what is read.
struct FriendsTests {
    private func person(_ id: String, _ name: String = "Имя", nick: String? = "nick") -> FriendPerson {
        FriendPerson(id: id, username: nick, name: name)
    }

    // MARK: The lists

    @Test func anAcceptedRequestBecomesAFriend() {
        var book = FriendBook(incoming: [person("1", "Нурлан"), person("2")], friends: [person("3", "Айгуль"), person("4", "Эрмек")])
        book.apply(.accept, status: "accepted", to: person("1", "Нурлан"))
        #expect(book.incoming.map(\.id) == ["2"])
        #expect(book.friends.map(\.id) == ["3", "1", "4"])
        #expect(book.relation(of: person("1")) == .friend)
        #expect(book.relation(of: person("2")) == .received)
    }

    @Test func aRequestWaitsUnlessTwoMet() {
        var book = FriendBook(suggestions: [person("1")])
        book.apply(.send, status: "pending", to: person("1"))
        #expect(book.suggestions.isEmpty)
        #expect(book.relation(of: person("1")) == .sent)
        // Theirs was already on its way: both agreed.
        book.apply(.send, status: "accepted", to: person("2"))
        #expect(book.relation(of: person("2")) == .friend)
        book.apply(.cancel, status: nil, to: person("1"))
        #expect(book.relation(of: person("1")) == .none)
    }

    @Test(arguments: [FriendAction.decline, .cancel, .remove, .block])
    func whoeverIsGoneIsInNoList(_ action: FriendAction) {
        var book = FriendBook(incoming: [person("1")], outgoing: [person("1")], friends: [person("1")], suggestions: [person("1")])
        book.apply(action, status: nil, to: person("1"))
        #expect(book.isLonely)
    }

    @Test func whatWaitsIsShownFirst() {
        #expect(FriendsRules.firstTab(friends: 0, requests: 0) == .friends)
        #expect(FriendsRules.firstTab(friends: 5, requests: 1) == .friends)
        #expect(FriendsRules.firstTab(friends: 5, requests: 0) == .feed)
    }

    // MARK: Search and the link

    @Test(arguments: [("@aigul ", "aigul"), ("  Ай", "Ай"), ("@a", nil), ("", nil), ("a", nil)] as [(String, String?)])
    func whatIsSearched(_ typed: String, _ term: String?) { #expect(FriendsRules.term(typed) == term) }

    @Test func theLinkInvites() {
        #expect(FriendsRules.profilePath("aigul") == "/u/aigul")
        let link = FriendsRules.inviteURL("aigul").absoluteString
        #expect(link.hasSuffix("/u/aigul?ref=1"))
        #expect(MyCard(nil) == nil)
    }

    /// The picture is read back as a camera would read it.
    @Test func theCodeHoldsTheLink() throws {
        let link = FriendsRules.inviteURL("aigul_test")
        let code = try #require(QRPicture.make(link))
        let large = CIImage(cgImage: code).transformed(by: CGAffineTransform(scaleX: 10, y: 10).concatenating(.init(translationX: 40, y: 40)))
        let page = large.composited(over: CIImage(color: .white).cropped(to: large.extent.insetBy(dx: -40, dy: -40)))
        let detector = CIDetector(ofType: CIDetectorTypeQRCode, context: nil, options: [CIDetectorAccuracy: CIDetectorAccuracyHigh])
        let found = detector?.features(in: page).compactMap { ($0 as? CIQRCodeFeature)?.messageString }
        #expect(found == [link.absoluteString])
    }

    // MARK: What the server answers

    @Test func theListsAreRead() throws {
        let json = """
        {"incoming": [{"id": "1", "username": "nurlan", "name": "Нурлан Асанов", "first_name": "Нурлан", "avatar_url": null,
          "organizer": null, "created_at": "2026-12-01T10:00:00+00:00", "mutual": 3}],
         "outgoing": [{"id": "2", "username": "dana", "name": "Дана", "first_name": "Дана", "avatar_url": "/a.jpg",
          "organizer": {"name": "Ала-Тоо", "slug": "ala-too"}, "created_at": "2026-12-01T10:00:00+00:00"}]}
        """
        let requests = try JSONDecoder().decode(FriendRequests.self, from: Data(json.utf8))
        #expect(requests.incoming.first?.shortName == "Нурлан")
        #expect(FriendsRules.requestLine(try #require(requests.incoming.first)) == FriendsText.s("mutual", ["n": "3"]))
        #expect(FriendsRules.requestLine(try #require(requests.outgoing.first)) == "@dana")
        #expect(requests.outgoing.first?.organizer?.name == "Ала-Тоо")
        // A blocked person comes without a nickname and a full name.
        let blocked = try JSONDecoder().decode([FriendPerson].self, from: Data("""
        [{"id": "9", "name": "Бакыт", "first_name": "Бакыт", "avatar_url": null, "blocked_at": "2026-12-01T10:00:00+00:00"}]
        """.utf8))
        #expect(blocked.first?.displayName == "Бакыт")
        #expect(FriendsRules.friendLine(try #require(blocked.first)) == nil)
    }

    private func event(_ rest: String) throws -> FriendEvent {
        try JSONDecoder().decode(FriendEvent.self, from: Data("""
        {"id": "e", "created_at": "2026-12-20T10:00:00+00:00",
         "actor": {"id": "1", "username": "nurlan", "name": "Нурлан Асанов", "first_name": "Нурлан"}, \(rest)}
        """.utf8))
    }

    private let tour = #"{"id": "t", "slug": "ala-kul", "title": "Ала-Куль", "price_kgs": 9000, "cover_url": null, "region": "Иссык-Куль", "visible": true}"#

    private func words(_ event: FriendEvent) -> String? { FriendsRules.sentence(event).map { String($0.characters) } }

    @Test func anEventIsASentence() throws {
        let done = try event(#""kind": "completed", "tour": \#(tour), "month": "2026-08""#)
        #expect(words(done) == FriendsText.s("feed.completed", ["name": "Нурлан", "tour": "Ала-Куль"]))
        let one = try event(#""kind": "wish", "tours": [\#(tour)], "count": 1, "go_with": null"#)
        #expect(words(one) == FriendsText.s("feed.wishOne", ["name": "Нурлан", "tour": "Ала-Куль"]))
        let many = try event(#""kind": "wish", "tours": [\#(tour)], "count": 4, "go_with": false"#)
        #expect(words(many) == FriendsText.s("feed.wishMany", ["name": "Нурлан", "count": FriendsText.tours(4)]))
        let trip = try event(#""kind": "trip", "tour": \#(tour), "trip": {"id": "g", "code": "abc", "status": "gathering", "seats": 6, "taken": 2, "desired_date": "2027-07-05", "viewer_status": null}"#)
        #expect(trip.trip?.seats == 6)
        #expect(words(trip) != nil)
        let friends = try event(#""kind": "friends", "other": {"id": "2", "name": "Дана", "username": "dana"}"#)
        #expect(words(friends) == FriendsText.s("feed.friends", ["a": "Нурлан", "b": "Дана"]))
        // The name stands out from the sentence.
        let runs = try #require(FriendsRules.sentence(friends)).runs.filter { $0.inlinePresentationIntent == .stronglyEmphasized }
        #expect(runs.count == 2)
    }

    @Test func anEventWithoutItsSubjectIsNotShown() throws {
        #expect(words(try event(#""kind": "hologram""#)) == nil)
        #expect(words(try event(#""kind": "wish", "tours": [], "count": 0"#)) == nil)
        #expect(words(try event(#""kind": "review", "tour": null"#)) == nil)
    }

    // MARK: Words

    @Test func aMonthIsNamed() {
        #expect(FriendsText.month("2026-08") == FriendsText.s("month", ["month": FriendsText.s("month.8"), "year": "2026"]))
        #expect(FriendsText.month("2026-13") == nil)
        #expect(FriendsText.month(nil) == nil)
    }

    @Test func aRefusalIsSaidInWords() {
        let refused = PostgrestError(hint: "friend_limit", code: "54000", message: "friend_limit: Слишком много")
        #expect(FriendsText.failure(refused) == FriendsText.s("error.friend_limit"))
        #expect(FriendsText.failure(URLError(.notConnectedToInternet)) == AccountText.s("error.offline"))
        #expect(FriendsText.failure(PostgrestError(message: "what")) == AccountText.s("error.generic"))
    }

    @MainActor @Test func whatIsSaidAfterAnAction() {
        let nurlan = person("1", "Нурлан")
        #expect(FriendsModel.words(.send, status: "pending", person: nurlan) == FriendsText.s("toast.sent"))
        #expect(FriendsModel.words(.send, status: "accepted", person: nurlan) == FriendsText.s("toast.accepted", ["name": "Нурлан"]))
        // A decline is silent, for both sides.
        #expect(FriendsModel.words(.decline, status: "declined", person: nurlan) == nil)
    }

    @Test func everyWordIsInEveryLanguage() throws {
        func words(_ language: String) throws -> [String: String] {
            let path = try #require(Bundle.main.path(forResource: "Friends", ofType: "strings", inDirectory: nil, forLocalization: language))
            return try #require(NSDictionary(contentsOfFile: path) as? [String: String])
        }
        func blanks(_ text: String) -> Set<String> {
            Set(text.matches(of: /\{[a-z]+\}/).map { String($0.output) })
        }
        let ru = try words("ru")
        for language in ["en", "ky"] {
            let other = try words(language)
            #expect(Set(other.keys) == Set(ru.keys))
            for (key, text) in ru { #expect(blanks(text) == blanks(other[key] ?? ""), "\(language) \(key)") }
        }
        let keys = (1...12).map { "month.\($0)" } + ["one", "few", "many"].map { "feed.tours.\($0)" }
            + ["completed", "trip", "review", "wishOne", "wishMany", "friends"].map { "feed.\($0)" }
        for key in keys { #expect(ru[key] != nil, "\(key)") }
    }
}

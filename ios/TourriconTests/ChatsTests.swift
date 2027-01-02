import Foundation
import Testing
@testable import Tourricon

/// Messages in the outbox (Features/Chats/ChatOutbox.swift): they leave once,
/// in the order they were written. The queue is the app's own; these tests
/// send through a handler that records instead of calling the server.
@MainActor
@Suite struct ChatOutboxTests {
    private let me = "11111111-1111-4111-8111-111111111111"
    private let booking = ChatKey.booking("7E100000-0000-4000-8000-000000000001")
    private let friend = ChatKey.friend("aigerim")

    @Test func messagesLeaveOnceInTheOrderTheyWereWritten() async throws {
        let bench = OutboxTests.Bench()
        let outbox = bench.outbox()
        var sent: [String] = []
        outbox.register(ChatOutbox.kind) { sent.append(try $0.decode(ChatDraft.self).body) }

        // Written without a network: all three wait.
        bench.online = false
        for (text, chat) in [("one", booking), ("two", friend), ("three", booking)] {
            #expect(ChatOutbox.enqueue(text, to: chat, author: me, in: outbox))
            bench.clock += 1
        }
        await outbox.flush()
        #expect(sent.isEmpty)
        #expect(ChatOutbox.pending(for: booking, author: me, in: outbox).map(\.draft.body) == ["one", "three"])
        #expect(ChatOutbox.pending(for: friend, author: me, in: outbox).map(\.draft.body) == ["two"])
        #expect(ChatOutbox.pending(author: me, in: outbox).count == 3)

        // The network is back: each leaves once, oldest first.
        bench.online = true
        await outbox.flush()
        #expect(sent == ["one", "two", "three"])
        await outbox.flush()
        #expect(sent == ["one", "two", "three"])
        #expect(ChatOutbox.pending(author: me, in: outbox).isEmpty)
    }

    @Test func aMessageThatFailsHoldsTheOnesBehindItAndKeepsItsId() async throws {
        let bench = OutboxTests.Bench()
        let outbox = bench.outbox()
        var tries: [(body: String, id: UUID)] = []
        var failures = 1
        outbox.register(ChatOutbox.kind) { operation in
            tries.append((try operation.decode(ChatDraft.self).body, operation.id))
            if failures > 0 {
                failures -= 1
                throw URLError(.networkConnectionLost)
            }
        }
        ChatOutbox.enqueue("one", to: booking, author: me, in: outbox)
        bench.clock += 1
        ChatOutbox.enqueue("two", to: booking, author: me, in: outbox)

        await outbox.flush()
        // «two» did not jump ahead of «one».
        #expect(tries.map(\.body) == ["one"])
        bench.clock += 5
        await outbox.flush()
        #expect(tries.map(\.body) == ["one", "one", "two"])
        // The repeat carries the same id: the database tells it from a new message.
        #expect(tries[0].id == tries[1].id)
        #expect(tries[1].id != tries[2].id)
    }

    @Test func aRefusedMessageStaysToBeSeenAndLetsTheNextOnesThrough() async throws {
        let bench = OutboxTests.Bench()
        let outbox = bench.outbox()
        var sent: [String] = []
        outbox.register(ChatOutbox.kind) { operation in
            let body = try operation.decode(ChatDraft.self).body
            if body == "bad" { throw OutboxError.rejected("blocked:fraud") }
            sent.append(body)
        }
        ChatOutbox.enqueue("bad", to: friend, author: me, in: outbox)
        bench.clock += 1
        ChatOutbox.enqueue("good", to: friend, author: me, in: outbox)
        await outbox.flush()

        #expect(sent == ["good"])
        let left = ChatOutbox.pending(for: friend, author: me, in: outbox)
        #expect(left.map(\.draft.body) == ["bad"])
        #expect(left.first?.refusal == "blocked:fraud")

        // «Повторить» puts it at the end of the queue as a new message; «Удалить» takes it out.
        bench.clock += 1
        ChatOutbox.retry(left[0], in: outbox)
        let again = ChatOutbox.pending(for: friend, author: me, in: outbox)
        #expect(again.count == 1)
        #expect(again[0].refusal == nil)
        #expect(again[0].id != left[0].id)
        outbox.remove(again[0].id)
        #expect(ChatOutbox.pending(author: me, in: outbox).isEmpty)
    }

    @Test func anotherAccountsMessagesAreNotShownAndSignOutClearsThem() {
        let bench = OutboxTests.Bench()
        let outbox = bench.outbox()
        ChatOutbox.enqueue("mine", to: friend, author: me, in: outbox)
        #expect(ChatOutbox.pending(author: "someone-else", in: outbox).isEmpty)
        #expect(ChatOutbox.pending(author: nil, in: outbox).isEmpty)
        ChatOutbox.clear(in: outbox)
        #expect(outbox.pendingCount(ChatOutbox.kind) == 0)
    }

    @Test func whatTheServerSaidDecidesBetweenLaterAndNever() {
        #expect(ChatOutbox.verdict(code: nil, isOffline: true, attempt: 1) == .retry)
        #expect(ChatOutbox.verdict(code: nil, isOffline: true, attempt: 50) == .retry)
        #expect(ChatOutbox.verdict(code: "chat_rate_limited", isOffline: false, attempt: 3) == .retry)
        #expect(ChatOutbox.verdict(code: "chat_closed", isOffline: false, attempt: 1) == .reject("chat_closed"))
        #expect(ChatOutbox.verdict(code: "chat_restricted", isOffline: false, attempt: 1) == .reject("chat_restricted"))
        // A server that stumbles is tried a few times, then given up on.
        #expect(ChatOutbox.verdict(code: nil, isOffline: false, attempt: 4) == .retry)
        #expect(ChatOutbox.verdict(code: nil, isOffline: false, attempt: 5) == .reject("generic"))
    }

    @Test func aMessageIsTrimmedAndLimited() {
        #expect(ChatOutbox.cleaned("  привет \n") == "привет")
        #expect(ChatOutbox.cleaned(" \n ") == nil)
        #expect(ChatOutbox.cleaned(String(repeating: "a", count: 2000))?.count == 2000)
        #expect(ChatOutbox.cleaned(String(repeating: "a", count: 2001)) == nil)
    }

    @Test func theSendFunctionsAnswerAMessageOrARefusal() throws {
        let stored = try JSONDecoder().decode(SendAnswer.self, from: Data(
            #"{"id":"a1","mine":true,"body":"hi","created_at":"2026-12-18T10:00:00.123456+00:00","flags":[],"repeat":true}"#.utf8
        ))
        guard case .stored(let message?) = stored else {
            Issue.record("a message was expected")
            return
        }
        #expect(message.id == "a1")
        #expect(message.date != nil)

        let blocked = try JSONDecoder().decode(SendAnswer.self, from: Data(#"{"blocked":"mass"}"#.utf8))
        guard case .blocked("mass") = blocked else {
            Issue.record("a refusal was expected")
            return
        }
    }
}

/// When the section asks the server again (Features/Chats/ChatPolling.swift).
@MainActor
@Suite struct ChatPollingTests {
    @Test func theSitesIntervals() {
        #expect(PollPlan.interval(.conversation) == 5)
        #expect(PollPlan.interval(.list) == 15)
        #expect(PollPlan.interval(.counters) == 60)
    }

    @Test func aScreenPollsOnlyWhileItIsLookedAt() {
        #expect(PollPlan.isActive(visible: true, appInFront: true))
        #expect(!PollPlan.isActive(visible: false, appInFront: true))
        // In the background nothing is asked.
        #expect(!PollPlan.isActive(visible: true, appInFront: false))
    }

    @Test func thePauseGrowsWhileTheServerIsSilentAndReturnsWhenItAnswers() async {
        #expect(PollPlan.delay(.conversation, failures: 0) == 5)
        #expect(PollPlan.delay(.conversation, failures: 1) == 10)
        #expect(PollPlan.delay(.conversation, failures: 3) == 40)
        #expect(PollPlan.delay(.conversation, failures: 4) == 60)
        #expect(PollPlan.delay(.conversation, failures: 30) == 60)
        #expect(PollPlan.delay(.list, failures: 2) == 60)
        #expect(PollPlan.delay(.counters, failures: 5) == 60)

        var answers = [false, false, true]
        let poller = Poller(.conversation, sleep: { _ in })
        poller.onTick { answers.removeFirst() }
        #expect(await poller.tick() == 10)
        #expect(await poller.tick() == 20)
        #expect(await poller.tick() == 5)
        #expect(poller.failures == 0)
    }

    @Test func aPollerAsksAtOnceThenAfterEveryPauseUntilStopped() async {
        let (pauses, feed) = AsyncStream<TimeInterval>.makeStream()
        var asked = 0
        let poller = Poller(.list, sleep: { pause in
            feed.yield(pause)
            try await Task.sleep(for: .milliseconds(2))
        })
        poller.onTick {
            asked += 1
            return true
        }
        #expect(!poller.isRunning)
        poller.start()
        poller.start()
        #expect(poller.isRunning)

        var seen: [TimeInterval] = []
        for await pause in pauses {
            seen.append(pause)
            if seen.count == 3 { break }
        }
        poller.stop()
        #expect(!poller.isRunning)
        #expect(seen == [15, 15, 15])
        // One question before every pause, and not two loops for two starts.
        #expect(asked >= 3 && asked <= 4)

        let before = asked
        try? await Task.sleep(for: .milliseconds(30))
        #expect(asked == before)
    }
}

/// Where a notification leads: a tapped push (docs/push.md, «Что приходит на
/// телефон») and an item of the feed (the site's bell).
@MainActor
@Suite struct ChatRoutingTests {
    private func push(_ json: String) -> RouteTarget { PushRoutes.target(payload: Data(json.utf8)) }

    @Test func aPushOpensTheScreenItsRouteNames() {
        #expect(push(#"{"kind":"chat_message","route":{"name":"chat","booking_id":"b1","role":"tourist"},"path":"/account/bookings?chat=b1"}"#)
            == .route(.bookingChat(id: "b1", organizer: false)))
        #expect(push(#"{"route":{"name":"chat","booking_id":"b1","role":"organizer"},"path":"/organizer/bookings?chat=b1"}"#)
            == .route(.bookingChat(id: "b1", organizer: true)))
        #expect(push(#"{"route":{"name":"booking","booking_id":"b2"},"path":"/account/bookings?id=b2"}"#)
            == .route(.booking(id: "b2")))
        #expect(push(#"{"route":{"name":"organizer_booking","booking_id":"b3"},"path":"/organizer/bookings?id=b3"}"#)
            == .route(.web(path: "/organizer/bookings?id=b3")))
        #expect(push(#"{"route":{"name":"tour","slug":"ala-kul"},"path":"/tours/ala-kul"}"#)
            == .route(.tour(slug: "ala-kul")))
        #expect(push(#"{"route":{"name":"tour","slug":"ala-kul","departure_id":"d1"},"path":"/tours/ala-kul?departure=d1"}"#)
            == .route(.web(path: "/tours/ala-kul?departure=d1")))
        #expect(push(#"{"route":{"name":"battle"},"path":"/en/battle"}"#) == .tab(.battle))
        #expect(push(#"{"route":{"name":"xp"},"path":"/account/xp"}"#) == .route(.web(path: "/account/xp")))
        #expect(push(#"{"route":{"name":"settings"},"path":"/account/settings"}"#) == .route(.notificationSettings))
    }

    @Test func anUnknownRouteOpensThePageOfThePayload() {
        #expect(push(#"{"route":{"name":"web"},"path":"/ky/contests/best-photo"}"#) == .route(.contest(slug: "best-photo")))
        // A name added to the server after this build.
        #expect(push(#"{"route":{"name":"hologram","x":1},"path":"/account/reviews"}"#) == .route(.account(.reviews)))
        // A route without what it needs falls back to the page too.
        #expect(push(#"{"route":{"name":"chat"},"path":"/account/messages"}"#) == .tab(.chats))
        // Nothing usable at all: the tab itself. An address outside the site is never opened.
        #expect(push(#"{"route":{"name":"web"},"path":"//evil.example/x"}"#) == .tab(.chats))
        #expect(push("not json") == .tab(.chats))
    }

    @Test func aChatPushNamesItsConversation() {
        let payload = ChatJSON.parse(Data(#"{"route":{"name":"chat","booking_id":"B1","role":"tourist"}}"#.utf8))
        #expect(PushRoutes.chat(payload) == .booking("b1"))
        #expect(PushRoutes.chat(ChatJSON.parse(Data(#"{"route":{"name":"booking","booking_id":"b1"}}"#.utf8))) == nil)
    }

    private func item(
        _ kind: String,
        actor: ChatPerson? = nil,
        tour: FeedItem.Tour? = nil,
        trip: String? = nil,
        data: String = "{}"
    ) -> FeedItem {
        FeedItem(
            id: UUID().uuidString, kind: kind, created_at: "2026-12-18T10:00:00+00:00", read_at: nil,
            actor: actor, tour: tour, trip: trip.map { FeedItem.Trip(code: $0) }, data: ChatJSON.parse(Data(data.utf8))
        )
    }

    private let aigerim = ChatPerson(id: "u1", username: "aigerim", name: "Айгерим Токтогулова", first_name: nil, avatar_url: nil)
    private let alaKul = FeedItem.Tour(slug: "ala-kul", title: "Озеро Ала-Куль")

    @Test func anItemOfTheFeedLeadsWhereTheSitesLinkLeads() {
        // A trip wins over everything else, as on the site.
        #expect(Feed.target(item("trip_invite", actor: aigerim, tour: alaKul, trip: "ABC123")) == .route(.web(path: "/trips/ABC123")))
        #expect(Feed.target(item("friend_request", actor: aigerim)) == .route(.account(.friends)))
        #expect(Feed.target(item("friend_accepted", actor: aigerim)) == .route(.web(path: "/u/aigerim")))
        #expect(Feed.target(item("wish_match", actor: aigerim, tour: alaKul)) == .route(.tour(slug: "ala-kul")))
        #expect(Feed.target(item("seat_free", tour: alaKul, data: #"{"departure_id":"d1","starts_on":"2027-07-05"}"#))
            == .route(.web(path: "/tours/ala-kul?departure=d1")))
        #expect(Feed.target(item("seat_free", tour: alaKul)) == .route(.tour(slug: "ala-kul")))
        #expect(Feed.target(item("xp", data: #"{"event":"battle_region_place","path":"/battle"}"#)) == .tab(.battle))
        #expect(Feed.target(item("xp", data: #"{"event":"claim_decided","path":"/account/xp"}"#)) == .route(.web(path: "/account/xp")))
        #expect(Feed.target(item("xp", data: #"{"event":"x","path":"https://evil.example"}"#)) == .tab(.profile))
        // Nothing to open: the row is not a link.
        #expect(Feed.target(item("friend_accepted")) == nil)
    }

    @Test func anItemOfTheFeedSaysWhatTheSitesBellSays() {
        // The template is asked for by its key; the test answers with the key and the holes.
        let strings: (String) -> String = { "\($0)|{name}|{tour}|{date}|{xp}|{league}|{region}|{place}" }
        func text(_ item: FeedItem) -> String { Feed.text(item, language: "ru", strings: strings) }

        #expect(text(item("trip_invite", actor: aigerim, tour: alaKul)).hasPrefix("feed.kind.trip_invite|Айгерим|Озеро Ала-Куль|"))
        #expect(text(item("trip_member_left", actor: aigerim, data: #"{"ask":true}"#)).hasPrefix("feed.kind.trip_member_ask|"))
        #expect(text(item("trip_member_left", actor: aigerim)).hasPrefix("feed.kind.trip_member_left|"))
        #expect(text(item("trip_status", data: #"{"status":"rejected"}"#)).hasPrefix("feed.status.rejected|"))
        #expect(text(item("trip_status")).hasPrefix("feed.status.accepted|"))
        #expect(text(item("trip_status", data: #"{"status":"cancelled","tour_deleted":true}"#)).hasPrefix("feed.status.cancelledTourDeleted|"))
        #expect(text(item("trip_status", data: #"{"status":"teleported"}"#)).hasPrefix("feed.status.accepted|"))
        #expect(text(item("xp", data: #"{"event":"claim_decided","status":"approved","xp":120}"#)).contains("feed.xp.claimApproved"))
        #expect(text(item("xp", data: #"{"event":"claim_decided","status":"pending"}"#)).contains("feed.xp.claimReopened"))
        #expect(text(item("xp", data: #"{"event":"battle_season_ending","days_left":3,"points_needed":24}"#)).contains("feed.xp.battleEnding"))
        #expect(text(item("xp", data: #"{"event":"battle_season_ending","days_left":3,"points_needed":0}"#)).contains("feed.xp.battleLeading"))
        #expect(text(item("xp", data: #"{"event":"claim_decided","status":"approved","xp":120}"#)).contains("|120|"))
        #expect(text(item("xp", data: #"{"event":"league_up","league":{"ru":"Золото","en":"Gold"}}"#)).contains("|Золото|"))
        #expect(text(item("xp", data: #"{"event":"achievement_unlocked","code":"first_hike","bonus":50}"#)).hasPrefix("feed.xp.achievementBonus|first_hike|"))
        #expect(text(item("xp", data: #"{"event":"something_new"}"#)).hasPrefix("feed.xp.battleOther"))
        // A kind this build does not know.
        #expect(text(item("meteor_shower")).hasPrefix("feed.other"))
    }
}

/// The rest of the section's decisions that need no screen.
@MainActor
@Suite struct ChatRulesTests {
    @Test func atMostTwoWarningsTheGravestFirst() {
        #expect(ChatSafety.warnings(flags: ["link", "money", "code"], in: .booking) == ["safety.warn.code", "safety.warn.payBooking"])
        #expect(ChatSafety.warnings(flags: ["card"], in: .friend) == ["safety.warn.payFriend"])
        #expect(ChatSafety.warnings(flags: ["away", "link"], in: .friend) == ["safety.warn.link", "safety.warn.away"])
        #expect(ChatSafety.warnings(flags: ["code"], in: .team).isEmpty)
        #expect(ChatSafety.warnings(flags: nil, in: .booking).isEmpty)
    }

    @Test func aPauseStopsWritingAndAWarningDoesNot() {
        let now = Date(timeIntervalSince1970: 1_800_000_000)
        let later = ISO8601DateFormatter().string(from: now.addingTimeInterval(3600))
        let earlier = ISO8601DateFormatter().string(from: now.addingTimeInterval(-3600))
        #expect(ChatSafety.notice(nil, now: now) == nil)
        #expect(ChatSafety.notice(ChatSafetyState(muted_until: later, muted_auto: true), now: now)?.blocksSending == true)
        #expect(ChatSafety.notice(ChatSafetyState(muted_until: later), now: now)?.blocksSending == true)
        // A pause that is over says nothing.
        #expect(ChatSafety.notice(ChatSafetyState(muted_until: earlier), now: now) == nil)
        #expect(ChatSafety.notice(ChatSafetyState(warned_at: earlier), now: now)?.blocksSending == false)
    }

    @Test func theDatabasesRefusalsCarryACode() {
        #expect(ChatFailure.code(in: "chat_closed: the booking is closed") == "chat_closed")
        #expect(ChatFailure.code(in: "duplicate: already reported") == "duplicate")
        #expect(ChatFailure.code(in: "Something went wrong: sorry") == nil)
        #expect(ChatFailure.code(in: "JWT expired") == nil)
    }

    @Test func momentsAndDaysOfTheDatabaseAreRead() {
        #expect(ChatDate.parse("2026-12-18T10:00:00+00:00") == Date(timeIntervalSince1970: 1_797_588_000))
        #expect(ChatDate.parse("2026-12-18T10:00:00.123456+00:00") != nil)
        #expect(ChatDate.parse("2026-12-18T16:00:00.5+06:00") != nil)
        #expect(ChatDate.parse("") == nil)
        #expect(ChatDate.parse(nil) == nil)
        #expect(ChatDate.day("2027-07-05") == DateComponents(year: 2027, month: 7, day: 5))
        #expect(ChatDate.day("soon") == nil)
    }

    @Test func readIsSaidWhenTheOtherSideReadAfterMyLastMessage() {
        func thread(readAt: String?) -> ChatThread {
            ChatThread(key: .friend("aigerim"), title: nil, avatar: nil, otherID: nil, role: nil, closed: nil, otherReadAt: readAt, messages: [
                ChatMessage(id: "1", mine: false, body: "a", created_at: "2026-12-18T10:00:00+00:00", flags: nil, team: nil),
                ChatMessage(id: "2", mine: true, body: "b", created_at: "2026-12-18T10:05:00+00:00", flags: nil, team: nil),
            ])
        }
        #expect(!thread(readAt: nil).isLastMineRead)
        #expect(!thread(readAt: "2026-12-18T10:04:00+00:00").isLastMineRead)
        #expect(thread(readAt: "2026-12-18T10:05:00+00:00").isLastMineRead)
        #expect(thread(readAt: nil).lastIncomingID == "1")
    }

    @Test func theTeamComesFirstThenTheNewestConversation() {
        func row(_ key: ChatKey, _ at: String?) -> ChatRow {
            ChatRow(key: key, title: nil, subtitle: nil, avatar: nil, preview: nil, previewMine: false, lastAt: at, unread: 0, organizerSide: false)
        }
        let rows = ChatRows.ordered(team: row(.team, nil), others: [
            row(.friend("old"), "2026-12-01T10:00:00+00:00"),
            row(.booking("silent"), nil),
            row(.booking("new"), "2026-12-18T10:00:00+00:00"),
        ])
        #expect(rows.map(\.key) == [.team, .booking("new"), .friend("old"), .booking("silent")])
    }

    @Test func theUnreadOfTheThreeChatsIsAddedUp() {
        #expect(ChatsCounters.sum(
            booking: BookingUnread(tourist: 2, organizer: 1),
            friends: FriendUnread(total: 3),
            team: TeamUnread(unread: 1, last_at: nil, last: nil)
        ) == 7)
        #expect(ChatsCounters.sum(booking: nil, friends: nil, team: nil) == 0)
    }

    @Test func aBuildFromXcodeHasASandboxTokenAndOneFromTheStoreAProductionOne() {
        #expect(PushEnvironment.from(provision: nil) == "production")
        #expect(PushEnvironment.from(provision: "<key>aps-environment</key>\n\t<string>development</string>") == "sandbox")
        #expect(PushEnvironment.from(provision: "<key>aps-environment</key><string>production</string>") == "production")
        #expect(PushEnvironment.from(provision: "<key>get-task-allow</key><true/>") == "production")
    }

    @Test func onlyTheKindsTheServerSendsAreShownAndTheDefaultsAreTheOwners() {
        #expect(NotificationSettingsView.shown(sending: ["bookings", "chat", "trips", "xp", "battle"]) == ["bookings", "chat", "trips", "xp", "battle"])
        #expect(NotificationSettingsView.shown(sending: ["chat"]) == ["chat", "trips"])
        #expect(NotificationSettingsView.shown(sending: nil) == ["bookings", "chat", "trips"])
        // Before the person chose: bookings, the chat and trips on; the rest off.
        for kind in ["bookings", "chat", "trips"] { #expect(NotificationSettingsView.isOn(kind, in: nil)) }
        for kind in ["xp", "battle", "contests", "new_tours"] { #expect(!NotificationSettingsView.isOn(kind, in: nil)) }
        #expect(!NotificationSettingsView.isOn("chat", in: PushStatus.Prefs(chat: false)))
        #expect(NotificationSettingsView.isOn("battle", in: PushStatus.Prefs(battle: true)))
    }

    /// The site's switch of experience is over the battle too: neither says it is on when nothing comes.
    @Test func withTheExperienceOffOnTheSiteTheBattleIsHeldToo() {
        for kind in ["xp", "battle"] {
            #expect(NotificationSettingsView.isHeld(kind, xpMaster: false))
            #expect(!NotificationSettingsView.isHeld(kind, xpMaster: true))
            #expect(!NotificationSettingsView.isHeld(kind, xpMaster: nil))
        }
        for kind in ["bookings", "chat", "trips", "contests", "new_tours"] {
            #expect(!NotificationSettingsView.isHeld(kind, xpMaster: false))
        }
    }

    @Test func aTripIsRemindedOfTheEveningBeforeAndTheMorningOfTheDay() throws {
        let calendar = TripReminders.calendar
        let trip = TripReminder(booking_id: "b1", date: "2027-07-05", tour: .init(slug: "ala-kul", title: "Ала-Куль"), start_point: "Филармония", organizer: nil)
        // Two days before, noon in Bishkek.
        let now = try #require(calendar.date(from: DateComponents(year: 2027, month: 7, day: 3, hour: 12)))
        let planned = TripReminders.plan([trip], now: now)
        #expect(planned.map(\.id) == ["trip:b1:eve", "trip:b1:day"])
        #expect(planned[0].fire.day == 4 && planned[0].fire.hour == 19)
        #expect(planned[1].fire.day == 5 && planned[1].fire.hour == 7)
        #expect(planned[0].fire.timeZone == calendar.timeZone)
        #expect(planned[0].place == "Филармония")

        // The evening has passed: only the morning is left; after it, nothing.
        let night = try #require(calendar.date(from: DateComponents(year: 2027, month: 7, day: 4, hour: 22)))
        #expect(TripReminders.plan([trip], now: night).map(\.id) == ["trip:b1:day"])
        let noon = try #require(calendar.date(from: DateComponents(year: 2027, month: 7, day: 5, hour: 12)))
        #expect(TripReminders.plan([trip], now: noon).isEmpty)
        #expect(TripReminders.plan([TripReminder(booking_id: "b2", date: "someday", tour: nil, start_point: nil, organizer: nil)], now: now).isEmpty)
    }
}

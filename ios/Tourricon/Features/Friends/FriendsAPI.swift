import Foundation

// The database functions of «Друзья»: the same ones the site calls
// (src/lib/social.ts, docs/social.md). Blocking is in ChatsAPI.swift (BlockUser),
// the counters are SocialBadgeCounts there. Nothing here reads a table.

// MARK: - What the functions answer

/// A person in any list of «Друзья»: a friend, a request, a suggestion, a
/// found or a blocked traveller. What only one list has is nil in the others.
struct FriendPerson: Codable, Hashable, Identifiable, Sendable {
    /// The mark of a tour operator next to a name.
    struct Organizer: Codable, Hashable, Sendable {
        var name: String?
        var slug: String?
    }

    var id: String
    var username: String?
    var name: String?
    var first_name: String?
    var avatar_url: String?
    var organizer: Organizer?
    /// A friend: where they live.
    var city: String?
    /// A request to me: how many friends we share, when they show their list.
    var mutual: Int?
    /// A found person: friend | request_sent | request_received | none.
    var relation: String?
    /// A suggestion: the tour we were on and its month, yyyy-MM.
    var tour: FriendTour?
    var month: String?

    private var names: ChatPerson {
        ChatPerson(id: id, username: username, name: name, first_name: first_name, avatar_url: avatar_url)
    }

    var displayName: String { names.displayName ?? "" }
    var shortName: String { names.shortName ?? displayName }
}

/// A tour as the social functions give it (_social_tour).
struct FriendTour: Codable, Hashable, Sendable {
    var id: String
    var slug: String?
    var title: String?
    var cover_url: String?
    var region: String?
    /// False: taken off the site since; there is no page to open.
    var visible: Bool?
}

struct FriendRequests: Codable, Equatable, Sendable {
    var incoming: [FriendPerson] = []
    var outgoing: [FriendPerson] = []
}

/// The unread messages of each friend, by nickname.
struct FriendUnreadByUser: Decodable, Sendable {
    var by_user: [String: Int]?
}

/// What an action led to: «accepted» when two requests met.
struct FriendAnswer: Decodable, Sendable {
    var status: String?
}

// MARK: - Lists

struct MyFriends: RpcFunction {
    static let name = "my_friends"
    typealias Answer = [FriendPerson]?
}

struct MyFriendRequests: RpcFunction {
    static let name = "my_friend_requests"
    typealias Answer = FriendRequests?
}

struct FriendSuggestions: RpcFunction {
    static let name = "friend_suggestions"
    typealias Answer = [FriendPerson]?
    var p_lang: String
}

struct SearchTravellers: RpcFunction {
    static let name = "search_travellers"
    typealias Answer = [FriendPerson]?
    var p_q: String
}

struct MyBlockedUsers: RpcFunction {
    static let name = "my_blocked_users"
    typealias Answer = [FriendPerson]?
}

struct FriendUnreadCounts: RpcFunction {
    static let name = "my_friend_unread"
    typealias Answer = FriendUnreadByUser?
}

// MARK: - Actions

struct SendFriendRequest: RpcFunction {
    static let name = "send_friend_request"
    typealias Answer = FriendAnswer?
    var target: String
}

struct RespondFriendRequest: RpcFunction {
    static let name = "respond_friend_request"
    typealias Answer = FriendAnswer?
    var other: String
    var accept: Bool
}

struct CancelFriendRequest: RpcFunction {
    static let name = "cancel_friend_request"
    typealias Answer = NoAnswer
    var other: String
}

struct RemoveFriend: RpcFunction {
    static let name = "remove_friend"
    typealias Answer = NoAnswer
    var other: String
}

struct UnblockUser: RpcFunction {
    static let name = "unblock_user"
    typealias Answer = NoAnswer
    var other: String
}

// MARK: - The feed

/// One event of the friends' feed (FeedEvent in src/lib/social.ts).
struct FriendEvent: Decodable, Hashable, Identifiable, Sendable {
    struct Trip: Decodable, Hashable, Sendable {
        var code: String
        var seats: Int
        var taken: Int
        /// yyyy-MM-dd
        var desired_date: String?
        /// Mine: invited | requested | joined | declined | left | removed; nil — none.
        var viewer_status: String?
    }

    struct Review: Decodable, Hashable, Sendable {
        var rating: Int
        var text: String?
    }

    var id: String
    /// completed | wish | trip | review | friends
    var kind: String
    var created_at: String
    var actor: FriendPerson
    var other: FriendPerson?
    var tour: FriendTour?
    /// «Хочу поехать»: at most three of `count`.
    var tours: [FriendTour]?
    var count: Int?
    /// I said «Поеду с тобой» to the one tour of the event.
    var go_with: Bool?
    /// yyyy-MM
    var month: String?
    var trip: Trip?
    var review: Review?
}

struct FriendEventPage: Decodable, Sendable {
    var items: [FriendEvent]
    var next: String?
}

struct FriendsFeedCall: RpcFunction {
    static let name = "friends_feed"
    typealias Answer = FriendEventPage?
    var p_before: String?
    var p_lang: String
}

struct ToggleGoWith: RpcFunction {
    struct On: Decodable, Sendable { var on: Bool }

    static let name = "toggle_go_with"
    typealias Answer = On
    var p_owner: String
    var p_tour_id: String
}

struct TripLinkJoin: RpcFunction {
    static let name = "trip_link_join"
    typealias Answer = FriendAnswer?
    var p_code: String
}

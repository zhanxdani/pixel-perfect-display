import Foundation
import Supabase

// The person's own account (docs/ios-profile.md): the same functions of the
// database and the same tables as the site's /account/profile and
// /account/settings. Nothing new is stored.

// MARK: - Personal details

/// save_my_profile(): the names and the nickname are required; no `bio` or
/// `phone` erases them, an empty `city` erases the city, no `cover` keeps it.
struct SaveMyProfile: RpcFunction {
    struct Saved: Decodable, Sendable { let completed: Bool }

    static let name = "save_my_profile"
    typealias Answer = Saved
    var first_name: String
    var last_name: String
    var username: String
    var bio: String?
    var phone: String?
    var city: String
    var cover: String?
}

struct UsernameAvailable: RpcFunction {
    static let name = "username_available"
    typealias Answer = Bool
    var _username: String
}

/// The profile photo (AvatarCropDialog and PhotoSection on the site): one file
/// in the public bucket, in the person's own folder.
enum AvatarStore {
    static let bucket = "avatars"

    static func path(userID: String, now: Date = Date()) -> String {
        "\(userID)/\(Int(now.timeIntervalSince1970 * 1000)).jpg"
    }

    /// Sends the photo, shows it in the profile, removes the older files.
    static func set(_ jpeg: Data, userID: String) async throws {
        let path = path(userID: userID)
        let files = Backend.client.storage.from(bucket)
        try await put(jpeg, path: path)
        do {
            try await write(try files.getPublicURL(path: path).absoluteString, userID: userID)
        } catch {
            _ = try? await files.remove(paths: [path])
            throw error
        }
        await removeFiles(userID: userID, keep: path)
    }

    static func clear(userID: String) async throws {
        try await write(nil, userID: userID)
        await removeFiles(userID: userID, keep: nil)
    }

    static func put(_ jpeg: Data, path: String, type: String = "image/jpeg") async throws {
        try await Backend.client.storage.from(bucket).upload(
            path, data: jpeg, options: FileOptions(cacheControl: "31536000", contentType: type, upsert: false)
        )
    }

    private static func write(_ address: String?, userID: String) async throws {
        try await Backend.client
            .from("profiles")
            .update(["avatar_url": address.map(AnyJSON.string) ?? AnyJSON.null])
            .eq("id", value: userID)
            .execute()
    }

    static func files(userID: String) async throws -> [String] {
        try await Backend.client.storage.from(bucket).list(path: userID).map { "\(userID)/\($0.name)" }
    }

    /// A failure is not shown: an old file harms nothing.
    static func removeFiles(userID: String, keep: String?) async {
        let old = ((try? await files(userID: userID)) ?? []).filter { $0 != keep }
        guard !old.isEmpty else { return }
        _ = try? await Backend.client.storage.from(bucket).remove(paths: old)
    }
}

// MARK: - Password

/// The current password is checked by signing in with it on the side: a client
/// of its own that keeps nothing, so the app's session stays as it is.
enum AccountPassword {
    static func check(email: String, password: String) async throws {
        let probe = SupabaseClient(
            supabaseURL: AppConfig.supabaseURL,
            supabaseKey: AppConfig.supabaseKey,
            options: SupabaseClientOptions(
                auth: .init(storage: MemoryStorage(), autoRefreshToken: false, emitLocalSessionAsInitialSession: true)
            )
        )
        _ = try await probe.auth.signIn(email: email, password: password)
        try? await probe.auth.signOut(scope: .local)
    }

    static func change(to password: String) async throws {
        _ = try await Backend.client.auth.update(user: UserAttributes(password: password))
    }
}

private final class MemoryStorage: AuthLocalStorage, @unchecked Sendable {
    private let lock = NSLock()
    private var values: [String: Data] = [:]

    func store(key: String, value: Data) throws { lock.withLock { values[key] = value } }
    func retrieve(key: String) throws -> Data? { lock.withLock { values[key] } }
    func remove(key: String) throws { lock.withLock { values[key] = nil } }
}

// MARK: - Who sees my profile

/// profile_privacy: who sees each part of the traveller's profile. Until the
/// person has chosen anything the database takes these same values.
struct TravellerPrivacy: Codable, Equatable, Sendable {
    /// everyone | friends | only_me
    var completed = "friends"
    var wishlist = "friends"
    var upcoming = "friends"
    var reviews = "everyone"
    var friends_list = "friends"
    /// everyone | friends_of_friends | nobody
    var who_can_add = "everyone"
    var achievements = "everyone"

    static let audiences = ["everyone", "friends", "only_me"]
    static let whoCanAdd = ["everyone", "friends_of_friends", "nobody"]

    /// The parts in the order of the screen.
    static let sections: [(name: String, value: WritableKeyPath<TravellerPrivacy, String>)] = [
        ("completed", \.completed), ("wishlist", \.wishlist), ("upcoming", \.upcoming),
        ("reviews", \.reviews), ("friends_list", \.friends_list), ("achievements", \.achievements),
    ]

    static func load(userID: String) async throws -> TravellerPrivacy {
        let rows: [TravellerPrivacy] = try await Backend.client
            .from("profile_privacy")
            .select("completed, wishlist, upcoming, reviews, friends_list, who_can_add, achievements")
            .eq("user_id", value: userID)
            .limit(1)
            .execute()
            .value
        return rows.first ?? TravellerPrivacy()
    }
}

struct SaveProfilePrivacy: RpcFunction {
    static let name = "save_profile_privacy"
    typealias Answer = TravellerPrivacy
    var p_completed: String?
    var p_wishlist: String?
    var p_upcoming: String?
    var p_reviews: String?
    var p_friends_list: String?
    var p_who_can_add: String?
    var p_achievements: String?

    init(_ privacy: TravellerPrivacy) {
        p_completed = privacy.completed
        p_wishlist = privacy.wishlist
        p_upcoming = privacy.upcoming
        p_reviews = privacy.reviews
        p_friends_list = privacy.friends_list
        p_who_can_add = privacy.who_can_add
        p_achievements = privacy.achievements
    }
}

/// The first choice: from here on «Хочу поехать» is seen by whom it is set for
/// (until then only by the person). It has no «Достижения» of its own.
struct CompleteSocialOnboarding: RpcFunction {
    static let name = "complete_social_onboarding"
    typealias Answer = NoAnswer
    var p_completed: String
    var p_wishlist: String
    var p_upcoming: String
    var p_reviews: String
    var p_friends_list: String
    var p_who_can_add: String

    init(_ privacy: TravellerPrivacy) {
        p_completed = privacy.completed
        p_wishlist = privacy.wishlist
        p_upcoming = privacy.upcoming
        p_reviews = privacy.reviews
        p_friends_list = privacy.friends_list
        p_who_can_add = privacy.who_can_add
    }
}

// MARK: - Telegram and WhatsApp (MyTelegramStatus is in OrganizerAPI.swift)

/// The bot links the chat when it is opened with this token (docs/telegram.md).
struct CreateTelegramLinkToken: RpcFunction {
    static let name = "create_telegram_link_token"
    typealias Answer = String
}

struct UnlinkTelegram: RpcFunction {
    static let name = "unlink_telegram"
    typealias Answer = NoAnswer
}

struct SetTelegramNotifications: RpcFunction {
    static let name = "set_telegram_notifications"
    typealias Answer = NoAnswer
    var enabled: Bool
}

struct SetTelegramSocialNotifications: RpcFunction {
    static let name = "set_telegram_social_notifications"
    typealias Answer = NoAnswer
    var enabled: Bool
}

struct SetTelegramOpsNotifications: RpcFunction {
    static let name = "set_telegram_ops_notifications"
    typealias Answer = NoAnswer
    var enabled: Bool
}

struct SetEmailNotifications: RpcFunction {
    static let name = "set_email_notifications"
    typealias Answer = NoAnswer
    var enabled: Bool
}

struct QueueTelegramTestMessage: RpcFunction {
    static let name = "queue_telegram_test_message"
    typealias Answer = NoAnswer
}

struct WhatsAppStatus: Decodable, Sendable, Equatable {
    let linked: Bool
    /// nil while linked: WhatsApp hides the number.
    let phone: String?
    let whatsapp_only_login: Bool?
}

struct MyWhatsAppStatus: RpcFunction {
    static let name = "my_whatsapp_status"
    typealias Answer = WhatsAppStatus?
}

struct UnlinkWhatsApp: RpcFunction {
    static let name = "unlink_whatsapp"
    typealias Answer = NoAnswer
}

// MARK: - Deleting the account

struct DeleteOwnAccount: RpcFunction {
    static let name = "delete_own_account"
    typealias Answer = NoAnswer
}

enum AccountDeletion {
    /// Deletes the account for good. The photo goes first, while the account
    /// may still remove its files; when the database refuses (an open booking),
    /// the photo is put back where it was.
    static func run(userID: String, photo address: String?) async throws {
        let files = Backend.client.storage.from(AvatarStore.bucket)
        let paths = try await AvatarStore.files(userID: userID)
        let current = paths.first { path in address?.hasSuffix("/" + path) == true }
        var kept: Data?
        if let current { kept = try await files.download(path: current) }
        if !paths.isEmpty { _ = try await files.remove(paths: paths) }
        do {
            _ = try await rpc(DeleteOwnAccount())
        } catch {
            if let kept, let current {
                try? await AvatarStore.put(kept, path: current, type: current.hasSuffix(".webp") ? "image/webp" : "image/jpeg")
            }
            throw error
        }
    }
}

enum SignInFailure {
    /// The code of a refusal of Supabase Auth: «weak_password».
    static func codes(_ error: Error) -> [String] {
        (error as? AuthError).map { [$0.errorCode.rawValue] } ?? []
    }
}

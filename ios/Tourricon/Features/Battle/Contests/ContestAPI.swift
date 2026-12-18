import Foundation
import Supabase
import UIKit

// Photo contests (docs/contests.md): the same functions of the database the
// site calls (src/lib/contests.ts) and the shapes of their answers
// (src/types/contests.ts). Every rule — who may vote, how many likes, the
// Instagram handle — is the database's; the app shows its answer.

struct ContestCard: Decodable, Equatable, Identifiable, Sendable {
    let id: String
    let slug: String
    /// announced, accepting, voting, judging, finished, cancelled.
    let status: String
    let cover_url: String?
    let title: String
    let short_description: String?
    let prizes_summary: String?
    let entries_open_at: String?
    let entries_close_at: String?
    let voting_open_at: String?
    let voting_close_at: String?
    let results_due_at: String?
    let results_published_at: String?
    let entries_count: Int?
    let participants_count: Int?
}

/// get_contest_page's «contest»: the card and the rules a form needs.
struct ContestDetails: Decodable, Equatable, Sendable {
    let id: String
    let slug: String
    let status: String
    let cover_url: String?
    let title: String
    let short_description: String?
    let prizes_summary: String?
    let rules: String?
    let prizes: String?
    let entries_open_at: String?
    let entries_close_at: String?
    let voting_open_at: String?
    let voting_close_at: String?
    let results_due_at: String?
    let results_published_at: String?
    let entries_count: Int?
    let participants_count: Int?
    let require_instagram_handle: Bool?
    let require_instagram_post: Bool?
    let max_entries_per_user: Int?
    let min_photo_width: Int?
    let require_adult: Bool?
    let premoderate_entries: Bool?
    let min_comment_length: Int?
    let comments_enabled: Bool?
    let entries_open: Bool?
    let voting_open: Bool?
    let counts_visible: Bool?

    var card: ContestCard {
        ContestCard(
            id: id, slug: slug, status: status, cover_url: cover_url, title: title,
            short_description: short_description, prizes_summary: prizes_summary,
            entries_open_at: entries_open_at, entries_close_at: entries_close_at,
            voting_open_at: voting_open_at, voting_close_at: voting_close_at,
            results_due_at: results_due_at, results_published_at: results_published_at,
            entries_count: entries_count, participants_count: participants_count
        )
    }
}

struct ContestPerson: Decodable, Equatable, Sendable {
    let id: String
    let name: String?
    let avatar_url: String?
}

struct ContestEntry: Decodable, Equatable, Identifiable, Sendable {
    struct Place: Decodable, Equatable, Sendable {
        let id: String
        let name: String
        let region_name: String?
    }

    let id: String
    let contest_id: String
    let photo_path: String?
    let photo_url: String?
    let photo_width: Int?
    let photo_height: Int?
    let title: String?
    let story: String?
    let location: Place?
    let instagram_handle: String?
    let author: ContestPerson?
    /// pending, approved, rejected, disqualified, withdrawn.
    let status: String
    let rejection_reason: String?
    /// Nil while the contest hides the counts.
    var likes_count: Int?
    let counted_comments_count: Int?
    let place: Int?
    let is_audience_award: Bool?
    var liked_by_me: Bool?
    let is_mine: Bool?
    let created_at: String?

    /// The site's contestPhotoUrl: the address the server gave, or the public
    /// address of the file in the bucket.
    var photoURL: URL? {
        if let photo_url, let url = URL(string: photo_url) { return url }
        guard let photo_path else { return nil }
        return try? Backend.client.storage.from(ContestPhoto.bucket).getPublicURL(path: photo_path)
    }

    var aspect: CGFloat {
        guard let width = photo_width, let height = photo_height, width > 0, height > 0 else { return 1 }
        return min(1.6, max(0.6, CGFloat(width) / CGFloat(height)))
    }
}

struct ContestMe: Decodable, Equatable, Sendable {
    let signed_in: Bool
    let can_submit: Bool
    /// auth_required, account_blocked, email_not_confirmed, contest_banned,
    /// contest_not_accepting, contest_entry_limit, contest_instagram_required.
    let submit_reason: String?
    let entries: [ContestEntry]?
    let likes_left: Int?
    let has_instagram: Bool?
    let instagram_handle: String?
}

struct ContestPage: Decodable, Equatable, Sendable {
    let contest: ContestDetails
    let winners: [ContestEntry]?
    let me: ContestMe
}

struct ContestEntriesPage: Decodable, Equatable, Sendable {
    let total: Int
    let entries: [ContestEntry]
}

struct ContestEntryPage: Decodable, Equatable, Sendable {
    struct Contest: Decodable, Equatable, Sendable {
        let id: String
        let slug: String
        let status: String
        let title: String
        let voting_open: Bool?
        let comments_enabled: Bool?
        let counts_visible: Bool?
    }

    var entry: ContestEntry
    let contest: Contest
    let prev_id: String?
    let next_id: String?
}

struct ContestComment: Decodable, Equatable, Identifiable, Sendable {
    let id: String
    let text: String
    /// published, pending, hidden.
    let status: String
    let created_at: String
    let edited_at: String?
    let author: ContestPerson?
    let is_mine: Bool?
    let can_edit: Bool?
}

struct ContestCommentsPage: Decodable, Equatable, Sendable {
    let total: Int
    let comments: [ContestComment]
}

struct MyContestEntry: Decodable, Equatable, Identifiable, Sendable {
    struct Contest: Decodable, Equatable, Sendable {
        let id: String
        let slug: String
        let status: String
        let title: String
    }

    let entry: ContestEntry
    let contest: Contest
    var id: String { entry.id }

    /// The entry's fields and «contest» lie in one object.
    init(from decoder: Decoder) throws {
        entry = try ContestEntry(from: decoder)
        contest = try decoder.container(keyedBy: Keys.self).decode(Contest.self, forKey: .contest)
    }

    private enum Keys: String, CodingKey { case contest }
}

struct ContestLikeResult: Decodable, Equatable, Sendable {
    let liked: Bool
    let likes_count: Int?
}

// MARK: - Functions of the database

struct GetContests: RpcFunction {
    static let name = "get_contests"
    typealias Answer = [ContestCard]?
    var p_lang: String
    /// active, upcoming, finished.
    var p_filter: String
}

struct GetContestBanner: RpcFunction {
    static let name = "get_active_contest_banner"
    typealias Answer = ContestCard?
    var p_lang: String
}

struct GetContestPage: RpcFunction {
    static let name = "get_contest_page"
    typealias Answer = ContestPage?
    var p_slug: String
    var p_lang: String
}

struct GetContestEntries: RpcFunction {
    static let name = "get_contest_entries"
    typealias Answer = ContestEntriesPage
    var p_contest_id: String
    /// random, popular, new.
    var p_sort: String
    var p_seed: Int
    var p_limit: Int
    var p_offset: Int
    var p_lang: String
}

struct GetContestEntry: RpcFunction {
    static let name = "get_contest_entry"
    typealias Answer = ContestEntryPage?
    var p_entry_id: String
    var p_lang: String
    var p_sort: String
    var p_seed: Int
}

struct GetEntryComments: RpcFunction {
    static let name = "get_entry_comments"
    typealias Answer = ContestCommentsPage?
    var p_entry_id: String
    var p_limit: Int
    var p_offset: Int
}

struct GetMyContestEntries: RpcFunction {
    static let name = "get_my_contest_entries"
    typealias Answer = [MyContestEntry]?
    var p_lang: String
}

struct ToggleContestLike: RpcFunction {
    static let name = "toggle_contest_like"
    typealias Answer = ContestLikeResult
    var p_entry_id: String
}

struct SubmitContestEntry: RpcFunction {
    static let name = "submit_contest_entry"
    typealias Answer = String
    var p_contest_id: String
    var p_photo_path: String
    var p_width: Int
    var p_height: Int
    var p_title: String
    var p_story: String
    var p_location_id: String?
    var p_instagram_post_url: String
    var p_accept_rules: Bool
    var p_accept_license: Bool
    var p_confirm_adult: Bool
}

struct WithdrawContestEntry: RpcFunction {
    static let name = "withdraw_contest_entry"
    typealias Answer = NoAnswer
    var p_entry_id: String
}

struct AddContestComment: RpcFunction {
    static let name = "add_contest_comment"
    typealias Answer = NoAnswer
    var p_entry_id: String
    var p_text: String
}

struct EditContestComment: RpcFunction {
    static let name = "edit_contest_comment"
    typealias Answer = NoAnswer
    var p_comment_id: String
    var p_text: String
}

struct DeleteContestComment: RpcFunction {
    static let name = "delete_contest_comment"
    typealias Answer = NoAnswer
    var p_comment_id: String
}

struct ReportContestContent: RpcFunction {
    static let name = "report_contest_content"
    typealias Answer = NoAnswer
    /// entry or comment.
    var p_target_type: String
    var p_target_id: String
    /// spam, offensive, stolen_photo, fake_votes, other.
    var p_reason: String
    var p_comment: String?
}

struct SetInstagramHandle: RpcFunction {
    static let name = "set_instagram_handle"
    typealias Answer = String?
    var p_handle: String
}

// MARK: - Small rules the site keeps in the browser

enum ContestRules {
    static let pageSize = 24
    static let commentsPage = 30
    static let reportReasons = ["spam", "offensive", "stolen_photo", "fake_votes", "other"]

    /// The site's normalizeInstagramHandle: «@Name», a profile's address → «name»; nil — not a handle.
    static func instagramHandle(_ value: String) -> String? {
        var handle = value.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        for prefix in ["https://", "http://"] where handle.hasPrefix(prefix) { handle.removeFirst(prefix.count) }
        for prefix in ["www.instagram.com/", "m.instagram.com/", "instagram.com/"] where handle.hasPrefix(prefix) {
            handle.removeFirst(prefix.count)
        }
        if handle.hasPrefix("@") { handle.removeFirst() }
        handle = String(handle.prefix { !"?#/".contains($0) })
        let fits = handle.range(of: "^[a-z0-9._]{1,30}$", options: .regularExpression) != nil
        return fits ? handle : nil
    }

    /// The site's isInstagramPostUrl.
    static func isInstagramPost(_ value: String) -> Bool {
        value.trimmingCharacters(in: .whitespacesAndNewlines).range(
            of: #"^(?:https?://)?(?:www\.|m\.)?instagram\.com/(p|reel)/[A-Za-z0-9_-]{5,40}/?(?:[?#].*)?$"#,
            options: [.regularExpression, .caseInsensitive]
        ) != nil
    }

    /// One order of the «random» gallery for a contest until the app is closed
    /// (the site's gallerySeed keeps it for the browser's tab).
    @MainActor static func seed(for contestID: String) -> Int {
        if let saved = seeds[contestID] { return saved }
        let seed = Int.random(in: 1...1_000_000)
        seeds[contestID] = seed
        return seed
    }

    @MainActor private static var seeds: [String: Int] = [:]
}

enum ContestDates {
    /// The line under a contest's name: what the nearest date is.
    static func line(_ contest: ContestCard) -> String? {
        switch contest.status {
        case "announced": contest.entries_open_at.map { BT.f("contest.line.opens", BT.date($0)) }
        case "accepting": contest.entries_close_at.map { BT.f("contest.line.acceptingUntil", BT.date($0)) }
        case "voting": contest.voting_close_at.map { BT.f("contest.line.votingUntil", BT.date($0)) }
        case "judging": contest.results_due_at.map { BT.f("contest.line.resultsBy", BT.date($0)) }
        case "finished": contest.results_published_at.map { BT.f("contest.line.finished", BT.date($0)) }
        default: nil
        }
    }
}

// MARK: - The photo of an entry

enum ContestPhoto {
    /// The site's public bucket; the path is «<contest>/<user>/<uuid>.jpg».
    static let bucket = "contest-entries"
    static let maxBytes = 15 * 1024 * 1024

    struct Prepared: Equatable {
        let jpeg: Data
        let width: Int
        let height: Int
    }

    /// A photo from the camera or the gallery as it is uploaded: a JPEG in
    /// its own size (the contest asks a minimal width), under 15 MB.
    static func prepare(_ data: Data) -> Prepared? {
        guard let image = UIImage(data: data) else { return nil }
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = true
        let size = CGSize(width: image.size.width * image.scale, height: image.size.height * image.scale)
        guard size.width >= 1, size.height >= 1 else { return nil }
        // Drawing turns the picture upright, so the width is the one people see.
        let upright = UIGraphicsImageRenderer(size: size, format: format).image { _ in
            image.draw(in: CGRect(origin: .zero, size: size))
        }
        for quality in [0.9, 0.8, 0.65] {
            if let jpeg = upright.jpegData(compressionQuality: quality), jpeg.count <= maxBytes {
                return Prepared(jpeg: jpeg, width: Int(size.width), height: Int(size.height))
            }
        }
        return nil
    }

    static func path(contestID: String, userID: String) -> String {
        "\(contestID)/\(userID)/\(UUID().uuidString.lowercased()).jpg"
    }

    static func upload(_ photo: Prepared, to path: String) async throws {
        _ = try await Backend.client.storage.from(bucket)
            .upload(path, data: photo.jpeg, options: FileOptions(cacheControl: "31536000", contentType: "image/jpeg", upsert: false))
    }

    /// A file whose entry was not created is taken back, as the site does.
    static func remove(_ path: String) async {
        _ = try? await Backend.client.storage.from(bucket).remove(paths: [path])
    }
}

import Foundation
import Observation
import Supabase

/// What the app shows of the signed-in person's own profile.
struct ProfileSummary: Decodable, Equatable {
    let id: String
    let name: String?
    let username: String?
    let avatar_url: String?
    let first_name: String?
    let last_name: String?
    var city: String?
    var bio: String?
    var phone: String?
    var cover: String?
    /// When the person first chose who sees their profile; nil — not yet.
    var social_onboarded_at: String?

    var displayName: String? {
        let full = [first_name, last_name].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " ")
        if !full.isEmpty { return full }
        return name.flatMap { $0.isEmpty ? nil : $0 }
    }

    /// profile_is_complete(): without it a tour cannot be booked.
    var isComplete: Bool { ![first_name, last_name, username, avatar_url].contains { ($0 ?? "").isEmpty } }
}

/// The id of the person's organizer profile, or null: they are an organizer
/// when it is set (fetchProfile in src/lib/auth.tsx calls the same function).
struct CurrentOrganizerID: RpcFunction {
    static let name = "current_organizer_id"
    typealias Answer = String?
}

/// The person's own profile: one for the «Профиль» tab, the passport and the
/// screens that edit it, so a change is seen everywhere at once.
@MainActor
@Observable
final class ProfileModel {
    static let shared = ProfileModel()

    private(set) var profile: ProfileSummary?
    private(set) var isOrganizer = false
    private(set) var failed = false
    @ObservationIgnored private var loadedFor: String?

    init() {}

    /// For previews.
    init(profile: ProfileSummary, isOrganizer: Bool = false) {
        self.profile = profile
        self.isOrganizer = isOrganizer
        loadedFor = profile.id
    }

    /// Reads the profile of the signed-in person; forgets it for a guest.
    /// False: the server did not answer.
    @discardableResult
    func load(userID: String?, force: Bool = false) async -> Bool {
        guard let userID else {
            profile = nil
            isOrganizer = false
            failed = false
            loadedFor = nil
            return true
        }
        if loadedFor == userID, profile != nil, !force { return true }
        if loadedFor != userID {
            profile = nil
            isOrganizer = false
        }
        loadedFor = userID
        var answered = true
        do {
            // The person's own row, as the site reads it (fetchProfile in
            // src/lib/auth.tsx): the database shows a person their own profile.
            let row: ProfileSummary = try await Backend.client
                .from("profiles")
                .select("id, name, username, avatar_url, first_name, last_name, city, bio, phone, cover, social_onboarded_at")
                .eq("id", value: userID)
                .single()
                .execute()
                .value
            guard loadedFor == userID else { return false }
            profile = row
            failed = false
        } catch {
            guard loadedFor == userID else { return false }
            failed = profile == nil
            answered = false
        }
        let organizer = (try? await rpc(CurrentOrganizerID())) ?? nil
        if loadedFor == userID { isOrganizer = organizer != nil }
        return answered
    }
}

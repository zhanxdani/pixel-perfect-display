import Foundation
import Observation
import Supabase

/// What the Profile tab shows of the signed-in person.
struct ProfileSummary: Decodable, Equatable {
    let id: String
    let name: String?
    let username: String?
    let avatar_url: String?
    let first_name: String?
    let last_name: String?

    var displayName: String? {
        let full = [first_name, last_name].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " ")
        if !full.isEmpty { return full }
        return name.flatMap { $0.isEmpty ? nil : $0 }
    }
}

/// The id of the person's organizer profile, or null: they are an organizer
/// when it is set (fetchProfile in src/lib/auth.tsx calls the same function).
struct CurrentOrganizerID: RpcFunction {
    static let name = "current_organizer_id"
    typealias Answer = String?
}

@MainActor
@Observable
final class ProfileModel {
    private(set) var profile: ProfileSummary?
    private(set) var isOrganizer = false
    private(set) var failed = false
    @ObservationIgnored private var loadedFor: String?

    /// Reads the profile of the signed-in person; forgets it for a guest.
    func load(userID: String?, force: Bool = false) async {
        guard let userID else {
            profile = nil
            isOrganizer = false
            failed = false
            loadedFor = nil
            return
        }
        if loadedFor == userID, profile != nil, !force { return }
        if loadedFor != userID {
            profile = nil
            isOrganizer = false
        }
        loadedFor = userID
        do {
            // The person's own row, as the site reads it (fetchProfile in
            // src/lib/auth.tsx): the database shows a person their own profile.
            let row: ProfileSummary = try await Backend.client
                .from("profiles")
                .select("id, name, username, avatar_url, first_name, last_name")
                .eq("id", value: userID)
                .single()
                .execute()
                .value
            guard loadedFor == userID else { return }
            profile = row
            failed = false
        } catch {
            guard loadedFor == userID else { return }
            failed = profile == nil
        }
        let organizer = (try? await rpc(CurrentOrganizerID())) ?? nil
        if loadedFor == userID { isOrganizer = organizer != nil }
    }
}

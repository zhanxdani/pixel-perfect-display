import CryptoKit
import Foundation
import Supabase
import UIKit

// Sending a hike claim: the photo goes to the private bucket the site uses,
// then submit_xp_claim. The claim always goes through the app's outbox
// (Core/Offline/Outbox.swift): with a network it is sent at once, without one
// it waits in the phone and is sent once when the network is back.

// MARK: - Functions of the database

struct SubmitXpClaim: RpcFunction {
    struct Photo: Encodable, Sendable {
        var path: String
        var sha256: String
        var exif: ClaimPhotoMeta.Exif
    }

    static let name = "submit_xp_claim"
    typealias Answer = String

    var p_kind: String
    var p_location_id: String?
    var p_place_text: String?
    var p_region_code: String?
    var p_hike_date: String
    var p_altitude: Int?
    var p_days: Int?
    var p_description: String
    var p_photos: [Photo]

    enum CodingKeys: String, CodingKey {
        case p_kind, p_location_id, p_place_text, p_region_code, p_hike_date, p_altitude, p_days, p_description, p_photos
    }

    /// Every argument is sent, null included: the function has no defaults.
    func encode(to encoder: Encoder) throws {
        var box = encoder.container(keyedBy: CodingKeys.self)
        try box.encode(p_kind, forKey: .p_kind)
        try box.encode(p_location_id, forKey: .p_location_id)
        try box.encode(p_place_text, forKey: .p_place_text)
        try box.encode(p_region_code, forKey: .p_region_code)
        try box.encode(p_hike_date, forKey: .p_hike_date)
        try box.encode(p_altitude, forKey: .p_altitude)
        try box.encode(p_days, forKey: .p_days)
        try box.encode(p_description, forKey: .p_description)
        try box.encode(p_photos, forKey: .p_photos)
    }
}

/// my_xp_claims(): one's own claims, without the moderator's internal comment.
struct MyXpClaim: Decodable, Equatable, Identifiable, Sendable {
    struct Photo: Decodable, Equatable, Sendable { let path: String }

    let id: String
    let kind: String
    let location_name: String?
    let place_text: String?
    let hike_date: String
    let altitude: Int?
    let days: Int?
    let description: String?
    /// pending, info_requested, approved, rejected.
    let status: String
    let reason_code: String?
    let xp_awarded: Int?
    let info_request: String?
    let info_text: String?
    let info_added_at: String?
    let created_at: String
    let photos: [Photo]?

    var place: String { location_name ?? place_text ?? "" }
}

struct MyXpClaims: RpcFunction {
    static let name = "my_xp_claims"
    typealias Answer = [MyXpClaim]?
}

/// The answer to the moderator's question (text only in the app; photos — on the site).
struct AddXpClaimInfo: RpcFunction {
    static let name = "add_xp_claim_info"
    typealias Answer = NoAnswer
    var p_claim: String
    var p_text: String
    var p_photos: [SubmitXpClaim.Photo] = []
}

// MARK: - The photo

enum ClaimPhoto {
    static let bucket = "xp-claim-photos"

    static func sha256(_ data: Data) -> String {
        SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
    }

    /// The shot as it is uploaded: a JPEG of at most 2048 px on the long side,
    /// like the site's prepareClaimPhoto. Nil: the data is not a picture.
    static func prepare(_ original: Data, longSide: CGFloat = CGFloat(ClaimLimits.photoLongSide)) -> Data? {
        guard let image = UIImage(data: original) else { return nil }
        let scale = min(1, longSide / max(image.size.width, image.size.height, 1))
        let size = CGSize(width: max(1, (image.size.width * scale).rounded()), height: max(1, (image.size.height * scale).rounded()))
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = true
        let resized = UIGraphicsImageRenderer(size: size, format: format).image { _ in
            image.draw(in: CGRect(origin: .zero, size: size))
        }
        return resized.jpegData(compressionQuality: 0.85)
    }

    /// The model of the phone, «iPhone15,2», for the moderator's hint.
    static var device: String {
        var info = utsname()
        uname(&info)
        let model = withUnsafeBytes(of: &info.machine) { bytes in
            String(decoding: bytes.prefix { $0 != 0 }, as: UTF8.self)
        }
        return model.isEmpty ? "iPhone" : model
    }
}

// MARK: - Sending

/// What sending a claim needs of the outside world; the tests give their own.
protocol ClaimBackend: Sendable {
    /// The id of the signed-in person, lower case; nil for a guest.
    func currentUserID() async -> String?
    /// Uploads a photo; `ClaimSendError.alreadyUploaded` when the path is taken.
    func upload(path: String, jpeg: Data) async throws
    func submit(_ claim: SubmitXpClaim) async throws
    /// The paths of the photos in the person's claims.
    func claimedPhotoPaths() async throws -> Set<String>
    func remove(paths: [String]) async
}

enum ClaimSendError: Error, Equatable {
    case alreadyUploaded
    /// Nobody is signed in: the claim waits.
    case signedOut
}

struct LiveClaimBackend: ClaimBackend {
    func currentUserID() async -> String? {
        await MainActor.run { SessionStore.shared.user?.id.uuidString.lowercased() }
    }

    func upload(path: String, jpeg: Data) async throws {
        do {
            _ = try await Backend.client.storage.from(ClaimPhoto.bucket)
                .upload(path, data: jpeg, options: FileOptions(contentType: "image/jpeg", upsert: false))
        } catch let error as StorageError {
            let taken = error.statusCode == "409" || error.error == "Duplicate" || error.message.localizedCaseInsensitiveContains("already exists")
            throw taken ? ClaimSendError.alreadyUploaded : error
        }
    }

    func submit(_ claim: SubmitXpClaim) async throws { _ = try await rpc(claim) }

    func claimedPhotoPaths() async throws -> Set<String> {
        let claims = try await rpc(MyXpClaims()) ?? []
        return Set(claims.flatMap { ($0.photos ?? []).map(\.path) })
    }

    func remove(paths: [String]) async {
        guard !paths.isEmpty else { return }
        _ = try? await Backend.client.storage.from(ClaimPhoto.bucket).remove(paths: paths)
    }
}

/// What a refusal of a claim («code: text») leaves the person to do.
enum ClaimRefusal: Equatable {
    /// A rule about the hike or its photo: the same claim is refused again.
    case final
    /// Refused as things are now — a limit, a pause, a broken server: the photo
    /// stays in the phone and the claim can be sent again.
    case forNow
    /// Made in another account: it goes by itself when that one is signed in.
    case otherAccount

    private static let finalCodes: Set<String> = [
        "invalid_data", "xp_claim_date_invalid", "xp_claim_not_winter",
        "xp_photos_count", "xp_photo_duplicate", "xp_photo_invalid",
    ]

    /// A rule this version does not know is taken as one for now: a photo from
    /// a summit is not made twice. So is a place that is counted already: the
    /// claim that took it may only wait for its check, and be refused there.
    init(_ message: String) {
        let code = BattleError.parse(message).code ?? ""
        self = code == ClaimQueue.otherAccount ? .otherAccount : Self.finalCodes.contains(code) ? .final : .forNow
    }
}

/// The outbox's handler of the kind «xp.claim».
enum ClaimQueue {
    static let kind = "xp.claim"
    /// A failure that is neither «no network» nor a rule of the database
    /// (the storage refused, the server broke) is tried this many times.
    static let maxAttempts = 8
    /// The code of a claim made in an account that is not the signed-in one.
    static let otherAccount = "app_other_account"

    /// Tells the outbox how a claim is sent. Called when the app starts
    /// (OutboxKinds): a claim saved before a relaunch waits for no screen.
    @MainActor
    static func register(in outbox: Outbox, backend: ClaimBackend = LiveClaimBackend()) {
        outbox.register(kind) { operation in try await send(operation, backend: backend) }
    }

    /// The person's claims that are still in the phone. One made in another
    /// account waits for its person (`signedIn`) and is not shown: the place and
    /// the day are theirs. One this version cannot read says nothing of anybody.
    @MainActor
    static func waiting(of userID: String?, in outbox: Outbox) -> [OutboxItem] {
        // The counts are what a screen observes: operations() reads the file.
        _ = outbox.pendingCount(kind)
        _ = outbox.rejected[kind]
        guard let userID else { return [] }
        return outbox.operations(kind).filter { item in
            guard let claim = try? JSONDecoder().decode(ClaimPayload.self, from: item.payload) else { return true }
            return claim.userID == userID
        }
    }

    /// Somebody signed in: the claims refused because another account was
    /// signed in are sent now, and so are those that waited for a sign-in.
    @MainActor
    static func signedIn(as userID: String, in outbox: Outbox) {
        for item in outbox.operations(kind) where item.failedAt != nil && ClaimRefusal(item.lastError ?? "") == .otherAccount {
            guard let claim = try? JSONDecoder().decode(ClaimPayload.self, from: item.payload), claim.userID == userID else { continue }
            outbox.tryAgain(item.id)
        }
        if outbox.pendingCount(kind) > 0 { outbox.retryNow() }
    }

    /// Where the photo number `index` of an operation goes: the same path on
    /// every try, so a repeat finds its own upload instead of making another.
    static func photoPath(userID: String, operation: UUID, index: Int) -> String {
        "\(userID)/\(operation.uuidString.lowercased())-\(index + 1).jpg"
    }

    /// Sends one claim. Returns: the server has it. Throws `OutboxError.rejected`
    /// with the server's message («code: text») when a rule of the database
    /// refuses it — the weekly limit, a place counted this year, a date out of
    /// range (ClaimRefusal) — and any other error to be tried again later.
    static func send(_ operation: OutboxOperation, backend: ClaimBackend) async throws {
        guard let payload = try? operation.decode(ClaimPayload.self) else {
            throw OutboxError.rejected("invalid_data: ")
        }
        guard let userID = await backend.currentUserID() else { throw ClaimSendError.signedOut }
        guard userID == payload.userID else {
            // Another person signed in on this phone: their account must not get this claim.
            throw OutboxError.rejected("\(otherAccount): ")
        }

        var photos: [SubmitXpClaim.Photo] = []
        for (index, meta) in payload.photos.enumerated() {
            guard let file = operation.files.first(where: { $0.lastPathComponent == meta.fileName }),
                  let jpeg = try? Data(contentsOf: file) else {
                throw OutboxError.rejected("xp_photo_invalid: ")
            }
            let path = photoPath(userID: userID, operation: operation.id, index: index)
            do {
                try await backend.upload(path: path, jpeg: jpeg)
            } catch ClaimSendError.alreadyUploaded {
                // An earlier try got this far.
            } catch {
                throw try retryOrGiveUp(error, operation: operation, giveUp: "app_photo_upload: ")
            }
            photos.append(.init(path: path, sha256: meta.sha256, exif: meta.exif))
        }

        let claim = SubmitXpClaim(
            p_kind: payload.kind.rawValue,
            p_location_id: payload.locationID,
            p_place_text: payload.placeText,
            p_region_code: payload.regionCode,
            p_hike_date: payload.hikeDate,
            p_altitude: payload.altitude,
            p_days: payload.days,
            p_description: payload.description,
            p_photos: photos
        )
        do {
            try await backend.submit(claim)
        } catch {
            guard !RpcFailure.isOffline(error), let message = (error as? PostgrestError)?.message,
                  BattleError.parse(message).code != nil else {
                throw try retryOrGiveUp(error, operation: operation, giveUp: "app_send_failed: ")
            }
            // The server may have taken this very claim on an earlier try, and
            // the answer was lost: a repeat meets whatever rule comes first —
            // the place is counted, three claims wait. Its photo tells.
            let taken: Set<String>
            do {
                taken = try await backend.claimedPhotoPaths()
            } catch {
                throw try retryOrGiveUp(error, operation: operation, giveUp: message)
            }
            if photos.contains(where: { taken.contains($0.path) }) { return }
            await backend.remove(paths: photos.map(\.path))
            throw OutboxError.rejected(message)
        }
    }

    /// An error with no verdict of the database: the same error to try again,
    /// or, after `maxAttempts` tries (and never for a missing network), the end.
    private static func retryOrGiveUp(_ error: Error, operation: OutboxOperation, giveUp message: String) throws -> Error {
        if RpcFailure.isOffline(error) || operation.attempt < maxAttempts { return error }
        throw OutboxError.rejected(message)
    }
}

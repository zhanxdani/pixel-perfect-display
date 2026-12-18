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

/// The outbox's handler of the kind «xp.claim».
enum ClaimQueue {
    static let kind = "xp.claim"
    /// A failure that is neither «no network» nor a rule of the database
    /// (the storage refused, the server broke) is tried this many times.
    static let maxAttempts = 8

    /// Tells the outbox how a claim is sent. Safe to call many times.
    @MainActor
    static func register(in outbox: Outbox, backend: ClaimBackend = LiveClaimBackend()) {
        outbox.register(kind) { operation in try await send(operation, backend: backend) }
    }

    /// Where the photo number `index` of an operation goes: the same path on
    /// every try, so a repeat finds its own upload instead of making another.
    static func photoPath(userID: String, operation: UUID, index: Int) -> String {
        "\(userID)/\(operation.uuidString.lowercased())-\(index + 1).jpg"
    }

    /// Sends one claim. Returns: the server has it. Throws `OutboxError.rejected`
    /// with the server's message («code: text») when a rule of the database
    /// refuses it for good — the weekly limit, a place counted this year, a
    /// date out of range — and any other error to be tried again later.
    static func send(_ operation: OutboxOperation, backend: ClaimBackend) async throws {
        guard let payload = try? operation.decode(ClaimPayload.self) else {
            throw OutboxError.rejected("invalid_data: ")
        }
        guard let userID = await backend.currentUserID() else { throw ClaimSendError.signedOut }
        guard userID == payload.userID else {
            // Another person signed in on this phone: their account must not get this claim.
            throw OutboxError.rejected("app_other_account: ")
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
                  let code = BattleError.parse(message).code else {
                throw try retryOrGiveUp(error, operation: operation, giveUp: "app_send_failed: ")
            }
            // The photo «was in a claim already»: when that claim is this one —
            // the server took it on an earlier try and the answer was lost —
            // the work is done.
            if code == "xp_photo_duplicate" || code == "xp_photo_invalid",
               let taken = try? await backend.claimedPhotoPaths(), photos.contains(where: { taken.contains($0.path) }) {
                return
            }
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

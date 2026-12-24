import Foundation
import Supabase
import Testing
@testable import Tourricon

/// A hike claim in the outbox (Features/Battle/Claim/ClaimQueue.swift): made
/// without a network, delivered once when it is back, and ended with the
/// server's own words when a rule of the database refuses it.
@MainActor
@Suite struct ClaimQueueTests {
    /// The outside world of sending a claim, as the test sets it.
    final class FakeBackend: ClaimBackend, @unchecked Sendable {
        var userID: String? = "u1"
        var uploaded: [String] = []
        var uploadCalls = 0
        var submitted: [SubmitXpClaim] = []
        var removed: [String] = []
        /// Thrown by the next uploads / submits, first one first.
        var uploadErrors: [Error] = []
        var submitErrors: [Error] = []
        /// The paths the server already has in the person's claims.
        var claimed: Set<String> = []
        /// Thrown by the next questions about them.
        var claimedErrors: [Error] = []

        func currentUserID() async -> String? { userID }

        func upload(path: String, jpeg: Data) async throws {
            uploadCalls += 1
            if !uploadErrors.isEmpty { throw uploadErrors.removeFirst() }
            if uploaded.contains(path) { throw ClaimSendError.alreadyUploaded }
            uploaded.append(path)
        }

        func submit(_ claim: SubmitXpClaim) async throws {
            if !submitErrors.isEmpty { throw submitErrors.removeFirst() }
            submitted.append(claim)
            claimed.formUnion(claim.p_photos.map(\.path))
        }

        func claimedPhotoPaths() async throws -> Set<String> {
            if !claimedErrors.isEmpty { throw claimedErrors.removeFirst() }
            return claimed
        }

        func remove(paths: [String]) async {
            removed += paths
            uploaded.removeAll { paths.contains($0) }
        }
    }

    let offline = URLError(.notConnectedToInternet)
    let jpeg = Data([0xFF, 0xD8, 0xFF, 0xD9])

    func payload(userID: String = "u1") -> ClaimPayload {
        var form = ClaimForm()
        form.place = "Перевал Адыгене"
        form.region = "chui"
        form.hikeDate = "2026-12-18"
        form.altitude = "3412"
        form.truth = true
        let stamp = CaptureStamp(takenAt: Date(timeIntervalSince1970: 1_797_570_000), latitude: 42.56, longitude: 74.48, accuracy: 8, altitude: 3412, altitudeAccuracy: 5)
        let meta = ClaimPhotoMeta(fileName: "photo-1.jpg", sha256: ClaimPhoto.sha256(jpeg), exif: ClaimPhotoMeta.exif(for: stamp, device: "iPhone"))
        return ClaimPayload(form: form, userID: userID, photos: [meta], stamp: stamp, rules: ClaimRules())
    }

    @discardableResult
    func enqueue(in outbox: Outbox, userID: String = "u1") throws -> UUID {
        try outbox.enqueue(ClaimQueue.kind, payload: payload(userID: userID), files: [OutboxFile(name: "photo-1.jpg", data: jpeg)])
    }

    @Test func aClaimMadeWithoutANetworkIsDeliveredOnceWhenItIsBack() async throws {
        let bench = OutboxTests.Bench()
        let outbox = bench.outbox()
        let backend = FakeBackend()
        ClaimQueue.register(in: outbox, backend: backend)

        bench.online = false
        let id = try enqueue(in: outbox)
        await outbox.flush()
        #expect(backend.submitted.isEmpty)
        #expect(outbox.pendingCount(ClaimQueue.kind) == 1)
        #expect(ClaimDelivery.state(of: id, in: outbox, online: false) == .waitsForNetwork)

        bench.online = true
        await outbox.flush()
        await outbox.flush()
        #expect(backend.submitted.count == 1)
        #expect(outbox.pendingCount(ClaimQueue.kind) == 0)
        #expect(ClaimDelivery.state(of: id, in: outbox, online: true) == .sent)

        let claim = try #require(backend.submitted.first)
        #expect(claim.p_kind == "peak")
        #expect(claim.p_place_text == "Перевал Адыгене")
        #expect(claim.p_region_code == "chui")
        #expect(claim.p_altitude == 3412)
        #expect(claim.p_photos.map(\.path) == [ClaimQueue.photoPath(userID: "u1", operation: id, index: 0)])
        #expect(claim.p_photos.first?.sha256 == ClaimPhoto.sha256(jpeg))
    }

    @Test func aClaimSurvivesARelaunch() async throws {
        let bench = OutboxTests.Bench()
        bench.online = false
        try enqueue(in: bench.outbox())

        // The app was closed and opened again, with a network.
        bench.online = true
        let outbox = bench.outbox()
        let backend = FakeBackend()
        ClaimQueue.register(in: outbox, backend: backend)
        await outbox.flush()
        #expect(backend.submitted.count == 1)
        #expect(outbox.operations(ClaimQueue.kind).isEmpty)
    }

    @Test func thePhotoPathFitsTheServersRule() {
        let id = UUID()
        let path = ClaimQueue.photoPath(userID: "0f8fad5b-d9cb-469f-a165-70867728950e", operation: id, index: 0)
        #expect(path.range(of: "^0f8fad5b-d9cb-469f-a165-70867728950e/[^/]+\\.(jpg|jpeg)$", options: .regularExpression) != nil)
        #expect(path == path.lowercased())
    }

    @Test func aRuleOfTheServerEndsTheClaimWithItsWords() async throws {
        let bench = OutboxTests.Bench()
        let outbox = bench.outbox()
        let backend = FakeBackend()
        let message = "xp_claim_date_invalid: Дата похода — не в будущем и не старше 2 лет"
        backend.submitErrors = [PostgrestError(code: "P0001", message: message)]
        ClaimQueue.register(in: outbox, backend: backend)

        let id = try enqueue(in: outbox)
        await outbox.flush()
        #expect(outbox.pendingCount(ClaimQueue.kind) == 0)
        #expect(outbox.rejected[ClaimQueue.kind] == 1)
        #expect(ClaimDelivery.state(of: id, in: outbox, online: true) == .refused(message))
        #expect(ClaimRefusal(message) == .final)
        // The photo of a refused claim does not stay in the bucket.
        #expect(backend.removed == [ClaimQueue.photoPath(userID: "u1", operation: id, index: 0)])

        // It is not tried again.
        bench.clock += 3600
        await outbox.flush()
        #expect(backend.submitted.isEmpty)
        #expect(backend.uploadCalls == 1)
    }

    /// «Three claims wait already» passes: the photo from the summit stays in
    /// the phone, and the same claim is sent when the person asks again.
    @Test func aLimitIsForNowAndTheClaimIsSentAgain() async throws {
        let bench = OutboxTests.Bench()
        let outbox = bench.outbox()
        let backend = FakeBackend()
        let message = "xp_claims_week_limit: Не больше 5 заявок за 7 дней"
        backend.submitErrors = [PostgrestError(code: "P0001", message: message)]
        ClaimQueue.register(in: outbox, backend: backend)

        let id = try enqueue(in: outbox)
        await outbox.flush()
        #expect(ClaimDelivery.state(of: id, in: outbox, online: true) == .refused(message))
        #expect(ClaimRefusal(message) == .forNow)

        outbox.tryAgain(id)
        #expect(outbox.pendingCount(ClaimQueue.kind) == 1)
        await outbox.flush()
        #expect(backend.submitted.count == 1)
        #expect(backend.uploaded == [ClaimQueue.photoPath(userID: "u1", operation: id, index: 0)])
        #expect(ClaimDelivery.state(of: id, in: outbox, online: true) == .sent)
    }

    @Test func whatWaitsIsShownToItsPersonOnly() async throws {
        let bench = OutboxTests.Bench()
        let outbox = bench.outbox()
        bench.online = false
        ClaimQueue.register(in: outbox, backend: FakeBackend())
        let mine = try enqueue(in: outbox)
        let theirs = try enqueue(in: outbox, userID: "u2")

        // The place and the day of a hike are the person's own.
        #expect(ClaimQueue.waiting(of: "u1", in: outbox).map(\.id) == [mine])
        #expect(ClaimQueue.waiting(of: "u2", in: outbox).map(\.id) == [theirs])
        #expect(ClaimQueue.waiting(of: nil, in: outbox).isEmpty)
        #expect(outbox.pendingCount(ClaimQueue.kind) == 2)
    }

    @Test func whatARefusalLeavesToDo() {
        for code in ["xp_claims_off", "xp_claims_banned", "xp_claim_account_young", "xp_claim_account_unverified",
                     "xp_claims_pending_limit", "xp_claims_week_limit", "app_photo_upload", "app_send_failed", "a_new_rule",
                     // A claim that only waits for its check takes the place too, and may be refused.
                     "xp_claim_place_repeat"] {
            #expect(ClaimRefusal("\(code): …") == .forNow, "\(code)")
        }
        for code in ["invalid_data", "xp_claim_date_invalid", "xp_claim_not_winter",
                     "xp_photos_count", "xp_photo_duplicate", "xp_photo_invalid"] {
            #expect(ClaimRefusal("\(code): ") == .final, "\(code)")
        }
        #expect(ClaimRefusal("app_other_account: ") == .otherAccount)
    }

    @Test func aLostNetworkDuringSendingIsTriedAgainWithoutASecondUpload() async throws {
        let bench = OutboxTests.Bench()
        let outbox = bench.outbox()
        let backend = FakeBackend()
        backend.submitErrors = [offline]
        ClaimQueue.register(in: outbox, backend: backend)

        try enqueue(in: outbox)
        await outbox.flush()
        #expect(outbox.pendingCount(ClaimQueue.kind) == 1)
        #expect(backend.uploaded.count == 1)

        bench.clock += 5
        await outbox.flush()
        #expect(backend.submitted.count == 1)
        // The second try found its own upload: one file, not two.
        #expect(backend.uploaded.count == 1)
        #expect(backend.removed.isEmpty)
        #expect(outbox.pendingCount(ClaimQueue.kind) == 0)
    }

    /// What submit_xp_claim answers to a repeat of a claim it took
    /// (supabase/tests/cc_xp_claims_test.sql, «2) a repeat»): the place and the
    /// limits are asked about before the photo.
    @Test(arguments: [
        "xp_claim_place_repeat: Это место уже засчитано в этом году",
        "xp_claims_pending_limit: Уже 3 заявки на проверке",
        "xp_claims_week_limit: Не больше 5 заявок за 7 дней",
        "xp_photo_duplicate: Это фото уже было в заявке",
    ])
    func aClaimTheServerAlreadyTookIsNotSentTwice(answer: String) async throws {
        let bench = OutboxTests.Bench()
        let outbox = bench.outbox()
        let backend = FakeBackend()
        ClaimQueue.register(in: outbox, backend: backend)
        let id = try enqueue(in: outbox)

        // The server took the claim on an earlier try, the answer was lost:
        // the photo is there, and a repeat is refused.
        let path = ClaimQueue.photoPath(userID: "u1", operation: id, index: 0)
        backend.uploaded = [path]
        backend.claimed = [path]
        backend.submitErrors = [PostgrestError(code: "P0001", message: answer)]

        await outbox.flush()
        #expect(outbox.pendingCount(ClaimQueue.kind) == 0)
        #expect(outbox.rejected[ClaimQueue.kind] == nil)
        #expect(backend.removed.isEmpty)
        #expect(ClaimDelivery.state(of: id, in: outbox, online: true) == .sent)
    }

    /// Whether the claim is on the server is not known: it is asked again, and
    /// a photo the server may have taken is not removed.
    @Test func aRefusalThatCannotBeCheckedIsTriedAgain() async throws {
        let bench = OutboxTests.Bench()
        let outbox = bench.outbox()
        let backend = FakeBackend()
        ClaimQueue.register(in: outbox, backend: backend)
        let id = try enqueue(in: outbox)
        let path = ClaimQueue.photoPath(userID: "u1", operation: id, index: 0)
        let repeated = PostgrestError(code: "P0001", message: "xp_claim_place_repeat: Это место уже засчитано в этом году")
        backend.uploaded = [path]
        backend.claimed = [path]
        backend.submitErrors = [repeated, repeated]
        backend.claimedErrors = [offline]

        await outbox.flush()
        #expect(outbox.pendingCount(ClaimQueue.kind) == 1)
        #expect(backend.removed.isEmpty)
        bench.clock += 5
        await outbox.flush()
        #expect(ClaimDelivery.state(of: id, in: outbox, online: true) == .sent)
        #expect(backend.removed.isEmpty)
    }

    @Test func aDuplicateOfAnotherClaimIsRefused() async throws {
        let bench = OutboxTests.Bench()
        let outbox = bench.outbox()
        let backend = FakeBackend()
        let message = "xp_photo_duplicate: Это фото уже было в заявке"
        backend.submitErrors = [PostgrestError(code: "P0001", message: message)]
        ClaimQueue.register(in: outbox, backend: backend)

        let id = try enqueue(in: outbox)
        await outbox.flush()
        #expect(ClaimDelivery.state(of: id, in: outbox, online: true) == .refused(message))
    }

    @Test func aSignedOutPhoneWaits() async throws {
        let bench = OutboxTests.Bench()
        let outbox = bench.outbox()
        let backend = FakeBackend()
        backend.userID = nil
        ClaimQueue.register(in: outbox, backend: backend)

        try enqueue(in: outbox)
        await outbox.flush()
        #expect(outbox.pendingCount(ClaimQueue.kind) == 1)
        #expect(backend.uploadCalls == 0)

        backend.userID = "u1"
        bench.clock += 5
        await outbox.flush()
        #expect(backend.submitted.count == 1)
    }

    @Test func anotherAccountDoesNotGetTheClaim() async throws {
        let bench = OutboxTests.Bench()
        let outbox = bench.outbox()
        let backend = FakeBackend()
        backend.userID = "u2"
        ClaimQueue.register(in: outbox, backend: backend)

        let id = try enqueue(in: outbox, userID: "u1")
        await outbox.flush()
        #expect(backend.uploadCalls == 0)
        #expect(backend.submitted.isEmpty)
        #expect(ClaimDelivery.state(of: id, in: outbox, online: true) == .refused("app_other_account: "))

        // A third person: still not theirs.
        backend.userID = "u3"
        ClaimQueue.signedIn(as: "u3", in: outbox)
        await outbox.flush()
        #expect(backend.uploadCalls == 0)

        // «Войдите в него, чтобы отправить её»: from there it goes by itself.
        backend.userID = "u1"
        ClaimQueue.signedIn(as: "u1", in: outbox)
        await outbox.flush()
        #expect(backend.submitted.count == 1)
        #expect(ClaimDelivery.state(of: id, in: outbox, online: true) == .sent)
    }

    @Test func aBrokenServerIsTriedEightTimesThenTheClaimEnds() async throws {
        struct Broken: Error {}
        let bench = OutboxTests.Bench()
        let outbox = bench.outbox()
        let backend = FakeBackend()
        backend.submitErrors = Array(repeating: Broken(), count: 20)
        ClaimQueue.register(in: outbox, backend: backend)

        let id = try enqueue(in: outbox)
        for _ in 1...ClaimQueue.maxAttempts {
            await outbox.flush()
            bench.clock += 900
        }
        #expect(outbox.pendingCount(ClaimQueue.kind) == 0)
        #expect(ClaimDelivery.state(of: id, in: outbox, online: true) == .refused("app_send_failed: "))
    }

    @Test func aMissingNetworkNeverEndsTheClaim() async throws {
        let bench = OutboxTests.Bench()
        let outbox = bench.outbox()
        let backend = FakeBackend()
        backend.uploadErrors = Array(repeating: offline, count: 12)
        ClaimQueue.register(in: outbox, backend: backend)

        try enqueue(in: outbox)
        for _ in 1...12 {
            await outbox.flush()
            bench.clock += 900
        }
        #expect(outbox.pendingCount(ClaimQueue.kind) == 1)
        await outbox.flush()
        #expect(backend.submitted.count == 1)
    }
}

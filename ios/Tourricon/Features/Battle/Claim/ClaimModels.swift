import Foundation

// A hike claim for experience (docs/xp-claims.md, src/lib/xpClaims.ts): the
// form with the site's fields and rules. Nothing here touches the network, so
// the rules are tested as they are (TourriconTests/Battle/ClaimFormTests.swift).

enum ClaimKind: String, Codable, CaseIterable, Identifiable, Sendable {
    case peak, pass, lake, multiday, tent, winter
    var id: String { rawValue }
    var title: String { BT.s("claim.kind.\(rawValue)") }
}

enum ClaimLimits {
    static let placeMax = 200
    static let textMax = 1000
    static let altitudeMax = 8000
    static let daysMax = 60
    static let photoLongSide = 2048
    /// The earliest date of a hike: two years (730 days) back, as on the site.
    static let maxAgeDays = 730
}

/// What the camera screen attached to the photo.
struct CaptureStamp: Codable, Equatable, Sendable {
    var takenAt: Date
    var latitude: Double?
    var longitude: Double?
    /// The radius of the position, metres.
    var accuracy: Double?
    /// Metres above sea level.
    var altitude: Double?
    var altitudeAccuracy: Double?

    var hasPlace: Bool { latitude != nil && longitude != nil }

    /// «42.5621, 74.4819».
    var coordinatesText: String? {
        guard let latitude, let longitude else { return nil }
        return String(format: "%.4f, %.4f", locale: Locale(identifier: "en_US_POSIX"), latitude, longitude)
    }

    /// The altitude as the claim's field takes it: whole metres within the server's bounds.
    var altitudeMetres: Int? {
        guard let altitude, altitude.isFinite else { return nil }
        let metres = Int(altitude.rounded())
        return (0...ClaimLimits.altitudeMax).contains(metres) ? metres : nil
    }
}

/// A place of the site's catalog (the table «locations», read as the site's form reads it).
struct ClaimPlace: Codable, Equatable, Identifiable, Sendable {
    let id: String
    let name_ru: String
    let name_en: String?
    let names: LangText?

    func name(_ language: String = AppConfig.language) -> String {
        if language == "ru" { return name_ru }
        let own: String? = language == "en" ? (names?.en ?? name_en) : names?.ky
        if let own, !own.isEmpty { return own }
        if language == "en", let name_en, !name_en.isEmpty { return name_en }
        return name_ru
    }

    /// What a typed name is compared with: the name in the person's language and the Russian one.
    func matches(_ typed: String, language: String = AppConfig.language) -> Bool {
        let key = ClaimPlace.key(typed)
        return !key.isEmpty && (ClaimPlace.key(name(language)) == key || ClaimPlace.key(name_ru) == key)
    }

    static func key(_ text: String) -> String {
        text.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    }
}

/// The rules of experience a claim is counted by (get_xp_catalog, kind «claim»),
/// kept in the phone for the estimate without a network.
struct ClaimRules: Codable, Equatable, Sendable {
    struct Tier: Codable, Equatable, Sendable {
        var minAltitude: Double
        var amount: Int
    }

    var base = 0
    var tiers: [Tier] = []
    var multidayMinDays = 3.0
    var multidayAmount = 0
    var winterMonths = [12, 1, 2]
    var winterAmount = 0

    init() {}

    init(rules: [XpRule]) {
        func rule(_ code: String) -> XpRule? { rules.first { $0.code == code } }
        base = rule("claim_base")?.amount ?? 0
        tiers = ["claim_3000", "claim_4000", "claim_5000"]
            .compactMap(rule)
            .compactMap { found in found.number("min_altitude").map { Tier(minAltitude: $0, amount: found.amount) } }
            .sorted { $0.minAltitude > $1.minAltitude }
        if let multi = rule("claim_multiday") {
            multidayAmount = multi.amount
            multidayMinDays = multi.number("min_days") ?? 3
        }
        if let winter = rule("claim_winter") {
            winterAmount = winter.amount
            if let months = winter.params?["months"]?.array?.compactMap({ value in value.number.map { Int($0) } }), !months.isEmpty {
                winterMonths = months
            }
        }
    }

    /// The experience a claim earns by default — the same sum as the
    /// database's _xp_claim_default_xp and the site's claimDefaultXp. Only an
    /// estimate: the moderator decides.
    func defaultXp(altitude: Int?, days: Int?, date: String?) -> Int {
        var xp = tiers.first { Double(altitude ?? 0) >= $0.minAltitude }?.amount ?? base
        if multidayAmount != 0, Double(days ?? 0) >= multidayMinDays { xp += multidayAmount }
        if winterAmount != 0, let month = ClaimForm.month(of: date), winterMonths.contains(month) { xp += winterAmount }
        return xp
    }
}

/// The form of a claim: the same fields as the site's /account/xp/claim.
struct ClaimForm: Equatable, Sendable {
    var kind: ClaimKind = .peak
    var place = ""
    /// Set when the typed place is a place of the catalog.
    var locationID: String?
    /// A battle region's code; asked only for a free-text place.
    var region = ""
    /// «2026-12-17», a day in Bishkek.
    var hikeDate = ""
    var altitude = ""
    var days = ""
    var description = ""
    /// «Это правда: маршрут пройден мной…»
    var truth = false

    enum Problem: String, Equatable, Sendable {
        case place, placeTooLong, region, date, dateRange, notWinter, altitude, days, textTooLong, truth

        /// A key of Battle.strings.
        var key: String { "claim.problem.\(rawValue)" }
    }

    /// A form filled from what the camera attached: the day of the photo in
    /// Bishkek and the altitude. The place and the region stay the person's.
    init(stamp: CaptureStamp? = nil) {
        if let stamp {
            hikeDate = BattleDates.bishkekDay(stamp.takenAt)
            if let metres = stamp.altitudeMetres { altitude = String(metres) }
        }
    }

    var altitudeNumber: Int? { Int(altitude) }
    var daysNumber: Int? { Int(days) }

    /// Digits only, at most `length` of them: what the number fields keep.
    static func digits(_ text: String, max length: Int, dropLeadingZeros: Bool = false) -> String {
        var kept = text.filter(\.isASCII).filter(\.isNumber)
        if dropLeadingZeros { kept = String(kept.drop { $0 == "0" }) }
        return String(kept.prefix(length))
    }

    static func month(of date: String?) -> Int? {
        guard let date, date.count >= 7 else { return nil }
        return Int(date.dropFirst(5).prefix(2))
    }

    static func earliestDate(today: Date) -> String {
        BattleDates.bishkekDay(today.addingTimeInterval(-Double(ClaimLimits.maxAgeDays) * 86_400))
    }

    /// What is wrong with the form, in the order of its fields; empty — it can
    /// be sent. The same checks as submit_xp_claim makes, so a claim saved
    /// without a network is not refused later for what could be seen now. The
    /// limits per week and per place are the server's alone.
    func problems(now: Date = Date(), winterMonths: [Int] = [12, 1, 2]) -> [Problem] {
        var found: [Problem] = []
        let typed = place.trimmingCharacters(in: .whitespacesAndNewlines)
        if typed.isEmpty { found.append(.place) }
        else if typed.count > ClaimLimits.placeMax { found.append(.placeTooLong) }
        if locationID == nil, region.isEmpty { found.append(.region) }

        let today = BattleDates.bishkekDay(now)
        if hikeDate.count != 10 || BattleDates.day(hikeDate) == nil {
            found.append(.date)
        } else if hikeDate > today || hikeDate < ClaimForm.earliestDate(today: now) {
            found.append(.dateRange)
        } else if kind == .winter, let month = ClaimForm.month(of: hikeDate), !winterMonths.contains(month) {
            found.append(.notWinter)
        }

        if !altitude.isEmpty, !(altitudeNumber.map { (0...ClaimLimits.altitudeMax).contains($0) } ?? false) {
            found.append(.altitude)
        }
        if !days.isEmpty, !(daysNumber.map { (1...ClaimLimits.daysMax).contains($0) } ?? false) {
            found.append(.days)
        }
        if description.trimmingCharacters(in: .whitespacesAndNewlines).count > ClaimLimits.textMax {
            found.append(.textTooLong)
        }
        if !truth { found.append(.truth) }
        return found
    }
}

/// A photo of a claim as it waits in the outbox: the file's name there, the
/// fingerprint of the shot as the camera gave it, and the «exif» the server
/// keeps for the moderator (_xp_claim_clean_exif: date, lat, lng, camera).
struct ClaimPhotoMeta: Codable, Equatable, Sendable {
    struct Exif: Codable, Equatable, Sendable {
        var date: String?
        var lat: Double?
        var lng: Double?
        var camera: String?
    }

    var fileName: String
    var sha256: String
    var exif: Exif

    /// The «exif» of a shot taken in the app. The server keeps four fields, so
    /// the mark «taken in the app», the accuracy and the altitude go into
    /// «camera» (up to 80 characters) until a migration gives them fields of
    /// their own.
    static func exif(for stamp: CaptureStamp, device: String) -> Exif {
        let formatter = DateFormatter()
        formatter.calendar = Calendar(identifier: .gregorian)
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = BT.bishkek
        formatter.dateFormat = "yyyy-MM-dd'T'HH:mm:ss"
        var camera = "Tourricon iOS, \(device)"
        if let accuracy = stamp.accuracy, accuracy >= 0 { camera += ", ±\(Int(accuracy.rounded())) m" }
        if let altitude = stamp.altitude, altitude.isFinite { camera += ", alt \(Int(altitude.rounded())) m" }
        return Exif(
            date: formatter.string(from: stamp.takenAt),
            lat: stamp.latitude,
            lng: stamp.longitude,
            camera: String(camera.prefix(80))
        )
    }
}

/// A claim in the outbox: what submit_xp_claim takes, and what the screen
/// «Отметка сохранена» shows while it waits.
struct ClaimPayload: Codable, Equatable, Sendable {
    /// Who made it: it is sent only while this person is signed in.
    var userID: String
    var kind: ClaimKind
    var locationID: String?
    var placeText: String?
    var regionCode: String?
    var hikeDate: String
    var altitude: Int?
    var days: Int?
    var description: String
    var photos: [ClaimPhotoMeta]

    /// For the phone only.
    var placeName: String
    var stamp: CaptureStamp
    /// The estimate at the moment of saving; never shown as granted.
    var estimatedXp: Int

    init(form: ClaimForm, userID: String, photos: [ClaimPhotoMeta], stamp: CaptureStamp, rules: ClaimRules) {
        let typed = form.place.trimmingCharacters(in: .whitespacesAndNewlines)
        self.userID = userID
        kind = form.kind
        locationID = form.locationID
        placeText = form.locationID == nil ? typed : nil
        regionCode = form.locationID == nil ? form.region : nil
        hikeDate = form.hikeDate
        altitude = form.altitudeNumber
        days = form.daysNumber
        description = form.description.trimmingCharacters(in: .whitespacesAndNewlines)
        self.photos = photos
        placeName = typed
        self.stamp = stamp
        estimatedXp = rules.defaultXp(altitude: form.altitudeNumber, days: form.daysNumber, date: form.hikeDate)
    }
}

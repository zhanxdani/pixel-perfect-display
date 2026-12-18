import Foundation

// The site's rules for the cabinet's third part, without the network and the
// screen: reply templates (src/lib/replyTemplates.ts), a tour's statistics
// (src/lib/tourStats.ts), the organizer's profile
// (src/components/organizer/OrganizerProfileForm.tsx, src/lib/contactLinks.ts,
// src/lib/phone.ts) and reviews (src/lib/reviews.ts).

private func matches(_ text: String, _ pattern: String, caseInsensitive: Bool = false) -> Bool {
    guard let regex = try? NSRegularExpression(pattern: pattern, options: caseInsensitive ? [.caseInsensitive] : [])
    else { return false }
    let range = NSRange(text.startIndex..., in: text)
    return regex.firstMatch(in: text, options: [], range: range) != nil
}

private func removing(_ pattern: String, from text: String, caseInsensitive: Bool = true) -> String {
    guard let regex = try? NSRegularExpression(pattern: pattern, options: caseInsensitive ? [.caseInsensitive] : [])
    else { return text }
    let range = NSRange(text.startIndex..., in: text)
    return regex.stringByReplacingMatches(in: text, options: [], range: range, withTemplate: "")
}

// MARK: - Reviews

enum ReviewRules {
    /// The longest reply (the database checks it too).
    static let replyMax = 1000
    /// As many reviews as the site's page asks for.
    static let pageLimit = 200

    /// What is wrong with a reply before it is sent: only an empty one.
    static func isReplyReady(_ text: String) -> Bool { !text.trimmed.isEmpty }
}

// MARK: - Reply templates

enum ReplyTemplateEdit: Equatable {
    /// `id` nil — a new template.
    case save(id: String?, title: String, body: String, lang: String)
    case delete(id: String)
    case order(ids: [String])
}

enum ReplyTemplateRules {
    /// Not more than this many templates per organizer.
    static let maxCount = 30
    static let titleMax = 60
    static let bodyMax = 2000
    static let languages = ["ru", "en", "ky"]

    static func language(_ lang: String) -> String {
        lang == "en" || lang == "ky" ? lang : "ru"
    }

    /// A form's fields are ready to save: a title and a text.
    static func isReady(title: String, body: String) -> Bool {
        !title.trimmed.isEmpty && !body.trimmed.isEmpty
    }

    /// The list after an edit: for the first change of the starter set.
    static func apply(_ edit: ReplyTemplateEdit, to list: [ReplyTemplate]) -> [ReplyTemplate] {
        switch edit {
        case .save(let id, let title, let body, let lang):
            let item = ReplyTemplate(id: id ?? "new", title: title, body: body, lang: lang)
            guard let id else { return list + [item] }
            return list.map { $0.id == id ? item : $0 }
        case .delete(let id):
            return list.filter { $0.id != id }
        case .order(let ids):
            return ids.compactMap { id in list.first { $0.id == id } }
        }
    }

    /// The ids with the one at `index` moved by one place; nil when it cannot
    /// move that way.
    static func moved(_ ids: [String], from index: Int, by step: Int) -> [String]? {
        let target = index + step
        guard ids.indices.contains(index), ids.indices.contains(target) else { return nil }
        var next = ids
        let id = next.remove(at: index)
        next.insert(id, at: target)
        return next
    }

    /// What the first save sends: the list without ids.
    static func items(_ list: [ReplyTemplate]) -> [StartReplyTemplates.Item] {
        list.map { StartReplyTemplates.Item(title: $0.title, body: $0.body, lang: $0.lang) }
    }
}

// MARK: - A tour's statistics

enum TourStatsHint: String, Equatable, CaseIterable {
    case not_listed, few_views_cover, few_views, no_bookings, low_conversion
}

enum TourStatsRules {
    static let periods = [7, 30, 90]
    static let defaultPeriod = 30
    /// Fewer views than one a day is «мало просмотров».
    static let fewViewsPerDay = 1
    /// Below this a conversion is noise.
    static let minViewsToCompare = 20

    /// What to tell the organizer about a tour, most useful first.
    static func hints(_ row: TourStatsRow, days: Int) -> [TourStatsHint] {
        guard row.status == "published" else { return [.not_listed] }
        var hints: [TourStatsHint] = []
        if row.views < days * fewViewsPerDay {
            hints.append(row.has_cover ? .few_views : .few_views_cover)
        } else if row.bookings == 0 {
            hints.append(.no_bookings)
        }
        if row.bookings > 0, row.views >= minViewsToCompare,
           let conversion = row.conversion, let peer = row.peer_conversion, conversion < peer {
            hints.append(.low_conversion)
        }
        return hints
    }
}

/// A time to answer in parts: «45 мин», «3 ч 20 мин», «1 д 4 ч» (formatWait
/// in src/lib/organizer.ts).
struct WaitParts: Equatable {
    var days = 0
    var hours = 0
    var minutes = 0

    static func of(minutes value: Double) -> WaitParts {
        let m = max(0, Int(value.rounded()))
        if m < 60 { return WaitParts(minutes: m) }
        if m < 24 * 60 { return WaitParts(hours: m / 60, minutes: m % 60) }
        return WaitParts(days: m / (24 * 60), hours: (m % (24 * 60)) / 60)
    }
}

// MARK: - The organizer's profile

enum ContactRules {
    /// Loose international phone check: allowed characters and 7–15 digits.
    static func isPhone(_ value: String) -> Bool {
        let digits = value.unicodeScalars.filter { $0.value >= 48 && $0.value <= 57 }.count
        return matches(value.trimmed, #"^\+?[\d\s()-]{7,24}$"#) && digits >= 7 && digits <= 15
    }

    /// «@name», «name», «t.me/name» or «https://t.me/name» → «@name»; nil when
    /// it is not a Telegram name.
    static func telegram(_ value: String) -> String? {
        var v = value.trimmed
        v = removing(#"^https?://"#, from: v)
        v = removing(#"^(t\.me|telegram\.me)/"#, from: v)
        v = removing(#"^@"#, from: v)
        return matches(v, #"^[a-zA-Z0-9_]{5,32}$"#) ? "@" + v : nil
    }

    /// A username from «@name», «name» or a profile link.
    private static func handle(_ value: String, hosts: String) -> String {
        var v = value.trimmed
        v = removing(#"^https?://"#, from: v)
        v = removing(hosts, from: v)
        v = removing(#"^@"#, from: v)
        v = removing(#"[/?#].*$"#, from: v)
        return v
    }

    // Each returns the stored form, "" for an empty field, nil when it is not
    // valid.

    static func instagram(_ value: String) -> String? {
        if value.trimmed.isEmpty { return "" }
        let h = handle(value, hosts: #"^(www\.)?(instagram\.com|instagr\.am)/"#)
        return matches(h, #"^[A-Za-z0-9._]{1,30}$"#) ? h : nil
    }

    static func tiktok(_ value: String) -> String? {
        if value.trimmed.isEmpty { return "" }
        let h = handle(value, hosts: #"^(www\.|m\.)?tiktok\.com/"#)
        return matches(h, #"^[A-Za-z0-9._]{2,24}$"#) ? h : nil
    }

    static func facebook(_ value: String) -> String? {
        let v = value.trimmed
        if v.isEmpty { return "" }
        let url: String
        if matches(v, #"^(https?://)?(www\.|m\.)?(facebook|fb)\.com/"#, caseInsensitive: true) {
            url = "https://" + removing(#"^https?://"#, from: v)
        } else {
            let h = removing(#"^@"#, from: v)
            guard matches(h, #"^[A-Za-z0-9.]{2,80}$"#) else { return nil }
            url = "https://www.facebook.com/" + h
        }
        return matches(url, #"^https://(www\.|m\.)?(facebook|fb)\.com/\S+$"#) && url.count <= 200 ? url : nil
    }

    static func website(_ value: String) -> String? {
        let v = value.trimmed
        if v.isEmpty { return "" }
        let url = matches(v, #"^https?://"#, caseInsensitive: true) ? v : "https://" + v
        return matches(url, #"^https?://[^\s/?#]+\.\S+$"#) && url.count <= 200 ? url : nil
    }
}

/// What the person typed into the profile's form.
struct ProfileDraft: Equatable, Sendable {
    var displayName = ""
    var type = "individual"
    var regionID = ""
    var city = ""
    var description = ""
    var logoURL: String?
    var phone = ""
    var whatsapp = ""
    var telegram = ""
    var whatsappPublic = false
    var instagram = ""
    var tiktok = ""
    var facebook = ""
    var website = ""

    init() {}

    /// The form as it opens: Instagram and TikTok names with «@», as on the site.
    init(_ profile: OrganizerProfileDetails) {
        displayName = profile.display_name
        type = profile.type == "company" ? "company" : "individual"
        regionID = profile.region_id ?? ""
        city = profile.city ?? ""
        description = profile.description ?? ""
        logoURL = profile.logo_url
        phone = profile.phone ?? ""
        whatsapp = profile.whatsapp ?? ""
        telegram = profile.telegram ?? ""
        whatsappPublic = profile.whatsapp_public
        instagram = (profile.instagram?.isEmpty == false) ? "@" + (profile.instagram ?? "") : ""
        tiktok = (profile.tiktok?.isEmpty == false) ? "@" + (profile.tiktok ?? "") : ""
        facebook = profile.facebook ?? ""
        website = profile.website ?? ""
    }
}

enum ProfileField: String, Hashable, CaseIterable {
    case display_name, region_id, description, phone, whatsapp, telegram, instagram, tiktok, facebook, website
}

enum ProfileProblem: String, Equatable {
    case displayNameRequired, regionRequired, descriptionTooLong, phoneRequired, phoneInvalid
    case telegramInvalid, whatsappPublicNeedsNumber, instagramInvalid, tiktokInvalid, facebookInvalid
    case websiteInvalid
}

enum ProfileRules {
    static let descriptionMax = 1000
    static let nameMax = 120
    static let logoMaxSide = 800

    /// The form's checks, as on the site: a later check of a field replaces an
    /// earlier one (WhatsApp without a number while the button is on).
    static func validate(_ draft: ProfileDraft) -> [ProfileField: ProfileProblem] {
        var problems: [ProfileField: ProfileProblem] = [:]
        let phone = draft.phone.trimmed
        let whatsapp = draft.whatsapp.trimmed
        let telegram = draft.telegram.trimmed
        if draft.displayName.trimmed.isEmpty { problems[.display_name] = .displayNameRequired }
        if draft.regionID.isEmpty { problems[.region_id] = .regionRequired }
        if draft.description.trimmed.count > descriptionMax { problems[.description] = .descriptionTooLong }
        if phone.isEmpty {
            problems[.phone] = .phoneRequired
        } else if !ContactRules.isPhone(phone) {
            problems[.phone] = .phoneInvalid
        }
        if !whatsapp.isEmpty, !ContactRules.isPhone(whatsapp) { problems[.whatsapp] = .phoneInvalid }
        if !telegram.isEmpty, ContactRules.telegram(telegram) == nil { problems[.telegram] = .telegramInvalid }
        if draft.whatsappPublic, whatsapp.isEmpty { problems[.whatsapp] = .whatsappPublicNeedsNumber }
        if ContactRules.instagram(draft.instagram) == nil { problems[.instagram] = .instagramInvalid }
        if ContactRules.tiktok(draft.tiktok) == nil { problems[.tiktok] = .tiktokInvalid }
        if ContactRules.facebook(draft.facebook) == nil { problems[.facebook] = .facebookInvalid }
        if ContactRules.website(draft.website) == nil { problems[.website] = .websiteInvalid }
        return problems
    }

    private static func orNil(_ value: String?) -> String? {
        guard let value, !value.isEmpty else { return nil }
        return value
    }

    /// What is saved from a form that passed the checks.
    static func values(_ draft: ProfileDraft) -> OrganizerProfileValues {
        let whatsapp = draft.whatsapp.trimmed
        let telegram = draft.telegram.trimmed
        return OrganizerProfileValues(
            display_name: draft.displayName.trimmed,
            type: draft.type == "company" ? "company" : "individual",
            region_id: orNil(draft.regionID),
            city: orNil(draft.city.trimmed),
            description: orNil(draft.description.trimmed),
            logo_url: orNil(draft.logoURL),
            phone: draft.phone.trimmed,
            whatsapp: orNil(whatsapp),
            telegram: telegram.isEmpty ? nil : ContactRules.telegram(telegram),
            whatsapp_public: draft.whatsappPublic && !whatsapp.isEmpty,
            instagram: orNil(ContactRules.instagram(draft.instagram)),
            tiktok: orNil(ContactRules.tiktok(draft.tiktok)),
            facebook: orNil(ContactRules.facebook(draft.facebook)),
            website: orNil(ContactRules.website(draft.website))
        )
    }

    /// The form after a save: the links in their stored form.
    static func normalized(_ draft: ProfileDraft) -> ProfileDraft {
        let values = values(draft)
        var next = draft
        if let telegram = values.telegram { next.telegram = telegram }
        next.instagram = values.instagram.map { "@" + $0 } ?? ""
        next.tiktok = values.tiktok.map { "@" + $0 } ?? ""
        next.facebook = values.facebook ?? ""
        next.website = values.website ?? ""
        return next
    }

    /// The languages a description can be translated into: the site's three
    /// without the profile's own.
    static func translationTargets(original: String?) -> [String] {
        let own = ReplyTemplateRules.language(original ?? "ru")
        return ReplyTemplateRules.languages.filter { $0 != own }
    }

    static func logoPath(userID: String, now: Date = Date()) -> String {
        "\(userID)/\(Int(now.timeIntervalSince1970 * 1000)).jpg"
    }

    /// The storage path of a public address in the logo bucket, if it is one.
    static func logoPath(fromURL url: String?) -> String? {
        guard let url else { return nil }
        let marker = "/object/public/\(OrganizerProfileStore.logoBucket)/"
        guard let range = url.range(of: marker) else { return nil }
        let tail = String(url[range.upperBound...])
        return tail.removingPercentEncoding ?? tail
    }
}

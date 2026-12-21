import Foundation

/// The safety rules of the chats (docs/chat-safety.md), as the site has them
/// (src/lib/chatSafety.ts, src/lib/chatReports.ts): the same decisions and the
/// same words. The rules themselves live in the database; this only chooses
/// which line of Chats.strings to show.
enum ChatSafety {
    /// Warnings under a risky message of the other side: at most two, the
    /// gravest first. The words about money differ: a booking's organizer is
    /// paid directly, between friends a request for money is how a stolen
    /// account works. The team's chat and my own messages get none.
    static func warnings(flags: [String]?, in kind: ChatKey.Kind) -> [String] {
        guard let flags, !flags.isEmpty, kind != .team else { return [] }
        var keys: [String] = []
        if flags.contains("code") { keys.append("safety.warn.code") }
        if flags.contains("staff") { keys.append("safety.warn.staff") }
        if flags.contains("crypto") { keys.append("safety.warn.crypto") }
        if flags.contains("card") || flags.contains("money") {
            keys.append(kind == .booking ? "safety.warn.payBooking" : "safety.warn.payFriend")
        }
        if flags.contains("link") { keys.append("safety.warn.link") }
        if flags.contains("away") { keys.append("safety.warn.away") }
        return Array(keys.prefix(2))
    }

    /// The line over a conversation («Осторожно»); the team's chat has its own.
    static func line(for kind: ChatKey.Kind) -> String {
        switch kind {
        case .booking: "safety.line.booking"
        case .friend: "safety.line.friend"
        case .team: "team.line"
        }
    }

    /// Why a message was not sent, in the person's words. `code` is what the
    /// outbox kept: the database's code, or «blocked:<category>» for the
    /// filter's refusal.
    static func sendError(code: String, in kind: ChatKey.Kind) -> String {
        if code.hasPrefix("blocked:") {
            let reason = String(code.dropFirst("blocked:".count))
            if reason == "mass" { return ChatsText.string("safety.blocked.mass") }
            let known = ["drugs", "sex", "weapons", "fraud"].contains(reason) ? reason : "other"
            return ChatsText.string("safety.blocked.\(known)") + " " + ChatsText.string("safety.blockedNote")
        }
        switch code {
        case "chat_restricted": return ChatsText.string("safety.restrictedError")
        case "chat_new_account_limit": return ChatsText.string("safety.newAccount")
        case "chat_closed": return ChatsText.string("closed.booking")
        case "chat_user_blocked": return ChatsText.string("closed.blocked")
        case "chat_not_friends": return ChatsText.string("error.notFriends")
        case "chat_invalid_text": return ChatsText.string("error.invalidText")
        case "chat_rate_limited": return ChatsText.string("error.rateLimited")
        case "chat_not_found": return ChatsText.string(kind == .booking ? "error.notFound.booking" : "error.notFound")
        case "other_account": return ChatsText.string("error.otherAccount")
        default: return ChatsText.string("error.generic")
        }
    }

    /// The database's refusal of a report (chatReportErrorMessage on the site).
    static func reportError(code: String?, reportsFrom: String?) -> String {
        switch code {
        case "chat_reports_not_yet":
            let date = ChatDate.parse(reportsFrom).map { ChatsText.dayAndMonth($0, timeZone: ChatsText.bishkek) } ?? ""
            return ChatsText.string("report.error.notYet", ["date": date])
        case "chat_report_duplicate", "duplicate": return ChatsText.string("report.error.duplicate")
        case "chat_report_empty": return ChatsText.string("report.error.empty")
        case "chat_report_limit": return ChatsText.string("report.error.limit")
        case "report_comment_required", "comment_required": return ChatsText.string("report.error.commentRequired")
        case "chat_not_found": return ChatsText.string("report.error.notFound")
        default: return ChatsText.string("report.error.generic")
        }
    }

    /// The state of my right to write, as a line over the input; nil: nothing to say.
    static func notice(_ state: ChatSafetyState?, now: Date = Date()) -> (text: String, blocksSending: Bool)? {
        guard let state else { return nil }
        if let until = ChatDate.parse(state.muted_until), until > now {
            if state.muted_auto == true { return (ChatsText.string("safety.mutedAuto"), true) }
            let date = ChatsText.dayAndMonth(until, timeZone: ChatsText.bishkek)
            return (ChatsText.string("safety.muted", ["date": date]), true)
        }
        if state.warned_at != nil { return (ChatsText.string("safety.warned"), false) }
        return nil
    }

    static let reportReasons = ["fraud", "drugs", "harassment", "spam", "offensive", "other"]
}

/// The section's words (Chats.strings) outside SwiftUI's `Text`, and the few
/// formats they need.
enum ChatsText {
    static let table = "Chats"
    static let bishkek = TimeZone(identifier: "Asia/Bishkek") ?? .current

    static func string(_ key: String, _ values: [String: String] = [:]) -> String {
        fill(Bundle.main.localizedString(forKey: key, value: nil, table: table), values)
    }

    /// «{name} зовёт в поездку «{tour}»» with its values, as `fill` on the site.
    static func fill(_ template: String, _ values: [String: String]) -> String {
        var text = template
        for (name, value) in values { text = text.replacingOccurrences(of: "{\(name)}", with: value) }
        return text
    }

    static var locale: Locale { Locale(identifier: AppConfig.language) }

    /// «5 декабря».
    static func dayAndMonth(_ date: Date, timeZone: TimeZone = .current) -> String {
        let formatter = DateFormatter()
        formatter.locale = locale
        formatter.timeZone = timeZone
        formatter.setLocalizedDateFormatFromTemplate("dMMMM")
        return formatter.string(from: date)
    }

    /// A day the database names (yyyy-MM-dd): «5 декабря», the same on any phone.
    static func day(_ text: String?) -> String? {
        guard var parts = ChatDate.day(text) else { return nil }
        let utc = TimeZone(identifier: "UTC") ?? .current
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = utc
        parts.hour = 12
        guard let date = calendar.date(from: parts) else { return nil }
        return dayAndMonth(date, timeZone: utc)
    }

    /// The time of a row of a list: «09:12» today, «вчера», «пн» within a week, then «12 дек».
    static func rowTime(_ date: Date?, now: Date = Date(), calendar: Calendar = .current) -> String {
        guard let date else { return "" }
        let formatter = DateFormatter()
        formatter.locale = locale
        formatter.calendar = calendar
        formatter.timeZone = calendar.timeZone
        if calendar.isDate(date, inSameDayAs: now) {
            formatter.dateStyle = .none
            formatter.timeStyle = .short
        } else if let yesterday = calendar.date(byAdding: .day, value: -1, to: now), calendar.isDate(date, inSameDayAs: yesterday) {
            return string("time.yesterday")
        } else if let weekAgo = calendar.date(byAdding: .day, value: -6, to: calendar.startOfDay(for: now)), date >= weekAgo, date < now {
            formatter.setLocalizedDateFormatFromTemplate("EEE")
        } else if calendar.component(.year, from: date) == calendar.component(.year, from: now) {
            formatter.setLocalizedDateFormatFromTemplate("dMMM")
        } else {
            formatter.setLocalizedDateFormatFromTemplate("dMMMyy")
        }
        return formatter.string(from: date)
    }

    /// The hour and minute of a message.
    static func clock(_ date: Date?) -> String {
        guard let date else { return "" }
        let formatter = DateFormatter()
        formatter.locale = locale
        formatter.dateStyle = .none
        formatter.timeStyle = .short
        return formatter.string(from: date)
    }

    /// The header of a day in a conversation: «Сегодня», «Вчера», «5 декабря».
    static func dayHeader(_ date: Date, now: Date = Date(), calendar: Calendar = .current) -> String {
        if calendar.isDate(date, inSameDayAs: now) { return string("time.today") }
        if let yesterday = calendar.date(byAdding: .day, value: -1, to: now), calendar.isDate(date, inSameDayAs: yesterday) {
            return string("time.yesterdayTitle")
        }
        return dayAndMonth(date, timeZone: calendar.timeZone)
    }
}

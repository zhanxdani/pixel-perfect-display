import Foundation
import Observation
import SwiftUI

/// The site's bell as a screen (src/components/social/Notifications.tsx): the
/// same items, the same words, and a tap leads where the site's link leads.
enum Feed {
    /// The words of an item. `strings` gives a line of Chats.strings by its key.
    static func text(
        _ item: FeedItem,
        language: String = AppConfig.language,
        strings: (String) -> String = { ChatsText.string($0) }
    ) -> String {
        let data = item.data ?? .null
        if item.kind == "xp" { return xpText(data, language: language, strings: strings) }
        let key: String
        if item.kind == "trip_status" {
            if data["status"].string == "cancelled", data["tour_deleted"].isTrue {
                key = "feed.status.cancelledTourDeleted"
            } else {
                let status = data["status"].string ?? "accepted"
                key = statuses.contains(status) ? "feed.status.\(status)" : "feed.status.accepted"
            }
        } else if item.kind == "trip_member_left", data["ask"].isTrue {
            key = "feed.kind.trip_member_ask"
        } else if kinds.contains(item.kind) {
            key = "feed.kind.\(item.kind)"
        } else {
            // A kind added to the site after this build.
            return strings("feed.other")
        }
        return ChatsText.fill(strings(key), [
            "name": item.actor?.shortName ?? strings("feed.someone"),
            "tour": item.tour?.title ?? "",
            "date": ChatsText.day(data["starts_on"].string) ?? "",
        ])
    }

    static let kinds: Set<String> = [
        "friend_request", "friend_accepted", "go_with_you", "wish_match", "trip_invite", "trip_join_request",
        "trip_member_joined", "trip_member_left", "trip_booking_sent", "seat_free",
    ]
    static let statuses: Set<String> = ["accepted", "rejected", "completed", "cancelled", "approved", "dropped"]

    /// An experience event (xpBellText in src/lib/xpSocial.ts).
    static func xpText(_ data: ChatJSON, language: String, strings: (String) -> String) -> String {
        func pick(_ value: ChatJSON) -> String { value[language].string ?? value["ru"].string ?? "" }
        func number(_ value: ChatJSON) -> String { String(value.int ?? 0) }
        switch data["event"].string {
        case "achievement_unlocked":
            let name = pick(data["achievement"]).isEmpty ? (data["code"].string ?? "") : pick(data["achievement"])
            if let bonus = data["bonus"].int, bonus != 0 {
                return ChatsText.fill(strings("feed.xp.achievementBonus"), ["name": name, "xp": String(bonus)])
            }
            return ChatsText.fill(strings("feed.xp.achievement"), ["name": name])
        case "league_up", "league_down":
            let league = pick(data["league"]).isEmpty ? (data["to"].string ?? "") : pick(data["league"])
            let key = data["event"].string == "league_up" ? "feed.xp.leagueUp" : "feed.xp.leagueDown"
            return ChatsText.fill(strings(key), ["league": league])
        case "claim_decided":
            switch data["status"].string {
            case "approved": return ChatsText.fill(strings("feed.xp.claimApproved"), ["xp": number(data["xp"])])
            case "info_requested": return strings("feed.xp.claimInfo")
            // The moderator's decision was undone (docs/xp-claims.md).
            case "pending": return strings("feed.xp.claimReopened")
            default: return strings("feed.xp.claimRejected")
            }
        case "battle_region_place":
            return ChatsText.fill(strings("feed.xp.battlePlace"), [
                "region": pick(data["region_names"]), "place": number(data["place"]),
            ])
        case "battle_season_ending":
            // Nothing to catch up: the region leads.
            let leads = data["points_needed"].int == 0
            return ChatsText.fill(strings(leads ? "feed.xp.battleLeading" : "feed.xp.battleEnding"), [
                "days": number(data["days_left"]), "points": number(data["points_needed"]),
                "region": pick(data["region_names"]),
            ])
        case "season_result":
            return ChatsText.fill(strings("feed.xp.seasonResult"), [
                "region": pick(data["region_names"]), "place": number(data["place"]),
            ])
        default:
            return strings("feed.xp.battleOther")
        }
    }

    /// Where an item leads (`target` in Notifications.tsx); nil: nowhere.
    static func target(_ item: FeedItem) -> RouteTarget? {
        let data = item.data ?? .null
        if item.kind == "xp" {
            // The event's own page: /battle or /account/xp (xpBellHref).
            let path = data["path"].string.flatMap { $0.hasPrefix("/") && !$0.hasPrefix("//") ? $0 : nil }
            return RouteParser.parse(path: path ?? "/account")
        }
        if let code = item.trip?.code, !code.isEmpty {
            return .route(.web(path: "/trips/\(PushRoutes.escaped(code))"))
        }
        if item.kind == "friend_request" { return .route(.account(.friends)) }
        if item.kind == "friend_accepted", let username = item.actor?.username, !username.isEmpty {
            return .route(.web(path: "/u/\(PushRoutes.escaped(username))"))
        }
        guard let slug = item.tour?.slug, !slug.isEmpty else { return nil }
        // «Освободилось место»: the tour's page opens the form with that departure.
        if item.kind == "seat_free", let departure = data["departure_id"].string {
            return .route(.web(path: "/tours/\(PushRoutes.escaped(slug))?departure=\(PushRoutes.escaped(departure))"))
        }
        return .route(.tour(slug: slug))
    }
}

@MainActor
@Observable
final class FeedModel {
    private(set) var items: [FeedItem] = []
    private(set) var next: String?
    private(set) var isLoaded = false
    private(set) var isOffline = false
    /// The database has no social functions: the feed is not shown.
    private(set) var isUnavailable = false
    private(set) var loadingMore = false

    @ObservationIgnored let poller = Poller(.list)
    @ObservationIgnored private var owner: String?

    init() {
        poller.onTick { [weak self] in await self?.refresh() ?? true }
    }

    /// For previews and tests.
    convenience init(sample items: [FeedItem]) {
        self.init()
        self.items = items
        isLoaded = true
    }

    var hasUnread: Bool { items.contains { $0.read_at == nil } }

    func open(as account: String?) {
        guard account != owner else { return }
        owner = account
        items = []
        next = nil
        isLoaded = false
        isOffline = false
        isUnavailable = false
        if account != nil { poller.now() }
    }

    /// The first page again; pages loaded after it stay under it.
    @discardableResult
    func refresh() async -> Bool {
        guard let account = owner else { return true }
        do {
            let page = try await rpc(MyNotifications(p_before: nil, p_lang: AppConfig.language))
            guard account == owner else { return true }
            let first = page?.items ?? []
            let known = Set(first.map(\.id))
            let older = items.filter { !known.contains($0.id) }
            let merged = first + (items.count > first.count ? older : [])
            if merged != items { items = merged }
            if items.count <= first.count { next = page?.next }
            isLoaded = true
            isOffline = false
            isUnavailable = false
            return true
        } catch {
            guard account == owner else { return true }
            if RpcFailure.isOffline(error) {
                isOffline = true
                isLoaded = true
                return false
            }
            isUnavailable = RpcFailure.isMissingFunction(error)
            isLoaded = true
            return true
        }
    }

    func loadMore() async {
        guard let cursor = next, !loadingMore, let account = owner else { return }
        loadingMore = true
        defer { loadingMore = false }
        guard let page = try? await rpc(MyNotifications(p_before: cursor, p_lang: AppConfig.language)),
              account == owner else { return }
        let known = Set(items.map(\.id))
        items += page.items.filter { !known.contains($0.id) }
        next = page.next
    }

    /// Nil: all of them («Прочитать все»).
    func markRead(_ ids: [String]?) async {
        let now = ISO8601DateFormatter().string(from: Date())
        for index in items.indices where items[index].read_at == nil && (ids == nil || ids?.contains(items[index].id) == true) {
            items[index].read_at = now
        }
        if ids == nil { ChatsCounters.shared.bellRead() }
        _ = try? await rpc(MarkNotificationsRead(p_ids: ids))
        ChatsCounters.shared.refreshSoon()
    }
}

/// The feed: unread items are marked, «Прочитать все» on top, «Показать ещё» below.
struct FeedView: View {
    let model: FeedModel

    @Environment(Navigator.self) private var navigator
    @Environment(Reachability.self) private var network

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Space.l) {
                if !model.isLoaded {
                    LoadingState().frame(minHeight: 240)
                } else {
                    if model.isOffline {
                        ChatNote(text: ChatsText.string(model.items.isEmpty ? "feed.offline.empty" : "feed.offline"))
                    }
                    if model.hasUnread {
                        Button { Task { await model.markRead(nil) } } label: {
                            Label {
                                Text("feed.readAll", tableName: ChatsText.table)
                            } icon: {
                                Image(systemName: "checkmark.circle")
                            }
                        }
                        .capsuleButton(.secondary, fullWidth: false)
                    }
                    if model.items.isEmpty {
                        if !model.isOffline {
                            EmptyState(title: "feed.empty.title", message: "feed.empty", symbol: "bell", table: ChatsText.table)
                                .frame(minHeight: 240)
                        }
                    } else {
                        GlassCard(padding: 0) {
                            VStack(spacing: 0) {
                                ForEach(Array(model.items.enumerated()), id: \.element.id) { index, item in
                                    if index > 0 { Divider().padding(.leading, 72) }
                                    FeedRow(item: item) { open(item) }
                                }
                            }
                        }
                    }
                    if model.next != nil {
                        Button { Task { await model.loadMore() } } label: {
                            if model.loadingMore { ProgressView() } else { Text("feed.showMore", tableName: ChatsText.table) }
                        }
                        .capsuleButton(.secondary)
                        .disabled(model.loadingMore)
                    }
                }
            }
            .padding(Theme.Space.l)
        }
        .refreshable { await model.refresh() }
        .polling(model.poller)
        .onReceive(NotificationCenter.default.publisher(for: .chatsChanged)) { _ in model.poller.now() }
    }

    private func open(_ item: FeedItem) {
        if item.read_at == nil { Task { await model.markRead([item.id]) } }
        switch Feed.target(item) {
        case .tab(let tab): navigator.show(tab)
        case .route(let route): navigator.open(route)
        case nil: break
        }
    }
}

private struct FeedRow: View {
    let item: FeedItem
    let open: () -> Void

    private var leadsSomewhere: Bool { Feed.target(item) != nil }

    var body: some View {
        Button(action: open) {
            HStack(alignment: .top, spacing: Theme.Space.m) {
                if item.kind == "xp" {
                    ZStack {
                        Circle().fill(Color.accentColor.opacity(0.15))
                        Image(systemName: "trophy.fill").foregroundStyle(Color.accentColor)
                    }
                    .frame(width: 44, height: 44)
                    .accessibilityHidden(true)
                } else {
                    ChatAvatar(url: item.actor?.avatar_url, name: item.actor?.shortName)
                }
                VStack(alignment: .leading, spacing: 3) {
                    Text(verbatim: Feed.text(item))
                        .font(.subheadline)
                        .foregroundStyle(.primary)
                        .multilineTextAlignment(.leading)
                    Text(verbatim: ChatsText.rowTime(ChatDate.parse(item.created_at)))
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
                Spacer(minLength: Theme.Space.s)
                if item.read_at == nil {
                    Circle()
                        .fill(Color.accentColor)
                        .frame(width: 8, height: 8)
                        .padding(.top, 6)
                        .accessibilityLabel(Text("feed.unread", tableName: ChatsText.table))
                }
            }
            .padding(.horizontal, Theme.Space.l)
            .padding(.vertical, Theme.Space.m)
            .frame(minHeight: 44)
            .background(item.read_at == nil ? Color.accentColor.opacity(0.06) : Color.clear)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(leadsSomewhere ? .isButton : [])
    }
}

#Preview("Уведомления") {
    NavigationStack {
        FeedView(model: FeedModel(sample: ChatSamples.feed))
            .background(Theme.background)
            .navigationTitle(Text(verbatim: "Уведомления"))
    }
    .chatsPreview()
}

import Foundation
import WidgetKit

/// The app's half of the home-screen widgets (docs/ios-widgets.md): from the
/// tickets and the battle it makes `HomeWidgetData`, keeps it in the App Group
/// and asks the system to redraw the widgets when it changed.
@MainActor
enum HomeWidgets {
    /// After the tickets were read (WalletLaunch). `nil` — nobody is signed in.
    static func tickets(_ tickets: [WalletTicket]?, now: Date = .now) {
        guard let tickets else {
            save(.signedOut(language: AppConfig.language))
            return
        }
        var data = current()
        data.signedIn = true
        data.trip = trip(from: tickets, now: now)
        save(data)
    }

    /// After the battle was read: the Battle tab, or WalletLaunch on each return to the app.
    static func battle(_ battle: Battle) {
        var data = current()
        data.season = season(from: battle)
        save(data)
    }

    /// Reads the battle for the widget; without a network what is kept stays.
    static func refreshBattle() async {
        let person = PhoneOwner().person
        // The answer names the region of who asked: signed out meanwhile, it is not kept.
        guard let found = (try? await rpc(GetBattle())) ?? nil, PhoneOwner().person == person else { return }
        battle(found)
    }

    // MARK: From the app's data to the widget's

    /// The first trip that is not over yet: the tickets come nearest first.
    static func trip(from tickets: [WalletTicket], now: Date) -> HomeWidgetData.Trip? {
        tickets.sorted { ($0.date, $0.booking_id) < ($1.date, $1.booking_id) }
            .first { $0.end > now }
            .map {
                HomeWidgetData.Trip(
                    bookingID: $0.booking_id, title: $0.tour.title, place: $0.meeting.place,
                    day: $0.meeting.day_starts_at, meetingAt: $0.meeting.starts_at, endsAt: $0.ends_at
                )
            }
    }

    /// nil when no season is running: the widget then says so.
    static func season(from battle: Battle) -> HomeWidgetData.Season? {
        guard battle.running, let season = battle.season else { return nil }
        let regions = (battle.regions ?? []).sorted { $0.place < $1.place }
        let me = battle.me?.joined == true ? battle.me?.region : nil
        let mine = regions.first { $0.code == me }
        return HomeWidgetData.Season(
            name: season.names.text(),
            endsAt: BattleDates.parse(season.ends_at),
            region: me,
            regionName: me.map { BattleRegions.name($0) },
            place: mine?.place,
            points: mine?.points,
            regionsCount: max(regions.count, BattleRegions.codes.count),
            leaders: regions.prefix(3).map {
                .init(code: $0.code, name: BattleRegions.short($0.code), points: $0.points, place: $0.place)
            }
        )
    }

    // MARK: Keeping

    private static func current() -> HomeWidgetData {
        var data = HomeWidgetStore.read() ?? .signedOut(language: AppConfig.language)
        data.language = AppConfig.language
        return data
    }

    private static func save(_ data: HomeWidgetData) {
        if HomeWidgetStore.write(data) { WidgetCenter.shared.reloadAllTimelines() }
    }
}

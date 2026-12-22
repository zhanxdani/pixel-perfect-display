import Foundation

/// «Итоги года»: the numbers of one year, and the screens they make. Shown
/// from 20 December to the end of January.
struct YearReview: Equatable, Identifiable {
    struct Height: Equatable { let place: String; let metres: Int }

    let year: Int
    let trips: Int
    /// The places first visited this year.
    let newPlaces: Int
    let firstPlace: PassportStamp?
    /// Every region visited by the end of the year, and those of this year.
    let regions: Set<String>
    let newRegions: Set<String>
    let highest: Height?

    var id: Int { year }

    /// nil: nothing happened that year.
    init?(year: Int, trips: [Trip], passport: Passport) {
        func isThisYear(_ day: String) -> Bool { HikeDates.day(day)?.year == year }
        let trips = trips.filter { $0.year == year }
        let stamps = passport.stamps.filter { isThisYear($0.first_at) }
        guard !trips.isEmpty || !stamps.isEmpty else { return nil }
        self.year = year
        self.trips = trips.count
        newPlaces = stamps.count
        firstPlace = stamps.min { ($0.first_at, $0.name) < ($1.first_at, $1.name) }
        regions = Set(passport.regions.filter { (HikeDates.day($0.first_at)?.year ?? .max) <= year }.map(\.code))
        newRegions = Set(passport.regions.filter { isThisYear($0.first_at) }.map(\.code))
        highest = trips.compactMap { trip in
            trip.altitude.map { Height(place: trip.place ?? trip.title, metres: $0) }
        }.max { $0.metres < $1.metres }
    }

    var regionsLeft: Int { max(0, BattleRegions.codes.count - regions.count) }

    enum Slide: Equatable { case hello, places, regions, height, next }

    /// A number that is not there has no screen.
    var slides: [Slide] {
        [
            .hello,
            newPlaces > 0 ? .places : nil,
            regions.isEmpty ? nil : .regions,
            highest == nil ? nil : .height,
            .next,
        ].compactMap { $0 }
    }

    /// The year whose review is out on this day; nil the rest of the time.
    static func year(on date: Date = .now) -> Int? {
        let parts = HikeDates.calendar.dateComponents([.year, .month, .day], from: date)
        guard let year = parts.year, let month = parts.month, let day = parts.day else { return nil }
        if month == 12, day >= 20 { return year }
        return month == 1 ? year - 1 : nil
    }
}

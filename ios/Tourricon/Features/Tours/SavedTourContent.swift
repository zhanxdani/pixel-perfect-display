import Foundation

/// What is kept of a saved tour: everything its page says, so that the tour
/// opens without a network. Written by «Сохранить» (SavedToursStore), read by
/// other sections through `SavedTours` (SavedTours.swift).
struct SavedTourContent: Codable, Equatable, Sendable {
    struct Day: Codable, Equatable, Sendable {
        var number: Int
        var title: String?
        var text: String?
    }

    struct Departure: Codable, Equatable, Sendable, Identifiable {
        var id: String
        /// yyyy-MM-dd
        var startsOn: String
        /// As it was when the tour was saved.
        var seatsLeft: Int
        /// open, full or closed.
        var status: String
    }

    var id: String
    var slug: String
    /// The language the texts are in: "ru", "en" or "ky".
    var language: String
    var title: String
    var summary: String?
    var text: String?
    var regionName: String?
    var places: [String]
    var durationHours: Int?
    /// easy, medium or hard.
    var difficulty: String
    /// group or individual.
    var format: String
    var priceSom: Double
    var minParticipants: Int?
    var maxParticipants: Int?
    var minAge: Int?
    var startPoint: String?
    var endPoint: String?
    var days: [Day]
    var included: [String]
    var notIncluded: [String]
    var whatToBring: [String]
    var requirements: String?
    var organizerName: String?
    /// Digits with the country code, when the organizer shows a WhatsApp number.
    var organizerWhatsApp: String?
    var departures: [Departure]
    var allowsCustomDate: Bool
}

extension SavedTourContent {
    /// The page as loaded, in the shape that is kept.
    init(page: TourPageData, departures: TourDepartures, language: String) {
        let tour = page.tour
        var regions: [String] = []
        for name in page.locations.compactMap(\.region_name) where !regions.contains(name) { regions.append(name) }
        self.init(
            id: tour.id,
            slug: tour.slug,
            language: language,
            title: tour.title,
            summary: tour.short_description,
            text: tour.description,
            regionName: page.world.map { $0.countryNames.joined(separator: ", ") }.flatMap { $0.isEmpty ? nil : $0 }
                ?? (regions.isEmpty ? nil : regions.joined(separator: ", ")),
            places: page.locations.map(\.name),
            durationHours: tour.duration_hours,
            difficulty: tour.difficulty,
            format: tour.format,
            priceSom: tour.price_kgs,
            minParticipants: tour.min_participants,
            maxParticipants: tour.max_participants,
            minAge: tour.min_age,
            startPoint: tour.start_point,
            endPoint: tour.end_point,
            days: page.days.map { Day(number: $0.day_number, title: $0.title, text: $0.description) },
            included: tour.included,
            notIncluded: tour.not_included,
            whatToBring: tour.what_to_bring,
            requirements: tour.requirements,
            organizerName: page.organizer?.display_name,
            organizerWhatsApp: tour.whatsapp,
            departures: departures.departures.map {
                Departure(id: $0.id, startsOn: $0.starts_on, seatsLeft: $0.seats_left, status: $0.status)
            },
            allowsCustomDate: departures.allow_custom_date
        )
    }
}

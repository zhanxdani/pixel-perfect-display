import SwiftUI

/// The screens other sections reach by a route (App/Routes.swift): a tour and
/// a booking. A https://tourricon.com/tours/<slug> link opens the first one.
struct TourDestination: View {
    let slug: String

    var body: some View { TourPageScreen(slug: slug) }
}

struct BookingDestination: View {
    let id: String

    var body: some View { BookingDetailScreen(id: id) }
}

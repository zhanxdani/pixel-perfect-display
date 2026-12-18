import SwiftUI

/// The screens other sections reach by a route (App/Routes.swift): a tour and
/// a booking. For now the site's pages.
struct TourDestination: View {
    let slug: String

    var body: some View { WebScreen(path: Route.tour(slug: slug).webPath) }
}

struct BookingDestination: View {
    let id: String

    var body: some View { WebScreen(path: Route.booking(id: id).webPath) }
}

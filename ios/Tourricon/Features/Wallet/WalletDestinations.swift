import SwiftUI

/// The screen other sections reach by the route `.ticket(bookingID:)`
/// (App/Routes.swift): the ticket of a confirmed booking.
struct TicketDestination: View {
    let bookingID: String

    var body: some View { TicketScreen(bookingID: bookingID) }
}

import SwiftUI

/// What a confirmed booking offers on the phone, for another section's screen
/// (the booking's own screen, the nearest-tour card of «В походе»): the row
/// «Билет в Wallet» and the switch of the tour-day Live Activity.
///
///     WalletBookingCard(bookingID: booking.id, status: booking.status)
///
/// It draws nothing while there is nothing to offer: the booking is not
/// confirmed, or the phone has neither Wallet nor Live Activities.
struct WalletBookingCard: View {
    let bookingID: String
    /// The booking's status as the database names it; only «accepted» has a ticket.
    let status: String

    @Environment(Navigator.self) private var navigator
    @State private var passes = WalletPasses.shared
    @State private var day = TourDayActivity.shared

    var body: some View {
        if status == "accepted", passes.canOffer || day.isAllowedBySystem {
            RowGroup {
                if passes.canOffer {
                    ticketRow
                    if day.isAllowedBySystem { Divider() }
                }
                if day.isAllowedBySystem { LiveActivityToggle() }
            }
            .task { await passes.checkConfigured() }
        } else if status == "accepted" {
            // Nothing to show yet; the server may still say it signs passes.
            Color.clear.frame(height: 0).task { await passes.checkConfigured() }
        }
    }

    private var ticketRow: some View {
        Button {
            navigator.open(.ticket(bookingID: bookingID))
        } label: {
            HStack(spacing: Theme.Space.m) {
                Image(systemName: "wallet.pass")
                    .frame(width: 28)
                    .foregroundStyle(Color.accentColor)
                    .accessibilityHidden(true)
                Text("wallet.ticket.row", tableName: WalletText.table)
                Spacer(minLength: Theme.Space.s)
                if passes.isInWallet(bookingID: bookingID) {
                    StatusPill("wallet.ticket.inWallet", table: WalletText.table, tone: .good)
                }
                Image(systemName: "chevron.right")
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(.tertiary)
                    .accessibilityHidden(true)
            }
            .frame(minHeight: 44)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}

/// «Показывать тур на экране блокировки»: the person's switch for the
/// tour-day Live Activity.
struct LiveActivityToggle: View {
    @State private var day = TourDayActivity.shared

    var body: some View {
        Toggle(isOn: Binding(get: { day.isEnabled }, set: { day.setEnabled($0) })) {
            VStack(alignment: .leading, spacing: 2) {
                Text("wallet.activity.toggle", tableName: WalletText.table)
                Text("wallet.activity.toggle.hint", tableName: WalletText.table)
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
        }
        .tint(.accentColor)
        .frame(minHeight: 44)
        .padding(.vertical, Theme.Space.xs)
    }
}

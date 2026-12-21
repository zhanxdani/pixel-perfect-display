import PassKit
import SwiftUI

/// The ticket of one confirmed booking: what the pass says, «Добавить в
/// Apple Wallet» (or «Уже в Wallet»), and the switch of the tour-day Live
/// Activity.
struct TicketScreen: View {
    let bookingID: String

    @Environment(SessionStore.self) private var session
    @Environment(SignInGate.self) private var gate
    @State private var tickets = WalletTickets.shared
    @State private var passes = WalletPasses.shared
    @State private var day = TourDayActivity.shared
    @State private var loaded = false
    @State private var working = false
    @State private var adding: PassToAdd?
    @State private var notice: String?
    /// For previews: a ticket shown as it is, without the server.
    private let fixed: WalletTicket?

    init(bookingID: String) {
        self.bookingID = bookingID
        fixed = nil
    }

    init(ticket: WalletTicket) {
        bookingID = ticket.booking_id
        fixed = ticket
    }

    private var ticket: WalletTicket? { fixed ?? tickets.ticket(bookingID: bookingID) }

    var body: some View {
        Group {
            if fixed == nil, !session.isSignedIn, session.isReady {
                EmptyState(
                    title: "wallet.guest.title", symbol: "person.crop.circle", table: WalletText.table,
                    actionTitle: "wallet.guest.signIn"
                ) {
                    gate.signIn()
                }
            } else if let ticket {
                content(ticket)
            } else if loaded {
                EmptyState(
                    title: "wallet.missing.title", message: "wallet.missing.text", symbol: "ticket",
                    table: WalletText.table
                )
            } else {
                LoadingState()
            }
        }
        .background(Theme.background.ignoresSafeArea())
        .navigationTitle(Text("wallet.title", tableName: WalletText.table))
        .navigationBarTitleDisplayMode(.inline)
        .task(id: session.user?.id) { await load() }
        .sheet(item: $adding) { item in
            AddPassSheet(pass: item.pass) {
                adding = nil
                passes.readLibrary()
            }
            .ignoresSafeArea()
        }
        .alert(notice ?? "", isPresented: Binding(get: { notice != nil }, set: { if !$0 { notice = nil } })) {
            Button(WalletText.string("wallet.ok"), role: .cancel) {}
        }
    }

    private func load() async {
        guard fixed == nil else { return }
        await passes.checkConfigured()
        await tickets.refresh()
        loaded = true
        passes.readLibrary()
    }

    private func content(_ ticket: WalletTicket) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Space.l) {
                TicketCard(ticket: ticket)
                walletPart(ticket)
                if day.isAllowedBySystem {
                    RowGroup { LiveActivityToggle() }
                    if day.runningBookingID == ticket.booking_id {
                        Label {
                            Text("wallet.activity.running", tableName: WalletText.table)
                        } icon: {
                            Image(systemName: "lock.iphone").accessibilityHidden(true)
                        }
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                    }
                }
            }
            .padding(Theme.Space.l)
        }
        .refreshable { await load() }
    }

    @ViewBuilder
    private func walletPart(_ ticket: WalletTicket) -> some View {
        if !passes.deviceHasWallet {
            EmptyView()
        } else if passes.isConfigured != true {
            Text("wallet.notConfigured", tableName: WalletText.table)
                .font(.footnote)
                .foregroundStyle(.secondary)
        } else if passes.isInWallet(bookingID: ticket.booking_id) {
            VStack(alignment: .leading, spacing: Theme.Space.m) {
                HStack(spacing: Theme.Space.s) {
                    StatusPill("wallet.ticket.inWallet", table: WalletText.table, tone: .good)
                    if passes.isOutdated(ticket) {
                        StatusPill("wallet.ticket.outdated", table: WalletText.table, tone: .warning)
                    }
                }
                if passes.isOutdated(ticket) {
                    Button { Task { await add(ticket) } } label: {
                        Text("wallet.ticket.update", tableName: WalletText.table)
                    }
                    .capsuleButton(.primary)
                    .disabled(working)
                }
                Button { passes.show(bookingID: ticket.booking_id) } label: {
                    Text("wallet.ticket.open", tableName: WalletText.table)
                }
                .capsuleButton(.secondary)
            }
        } else {
            VStack(alignment: .leading, spacing: Theme.Space.s) {
                AddToWalletButton { Task { await add(ticket) } }
                    .frame(height: 52)
                    .frame(maxWidth: .infinity)
                    .opacity(working ? 0.5 : 1)
                    .allowsHitTesting(!working)
                    .accessibilityLabel(Text("wallet.ticket.add", tableName: WalletText.table))
                Text("wallet.ticket.hint", tableName: WalletText.table)
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
        }
    }

    /// Asks the server for the signed pass and hands it to Wallet: the system's
    /// own sheet for a new pass, a quiet replacement for one that is there.
    private func add(_ ticket: WalletTicket) async {
        guard !working else { return }
        working = true
        defer { working = false }
        do {
            let pass = try await passes.pass(bookingID: ticket.booking_id)
            if PKPassLibrary().containsPass(pass) {
                _ = PKPassLibrary().replacePass(with: pass)
                passes.readLibrary()
            } else {
                adding = PassToAdd(pass: pass)
            }
        } catch let failure as WalletPasses.Failure {
            notice = failure.text
        } catch {
            notice = WalletPasses.Failure.other.text
        }
    }
}

private struct PassToAdd: Identifiable {
    let id = UUID()
    let pass: PKPass
}

/// The ticket as a card in the pass's colours: the same facts the pass in
/// Wallet carries.
struct TicketCard: View {
    let ticket: WalletTicket

    var body: some View {
        VStack(alignment: .leading, spacing: Theme.Space.l) {
            HStack(alignment: .firstTextBaseline) {
                Text(verbatim: "Tourricon").font(.headline)
                Spacer(minLength: Theme.Space.m)
                fact("wallet.field.date", ticket.dateText, trailing: true)
            }
            VStack(alignment: .leading, spacing: 2) {
                label("wallet.field.tour")
                Text(verbatim: ticket.tour.title).font(.title2.weight(.semibold)).fixedSize(horizontal: false, vertical: true)
            }
            HStack(alignment: .top) {
                fact("wallet.field.time", ticket.meeting.time ?? WalletText.string("wallet.field.unknown"))
                Spacer(minLength: Theme.Space.m)
                fact("wallet.field.people", String(ticket.people), trailing: true)
            }
            HStack(alignment: .top) {
                fact("wallet.field.place", ticket.meeting.place ?? WalletText.string("wallet.field.unknown"))
                Spacer(minLength: Theme.Space.m)
                fact("wallet.field.reference", ticket.reference, trailing: true)
            }
            if let name = ticket.organizer.name, !name.isEmpty {
                Divider().overlay(Theme.onAccent.opacity(0.3))
                fact("wallet.field.guide", [name, ticket.organizer.phone].compactMap { $0 }.joined(separator: " · "))
            }
        }
        .foregroundStyle(Theme.onAccent)
        .padding(Theme.Space.xl)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.accentColor, in: RoundedRectangle(cornerRadius: Theme.Radius.card, style: .continuous))
        .accessibilityElement(children: .combine)
    }

    private func label(_ key: String) -> some View {
        Text(verbatim: WalletText.string(key))
            .font(.caption2.weight(.semibold))
            .textCase(.uppercase)
            .opacity(0.75)
    }

    private func fact(_ key: String, _ value: String, trailing: Bool = false) -> some View {
        VStack(alignment: trailing ? .trailing : .leading, spacing: 2) {
            label(key)
            Text(verbatim: value)
                .font(.subheadline.weight(.medium))
                .multilineTextAlignment(trailing ? .trailing : .leading)
                .fixedSize(horizontal: false, vertical: true)
        }
    }
}

#Preview("Ticket") {
    NavigationStack { TicketScreen(ticket: .sample()) }
        .environment(Navigator())
        .environment(SessionStore.shared)
        .environment(SignInGate.shared)
}

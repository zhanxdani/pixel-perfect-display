import SwiftUI

/// The «Профиль» tab: the app's own screen. A guest is offered to sign in; a
/// signed-in person sees who they are and the sections of their cabinet, which
/// for now open as the site's pages. Words: Profile.strings.
struct ProfileRoot: View {
    @Environment(Navigator.self) private var navigator
    @Environment(SessionStore.self) private var session
    @Environment(SignInGate.self) private var gate

    @State private var model = ProfileModel()
    @State private var confirmSignOut = false

    private static let table = "Profile"

    var body: some View {
        ScrollView {
            VStack(spacing: Theme.Space.xl) {
                if !session.isReady {
                    LoadingState().frame(minHeight: 240)
                } else if session.isSignedIn {
                    signedIn
                } else {
                    guest
                }
            }
            .padding(Theme.Space.l)
        }
        .background(Theme.background)
        .navigationTitle(Text("profile.title", tableName: Self.table))
        .task(id: session.user?.id) { await model.load(userID: session.user?.id.uuidString.lowercased()) }
        .refreshable { await model.load(userID: session.user?.id.uuidString.lowercased(), force: true) }
        .confirmationDialog(
            Text("profile.signOut.question", tableName: Self.table),
            isPresented: $confirmSignOut,
            titleVisibility: .visible
        ) {
            Button(role: .destructive) {
                Task { await session.signOut() }
            } label: {
                Text("profile.signOut", tableName: Self.table)
            }
        }
    }

    // MARK: - A guest

    @ViewBuilder private var guest: some View {
        GlassCard(padding: Theme.Space.xl) {
            VStack(spacing: Theme.Space.l) {
                Image(systemName: "person.crop.circle")
                    .font(.system(size: 56, weight: .light))
                    .foregroundStyle(Color.accentColor)
                    .accessibilityHidden(true)
                Text("profile.guest.title", tableName: Self.table)
                    .font(.title2.weight(.semibold))
                    .multilineTextAlignment(.center)
                Text("profile.guest.text", tableName: Self.table)
                    .font(.callout)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
                Button { gate.signIn() } label: { Text("profile.guest.signIn", tableName: Self.table) }
                    .capsuleButton(.primary)
            }
            .frame(maxWidth: .infinity)
        }
    }

    // MARK: - Signed in

    @ViewBuilder private var signedIn: some View {
        header
        VStack(alignment: .leading, spacing: Theme.Space.s) {
            SectionHeader("profile.section.travel", table: Self.table)
            RowGroup {
                ListRow("profile.row.bookings", symbol: "ticket", table: Self.table) {
                    navigator.open(.web(path: "/account/bookings"))
                }
                Divider()
                ListRow("profile.row.reviews", symbol: "star", table: Self.table) {
                    navigator.open(.web(path: "/account/reviews"))
                }
                Divider()
                ListRow("profile.row.friends", symbol: "person.2", table: Self.table) {
                    navigator.open(.web(path: "/account/friends"))
                }
            }
        }
        if model.isOrganizer {
            VStack(alignment: .leading, spacing: Theme.Space.s) {
                SectionHeader("profile.section.business", table: Self.table)
                RowGroup {
                    ListRow("profile.row.organizer", symbol: "briefcase", table: Self.table) {
                        navigator.open(.organizer(.dashboard))
                    }
                }
            }
        }
        RowGroup {
            ListRow("profile.row.notifications", symbol: "bell", table: Self.table) {
                navigator.open(.notificationSettings)
            }
            Divider()
            ListRow("profile.row.settings", symbol: "gearshape", table: Self.table) {
                navigator.open(.web(path: "/account/settings"))
            }
        }
        Button(role: .destructive) { confirmSignOut = true } label: {
            Text("profile.signOut", tableName: Self.table)
        }
        .capsuleButton(.destructive)
    }

    private var header: some View {
        GlassCard {
            HStack(spacing: Theme.Space.l) {
                avatar
                VStack(alignment: .leading, spacing: Theme.Space.xs) {
                    if let name = model.profile?.displayName {
                        Text(verbatim: name).font(.title3.weight(.semibold))
                    } else {
                        Text("profile.noName", tableName: Self.table).font(.title3.weight(.semibold))
                    }
                    if let username = model.profile?.username, !username.isEmpty {
                        Text(verbatim: "@" + username).font(.callout).foregroundStyle(.secondary)
                    } else if let email = session.user?.email, !email.hasSuffix("@users.tourricon.app") {
                        // Not the service address of a Telegram or WhatsApp account (isServiceEmail on the site).
                        Text(verbatim: email).font(.callout).foregroundStyle(.secondary)
                    }
                }
                Spacer(minLength: 0)
            }
        }
        .contentShape(Rectangle())
        .onTapGesture { navigator.open(.web(path: "/account/profile")) }
        .accessibilityAddTraits(.isButton)
    }

    private var avatar: some View {
        ZStack {
            Circle().fill(Color.accentColor.opacity(0.15))
            Image(systemName: "person.fill").font(.title2).foregroundStyle(Color.accentColor)
            if let raw = model.profile?.avatar_url, let url = URL(string: raw) {
                AsyncImage(url: url) { image in
                    image.resizable().scaledToFill()
                } placeholder: {
                    Color.clear
                }
            }
        }
        .frame(width: 64, height: 64)
        .clipShape(Circle())
        .accessibilityHidden(true)
    }
}

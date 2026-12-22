import CoreImage.CIFilterBuiltins
import SwiftUI

/// The person's own link: what it leads to and who it shows.
struct MyCard: Identifiable, Equatable {
    var name: String
    var username: String
    var photo: String?
    var cover: TravellerCover

    var id: String { username }
    var link: URL { FriendsRules.inviteURL(username) }

    init(name: String, username: String, photo: String? = nil, cover: TravellerCover = .teal) {
        self.name = name
        self.username = username
        self.photo = photo
        self.cover = cover
    }

    /// Nil: without a nickname there is no page to lead to.
    init?(_ profile: ProfileSummary?) {
        guard let profile, let username = profile.username, !username.isEmpty else { return nil }
        self.init(
            name: profile.displayName ?? "@" + username, username: username, photo: profile.avatar_url, cover: TravellerCover(profile.cover)
        )
    }
}

enum QRPicture {
    /// The code of a link, one pixel a module: drawn large without smoothing.
    static func make(_ link: URL) -> CGImage? {
        let filter = CIFilter.qrCodeGenerator()
        filter.message = Data(link.absoluteString.utf8)
        filter.correctionLevel = "M"
        guard let image = filter.outputImage else { return nil }
        return CIContext().createCGImage(image, from: image.extent)
    }
}

/// «Позовите друзей», or just the link when there are friends already.
struct InviteCard: View {
    let card: MyCard
    let isLonely: Bool
    let onCode: () -> Void

    /// +100 XP for a friend's first tour, where the battle is on (docs/xp.md).
    @State private var givesXp = false

    var body: some View {
        VStack(alignment: .leading, spacing: Theme.Space.s) {
            if !isLonely { SectionHeader("link.title", table: FriendsText.table) }
            GlassCard {
                VStack(alignment: .leading, spacing: Theme.Space.m) {
                    if isLonely {
                        Text(verbatim: FriendsText.s("invite.title")).font(.title3.weight(.semibold))
                        Text(verbatim: FriendsText.s("invite.text")).font(.callout).foregroundStyle(.secondary)
                    } else {
                        Text(verbatim: card.link.absoluteString.replacingOccurrences(of: "https://", with: "").replacingOccurrences(of: "?ref=1", with: ""))
                            .font(.callout)
                            .foregroundStyle(.secondary)
                            .textSelection(.enabled)
                    }
                    if givesXp {
                        Label { Text(verbatim: FriendsText.s("invite.xp")) } icon: { Image(systemName: "gift").foregroundStyle(Color.accentColor) }
                            .font(.footnote)
                    }
                    ShareMyLink(card: card).capsuleButton(.primary)
                    Button(action: onCode) {
                        Label { Text(verbatim: FriendsText.s("link.qr")) } icon: { Image(systemName: "qrcode") }
                    }
                    .capsuleButton(.secondary)
                }
            }
        }
        .task {
            guard isLonely, let flags = try? await rpc(GetSiteFlags()) else { return }
            givesXp = BattleFlags.audience("battle", in: flags) == .on
        }
    }
}

struct ShareMyLink: View {
    let card: MyCard

    var body: some View {
        ShareLink(item: card.link, message: Text(verbatim: FriendsText.s("link.message"))) {
            Label { Text(verbatim: FriendsText.s("link.share")) } icon: { Image(systemName: "square.and.arrow.up") }
        }
    }
}

/// The QR code to show to somebody next to you: on a tour, at the fire.
struct MyCardSheet: View {
    let card: MyCard

    @Environment(\.dismiss) private var dismiss
    @State private var code: CGImage?
    @State private var copied = 0

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: Theme.Space.l) {
                    poster
                    Text(verbatim: FriendsText.s("qr.text"))
                        .font(.callout)
                        .foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                    ShareMyLink(card: card).capsuleButton(.primary)
                    Button {
                        UIPasteboard.general.url = card.link
                        copied += 1
                    } label: {
                        Label { Text(verbatim: FriendsText.s(copied > 0 ? "link.copied" : "link.copy")) } icon: {
                            Image(systemName: copied > 0 ? "checkmark" : "link").contentTransition(.symbolEffect(.replace))
                        }
                    }
                    .capsuleButton(.secondary)
                }
                .padding(Theme.Space.l)
            }
            .background(Theme.background)
            .navigationTitle(Text(verbatim: FriendsText.s("link.qr")))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button { dismiss() } label: { Image(systemName: "xmark") }
                        .accessibilityLabel(Text(verbatim: AccountText.s("done")))
                }
            }
        }
        .task { code = QRPicture.make(card.link) }
        .sensoryFeedback(.success, trigger: copied)
    }

    private var poster: some View {
        VStack(spacing: Theme.Space.m) {
            ChatAvatar(url: card.photo, name: card.name, size: 72)
                .background(Theme.surface, in: Circle())
                .padding(4)
                .background(.white, in: Circle())
            VStack(spacing: 2) {
                Text(verbatim: card.name).font(.title3.weight(.bold))
                Text(verbatim: "@" + card.username).font(.callout)
            }
            .foregroundStyle(.white)
            .shadow(color: .black.opacity(0.35), radius: 4, y: 1)
            .multilineTextAlignment(.center)
            // Black on white in the dark theme too: a camera reads nothing else well.
            Group {
                if let code {
                    Image(decorative: code, scale: 1).interpolation(.none).resizable().scaledToFit()
                } else {
                    Color.white
                }
            }
            .frame(maxWidth: 240)
            .aspectRatio(1, contentMode: .fit)
            .padding(Theme.Space.m)
            .background(.white, in: RoundedRectangle(cornerRadius: Theme.Radius.control, style: .continuous))
        }
        .padding(Theme.Space.xl)
        .frame(maxWidth: .infinity)
        .background { CoverBand(cover: card.cover) }
        .clipShape(RoundedRectangle(cornerRadius: Theme.Radius.card, style: .continuous))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(verbatim: FriendsText.s("qr.label", ["name": card.name])))
        .accessibilityAddTraits(.isImage)
    }
}

#Preview("Ваш QR-код") {
    MyCardSheet(card: MyCard(name: "Айгуль Тестова", username: "aigul", cover: .sunset))
}

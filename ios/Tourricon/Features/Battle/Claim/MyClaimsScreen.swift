import SwiftUI

/// «Мои отметки»: the claims that still wait in the phone, then the ones the
/// server has — with the status, the moderator's reason and question
/// (my_xp_claims, the site's /account/xp/claims).
struct MyClaimsScreen: View {
    @Environment(Outbox.self) private var outbox
    @Environment(Reachability.self) private var network
    @Environment(SessionStore.self) private var session
    @State private var claims: Loadable<[MyXpClaim]> = .loading

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Space.l) {
                let waiting = waitingClaims
                if !waiting.isEmpty {
                    BattleHeader(key: "claims.inPhone")
                    ForEach(waiting, id: \.id) { item in
                        WaitingClaimCard(
                            item: item,
                            online: network.isOnline,
                            onSendAgain: { outbox.tryAgain(item.id) },
                            onRemove: { outbox.remove(item.id) }
                        )
                    }
                    if network.isOnline, waiting.contains(where: { $0.failedAt == nil }) {
                        Button(BT.s("claims.sendNow")) { outbox.retryNow() }.capsuleButton(.secondary)
                    }
                }
                switch claims {
                case .loading:
                    BattleLoading()
                case .failed(let text):
                    BattleNotice(title: BT.s("claims.failed"), text: text, actionTitle: BT.s("action.retry")) {
                        Task { await load() }
                    }
                case .loaded(let list):
                    if list.isEmpty, waiting.isEmpty {
                        BattleNotice(symbol: "mountain.2", title: BT.s("claims.empty.title"), text: BT.s("claims.empty.text"))
                    } else if !list.isEmpty {
                        BattleHeader(key: "claims.sent")
                        ForEach(list) { claim in
                            ClaimCard(claim: claim) { await load() }
                        }
                    }
                }
            }
            .padding(Theme.Space.l)
        }
        .refreshable { await load() }
        .navigationTitle(BT.s("claims.title"))
        .navigationBarTitleDisplayMode(.inline)
        .battleScreen()
        .task { await load() }
        // A claim that left the phone is on the server's list now.
        .onChange(of: outbox.pendingCount(ClaimQueue.kind)) { _, _ in Task { await load() } }
    }

    private var waitingClaims: [OutboxItem] {
        _ = outbox.pendingCount(ClaimQueue.kind)
        _ = outbox.rejected[ClaimQueue.kind]
        return outbox.operations(ClaimQueue.kind)
    }

    private func load() async {
        guard session.isSignedIn else { claims = .loaded([]); return }
        do {
            claims = .loaded(try await rpc(MyXpClaims()) ?? [])
        } catch {
            if claims.value == nil { claims = .failed(BattleError.text(error)) }
        }
    }
}

/// A claim that is still in the phone.
private struct WaitingClaimCard: View {
    let item: OutboxItem
    let online: Bool
    let onSendAgain: () -> Void
    let onRemove: () -> Void
    @State private var asking = false

    var body: some View {
        let payload = try? JSONDecoder().decode(ClaimPayload.self, from: item.payload)
        let state = ClaimDelivery.state(of: item, online: online)
        BattleCard {
            VStack(alignment: .leading, spacing: Theme.Space.m) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(payload?.placeName ?? BT.s("claims.unknown")).font(.headline)
                    Text(BT.date(item.createdAt, time: true, zone: .current))
                        .font(.footnote)
                        .foregroundStyle(BattleTheme.secondaryText)
                }
                DeliveryNote(state: state)
                if let payload, !state.isRefused, payload.estimatedXp > 0 {
                    Text(BT.f("saved.estimate.short", BT.number(payload.estimatedXp)))
                        .font(.footnote)
                        .foregroundStyle(BattleTheme.gold)
                }
                if state.refusal == .forNow {
                    Button(BT.s("claims.sendAgain"), action: onSendAgain)
                        .capsuleButton(.primary).tint(BattleTheme.button)
                }
                // Only a claim that nothing can save leaves at once: the others
                // still have the photo from the hike.
                let isOver = state.refusal == .final
                Button(BT.s(isOver ? "claims.dismiss" : "claims.delete")) {
                    if isOver { onRemove() } else { asking = true }
                }
                .capsuleButton(.secondary)
            }
        }
        .confirmationDialog(BT.s("claims.delete.ask"), isPresented: $asking, titleVisibility: .visible) {
            Button(BT.s("claims.delete"), role: .destructive, action: onRemove)
            Button(BT.s("action.cancel"), role: .cancel) {}
        }
    }
}

/// A claim the server has.
private struct ClaimCard: View {
    let claim: MyXpClaim
    let onChanged: () async -> Void
    @State private var answer = ""
    @State private var busy = false
    @State private var problem: String?

    var body: some View {
        BattleCard {
            VStack(alignment: .leading, spacing: Theme.Space.m) {
                HStack(alignment: .top) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(claim.place).font(.headline)
                        Text(subtitle).font(.footnote).foregroundStyle(BattleTheme.secondaryText)
                    }
                    Spacer(minLength: Theme.Space.s)
                    BattlePill(text: BT.s("claim.status.\(claim.status)"), color: statusColor)
                }
                if let path = claim.photos?.first?.path {
                    ClaimPhotoThumb(path: path)
                }
                if claim.status == "approved", let xp = claim.xp_awarded {
                    Label(BT.f("claims.awarded", BT.number(xp)), systemImage: "checkmark.seal.fill")
                        .font(.callout.weight(.semibold))
                        .foregroundStyle(BattleTheme.gold)
                }
                if claim.status == "rejected" {
                    Text(BT.f("claims.reason", reason)).font(.callout)
                }
                if let question = claim.info_request, !question.isEmpty {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(BT.s("claims.question")).font(.caption).foregroundStyle(BattleTheme.secondaryText)
                        Text(question).font(.callout)
                    }
                }
                if let sent = claim.info_text, !sent.isEmpty {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(BT.s("claims.answer.sent")).font(.caption).foregroundStyle(BattleTheme.secondaryText)
                        Text(sent).font(.callout)
                    }
                }
                if claim.status == "info_requested" {
                    BattleField(label: BT.s("claims.answer"), hint: BT.s("claims.answer.hint")) {
                        TextField(BT.s("claims.answer"), text: $answer, axis: .vertical)
                            .lineLimit(2...6)
                            .padding(.vertical, Theme.Space.s)
                    }
                    BattleProblem(text: problem)
                    Button(action: send) {
                        if busy { ProgressView() } else { Text(BT.s("claims.answer.send")) }
                    }
                    .capsuleButton(.primary).tint(BattleTheme.button)
                    .disabled(busy || answer.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }
            }
        }
    }

    private var subtitle: String {
        var parts = [BT.s("claim.kind.\(claim.kind)"), BT.date(claim.hike_date)]
        if let altitude = claim.altitude { parts.append(BT.f("claim.metres", BT.number(altitude))) }
        return parts.joined(separator: " · ")
    }

    private var reason: String {
        guard let code = claim.reason_code else { return BT.s("claim.reason.other") }
        return BT.has("claim.reason.\(code)") ? BT.s("claim.reason.\(code)") : code
    }

    private var statusColor: Color {
        switch claim.status {
        case "approved": .green
        case "rejected": Color(red: 1, green: 0.55, blue: 0.5)
        case "info_requested": BattleTheme.gold
        default: BattleTheme.accentSoft
        }
    }

    private func send() {
        busy = true
        problem = nil
        Task {
            defer { busy = false }
            do {
                _ = try await rpc(AddXpClaimInfo(p_claim: claim.id, p_text: String(answer.trimmingCharacters(in: .whitespacesAndNewlines).prefix(ClaimLimits.textMax))))
                answer = ""
                await onChanged()
            } catch {
                problem = BattleError.text(error)
            }
        }
    }
}

/// A claim's photo from the private bucket, by a signed address for an hour.
private struct ClaimPhotoThumb: View {
    let path: String
    @State private var url: URL?

    var body: some View {
        RemotePhoto(url: url, label: BT.s("claim.photo"))
            .frame(maxWidth: .infinity)
            .frame(height: 160)
            .clipShape(RoundedRectangle(cornerRadius: Theme.Radius.control, style: .continuous))
            .task(id: path) {
                url = try? await Backend.client.storage.from(ClaimPhoto.bucket).createSignedURL(path: path, expiresIn: 3600)
            }
    }
}

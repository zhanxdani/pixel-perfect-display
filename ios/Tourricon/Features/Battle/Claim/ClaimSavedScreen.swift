import SwiftUI

/// «Отметка сохранена» (the prototype's artboard 14): what is attached to the
/// photo, where the claim is — waiting for a network, being sent, with the
/// moderator, or refused by a rule of the server with the server's words (and
/// whether it can be sent again) — and the experience as an estimate, never as
/// granted.
struct ClaimSavedScreen: View {
    let operationID: UUID
    let payload: ClaimPayload
    let onAnother: () -> Void
    let onDone: () -> Void

    @Environment(Outbox.self) private var outbox
    @Environment(Reachability.self) private var network

    var body: some View {
        let state = ClaimDelivery.state(of: operationID, in: outbox, online: network.isOnline)
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Space.l) {
                VStack(alignment: .leading, spacing: Theme.Space.xs) {
                    Text(BT.s(state.titleKey)).font(.title2.weight(.bold)).accessibilityAddTraits(.isHeader)
                    Text(payload.placeName).font(.body).foregroundStyle(BattleTheme.secondaryText)
                }
                BattleCard {
                    VStack(alignment: .leading, spacing: Theme.Space.m) {
                        Text(BT.s("saved.attached")).font(.headline)
                        StampList(stamp: payload.stamp)
                    }
                }
                DeliveryNote(state: state)
                if !state.isRefused, payload.estimatedXp > 0 {
                    Label(BT.f("saved.estimate", BT.number(payload.estimatedXp)), systemImage: "sparkles")
                        .font(.callout)
                        .foregroundStyle(BattleTheme.gold)
                }
                VStack(spacing: Theme.Space.m) {
                    Button(BT.s("saved.another"), action: onAnother).capsuleButton(.secondary)
                    Button(BT.s("action.done"), action: onDone).capsuleButton(.primary).tint(BattleTheme.button)
                }
                .padding(.top, Theme.Space.s)
            }
            .padding(Theme.Space.l)
        }
        .navigationTitle(BT.s("saved.title"))
        .navigationBarTitleDisplayMode(.inline)
        .navigationBarBackButtonHidden()
    }
}

/// Where a claim of the outbox is.
enum ClaimDelivery: Equatable {
    /// In the phone, no network.
    case waitsForNetwork
    /// In the phone, being sent or waiting for the next try.
    case sending
    /// The server has it: the moderator's turn.
    case sent
    /// The server refused it; its message («code: text»).
    case refused(String)

    var isRefused: Bool { refusal != nil }

    /// What the refusal leaves to do; nil when there is none.
    var refusal: ClaimRefusal? { if case .refused(let message) = self { ClaimRefusal(message) } else { nil } }

    var titleKey: String {
        switch self {
        case .waitsForNetwork, .sending: "saved.title"
        case .sent: "saved.title.sent"
        case .refused: "saved.title.refused"
        }
    }

    /// An operation that is no longer in the outbox was taken by the server.
    @MainActor
    static func state(of id: UUID, in outbox: Outbox, online: Bool) -> ClaimDelivery {
        // Reading the counts makes the view follow the queue.
        _ = outbox.pendingCount(ClaimQueue.kind)
        _ = outbox.rejected[ClaimQueue.kind]
        guard let item = outbox.operations(ClaimQueue.kind).first(where: { $0.id == id }) else { return .sent }
        return state(of: item, online: online)
    }

    @MainActor
    static func state(of item: OutboxItem, online: Bool) -> ClaimDelivery {
        if item.failedAt != nil { return .refused(item.lastError ?? "") }
        return online ? .sending : .waitsForNetwork
    }
}

struct DeliveryNote: View {
    let state: ClaimDelivery

    var body: some View {
        switch state {
        case .waitsForNetwork:
            note("wifi.slash", BT.s("saved.waits.title"), BT.s("saved.waits.text"), BattleTheme.gold)
        case .sending:
            note("arrow.up.circle", BT.s("saved.sending.title"), BT.s("saved.sending.text"), BattleTheme.accentSoft)
        case .sent:
            note("checkmark.circle.fill", BT.s("saved.sent.title"), BT.s("saved.sent.text"), .green)
        case .refused(let message):
            let reason = BattleError.text(forMessage: message)
            note(
                "xmark.octagon.fill", BT.s("saved.refused.title"),
                state.refusal == .forNow ? "\(reason)\n\(BT.s("claims.kept"))" : reason,
                Color(red: 1, green: 0.55, blue: 0.5)
            )
        }
    }

    private func note(_ symbol: String, _ title: String, _ text: String, _ color: Color) -> some View {
        HStack(alignment: .top, spacing: Theme.Space.m) {
            Image(systemName: symbol).font(.title3).foregroundStyle(color).accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.callout.weight(.semibold))
                Text(text).font(.callout).foregroundStyle(BattleTheme.secondaryText)
            }
        }
        .padding(Theme.Space.m)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(color.opacity(0.12), in: RoundedRectangle(cornerRadius: Theme.Radius.control, style: .continuous))
        .accessibilityElement(children: .combine)
    }
}

/// The whole «Отметить поход»: the camera, the form, «Отметка сохранена».
/// Shown over the tab; the person is signed in by then (SignInGate).
struct CheckinFlow: View {
    private enum Step {
        case capture
        case form(CapturedShot)
        case saved(UUID, ClaimPayload)
    }

    @Environment(\.dismiss) private var dismiss
    @State private var step: Step = .capture

    var body: some View {
        NavigationStack {
            Group {
                switch step {
                case .capture:
                    CaptureScreen(onShot: { step = .form($0) }, onCancel: { dismiss() })
                case .form(let shot):
                    ClaimFormScreen(shot: shot, onSaved: { step = .saved($0, $1) }, onRetake: { step = .capture })
                case .saved(let id, let payload):
                    ClaimSavedScreen(operationID: id, payload: payload, onAnother: { step = .capture }, onDone: { dismiss() })
                }
            }
            .battleScreen()
        }
    }
}

#Preview("Отметка сохранена") {
    var form = ClaimForm(stamp: BattleSamples.stamp)
    form.place = "Перевал Адыгене"
    form.region = "chui"
    let payload = ClaimPayload(form: form, userID: "u", photos: [], stamp: BattleSamples.stamp, rules: ClaimRules(rules: BattleSamples.catalog.rules))
    return NavigationStack {
        ClaimSavedScreen(operationID: UUID(), payload: payload, onAnother: {}, onDone: {})
            .battleScreen()
    }
    .environment(Outbox.shared)
    .environment(Reachability.shared)
}

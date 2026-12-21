import Observation
import SwiftUI

/// The participants of a departure or of a date (docs/departures.md,
/// «Участники выезда»). The list is kept on the phone after every read, so it
/// opens without a network.
@MainActor
@Observable
final class ParticipantsModel {
    enum State: Equatable {
        case loading, ready
        case failed(String)
    }

    private(set) var state: State = .loading
    private(set) var list: ParticipantsList?
    /// Set when the list on the screen is the phone's copy: when it was saved.
    private(set) var savedAt: Date?
    private(set) var busy: Set<String> = []

    let source: ParticipantsSource
    let ownerID: String
    @ObservationIgnored private let store: ParticipantsStore?
    @ObservationIgnored private var isSample = false

    init(source: ParticipantsSource, ownerID: String, store: ParticipantsStore? = .shared, sample: ParticipantsList? = nil) {
        self.source = source
        self.ownerID = ownerID
        self.store = store
        if let sample {
            list = sample
            state = .ready
            isSample = true
        }
    }

    private func fetch() async throws -> ParticipantsList {
        switch source {
        case .departure(let id):
            try await rpc(OrganizerDepartureParticipants(p_departure_id: id))
        case .date(let tourID, let day):
            try await rpc(OrganizerDateParticipants(p_tour_id: tourID, p_date: day))
        }
    }

    func load() async {
        guard !isSample else { return }
        do {
            let fresh = try await fetch()
            list = fresh
            savedAt = nil
            state = .ready
            store?.save(fresh, source: source, owner: ownerID)
        } catch {
            // No network: the copy on the phone, with the time it was saved.
            if RpcFailure.isOffline(error), let saved = store?.saved(source, owner: ownerID) {
                list = saved.list
                savedAt = saved.savedAt
                state = .ready
            } else if state != .ready {
                state = .failed(OrgText.error(error, .participants))
            }
        }
    }

    /// «Пришёл», «Не пришёл» or nil to take the mark back. Answers the text of
    /// a failure, or nil.
    func mark(_ participant: Participant, as status: String?) async -> String? {
        guard !isSample else { return nil }
        busy.insert(participant.id)
        defer { busy.remove(participant.id) }
        do {
            _ = try await rpc(OrganizerMarkAttendance(p_booking_id: participant.id, p_status: status))
        } catch {
            return OrgText.error(error, .participants)
        }
        await load()
        return nil
    }
}

struct ParticipantsScreen: View {
    let organizer: OrganizerProfile

    @Environment(Navigator.self) private var navigator
    @Environment(\.openURL) private var openURL
    @State private var model: ParticipantsModel
    @State private var notice: OrganizerNotice?

    init(organizer: OrganizerProfile, source: ParticipantsSource, model: ParticipantsModel? = nil) {
        self.organizer = organizer
        _model = State(initialValue: model ?? ParticipantsModel(source: source, ownerID: organizer.id))
    }

    var body: some View {
        Group {
            switch model.state {
            case .loading:
                LoadingState()
            case .failed(let text):
                OrganizerFailure(text: text) { Task { await model.load() } }
            case .ready:
                if let list = model.list { content(list) }
            }
        }
        .background(Theme.background)
        .navigationTitle(Text("participants.title", tableName: OrgText.table))
        .navigationBarTitleDisplayMode(.inline)
        .task { await model.load() }
        .refreshable { await model.load() }
    }

    private func content(_ list: ParticipantsList) -> some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: Theme.Space.l) {
                header(list)

                if let savedAt = model.savedAt {
                    OrganizerOfflineLine(
                        text: OrgText.f(
                            "participants.offline",
                            savedAt.formatted(Date.FormatStyle(locale: OrgText.locale).day().month().hour().minute())
                        )
                    )
                }
                OrganizerNoticeBar(notice: $notice)

                SectionHeader("participants.accepted.title", table: OrgText.table)
                Text("participants.offline.note", tableName: OrgText.table)
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                if list.accepted.isEmpty {
                    GlassCard {
                        Text("participants.accepted.empty", tableName: OrgText.table)
                            .font(.callout)
                            .foregroundStyle(.secondary)
                    }
                } else {
                    ForEach(list.accepted) { participant in
                        ParticipantCard(
                            participant: participant,
                            canMark: list.can_mark && model.savedAt == nil,
                            busy: model.busy.contains(participant.id),
                            call: { call(participant) },
                            whatsApp: whatsAppAction(participant, list: list),
                            mark: { status in mark(participant, status) }
                        )
                    }
                    if !list.can_mark {
                        Text("participants.mark.hint", tableName: OrgText.table)
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                    }
                }

                if !list.fresh.isEmpty {
                    SectionHeader("participants.new.title", table: OrgText.table)
                    ForEach(list.fresh) { participant in
                        ParticipantCard(
                            participant: participant,
                            canMark: false,
                            busy: false,
                            call: { call(participant) },
                            whatsApp: whatsAppAction(participant, list: list),
                            mark: { _ in }
                        )
                    }
                    Text("participants.new.hint", tableName: OrgText.table)
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                    Button { navigator.open(.organizer(.bookings)) } label: {
                        Text("participants.new.open", tableName: OrgText.table)
                    }
                    .capsuleButton(.secondary)
                }
            }
            .padding(Theme.Space.l)
        }
    }

    private func header(_ list: ParticipantsList) -> some View {
        GlassCard {
            VStack(alignment: .leading, spacing: Theme.Space.m) {
                HStack(alignment: .firstTextBaseline) {
                    Text(verbatim: OrgText.day(list.date)).font(.title3.weight(.semibold))
                    Spacer(minLength: Theme.Space.s)
                    if list.departure?.status == "cancelled" {
                        StatusPill("participants.cancelled", table: OrgText.table, tone: .bad)
                    }
                }
                Text(verbatim: list.tour.title).font(.subheadline).foregroundStyle(.secondary)
                if let departure = list.departure {
                    SeatsBar(taken: departure.taken, seats: departure.seats)
                }
                Text(verbatim: summary(list)).font(.footnote).foregroundStyle(.secondary)
                Label {
                    Text(
                        verbatim: OrgText.f(
                            "participants.startPoint",
                            list.tour.start_point.flatMap { $0.isEmpty ? nil : $0 } ?? OrgText.s("participants.startPoint.none")
                        )
                    )
                    .font(.footnote)
                } icon: {
                    Image(systemName: "mappin.and.ellipse")
                }
                .foregroundStyle(.secondary)
            }
        }
    }

    /// «Едут 8 человек · ещё 2 в новых заявках · пришли: 5 · не пришли: 1»
    private func summary(_ list: ParticipantsList) -> String {
        var parts = [OrgText.plural("participants.going", list.going)]
        if list.waiting > 0 { parts.append(OrgText.f("participants.waiting", String(list.waiting))) }
        if list.present > 0 { parts.append(OrgText.f("participants.present", String(list.present))) }
        if list.no_show > 0 { parts.append(OrgText.f("participants.noShow", String(list.no_show))) }
        return parts.joined(separator: " · ")
    }

    private func call(_ participant: Participant) {
        if let link = BookingContact.call(participant.contact_phone) { openURL(link) }
    }

    private func whatsApp(_ participant: Participant, list: ParticipantsList) -> URL? {
        WhatsAppRules.link(
            phone: participant.contact_phone,
            text: WhatsAppRules.greeting(
                language: participant.language,
                name: participant.contact_name,
                organizer: organizer.display_name,
                tour: list.tour.title,
                date: OrgText.day(list.date, weekday: false)
            )
        )
    }

    private func whatsAppAction(_ participant: Participant, list: ParticipantsList) -> (() -> Void)? {
        guard let link = whatsApp(participant, list: list) else { return nil }
        return { openURL(link) }
    }

    private func mark(_ participant: Participant, _ status: String?) {
        Task {
            if let failure = await model.mark(participant, as: status) {
                notice = .problem(failure)
            } else {
                notice = .done(OrgText.s(status == nil ? "participants.mark.cleared" : "participants.mark.saved"))
            }
        }
    }
}

struct ParticipantCard: View {
    let participant: Participant
    let canMark: Bool
    let busy: Bool
    let call: () -> Void
    let whatsApp: (() -> Void)?
    let mark: (String?) -> Void

    private var hasPhone: Bool { PhoneRules.digits(participant.contact_phone) != nil }

    var body: some View {
        GlassCard {
            VStack(alignment: .leading, spacing: Theme.Space.m) {
                HStack(alignment: .top, spacing: Theme.Space.m) {
                    VStack(alignment: .leading, spacing: Theme.Space.xs) {
                        HStack(alignment: .firstTextBaseline) {
                            Text(verbatim: participant.contact_name).font(.headline)
                            Text(verbatim: OrgText.f("people.short", String(participant.participants_count)))
                                .font(.subheadline)
                                .foregroundStyle(.secondary)
                        }
                        if hasPhone {
                            Text(verbatim: participant.contact_phone)
                                .font(.callout)
                                .foregroundStyle(.secondary)
                                .textSelection(.enabled)
                        } else {
                            Text("participants.noPhone", tableName: OrgText.table)
                                .font(.footnote)
                                .foregroundStyle(.secondary)
                        }
                    }
                    Spacer(minLength: 0)
                    if hasPhone {
                        Button(action: call) {
                            Image(systemName: "phone.fill")
                                .font(.body.weight(.semibold))
                                .frame(width: 44, height: 44)
                                .foregroundStyle(Theme.onAccent)
                                .background(Color.accentColor, in: Circle())
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel(Text(verbatim: OrgText.f("participants.call.a11y", participant.contact_name)))
                    }
                }

                if participant.status == "completed" {
                    StatusPill("booking.status.completed", table: OrgText.table, tone: .good)
                }
                if participant.language != "ru" {
                    Text(verbatim: OrgText.f("participants.language", OrgText.languageName(participant.language)))
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                }
                if let group = participant.group {
                    Text(
                        verbatim: group.supplement
                            ? OrgText.s("participants.group.supplement")
                            : OrgText.f("participants.group", group.namesLine)
                    )
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                }
                if let comment = participant.comment, !comment.isEmpty {
                    Text(verbatim: comment)
                        .font(.callout)
                        .padding(Theme.Space.m)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(
                            Color.primary.opacity(0.05),
                            in: RoundedRectangle(cornerRadius: Theme.Radius.control, style: .continuous)
                        )
                }

                if let whatsApp {
                    Button(action: whatsApp) { Text("bookings.action.whatsapp", tableName: OrgText.table) }
                        .capsuleButton(.secondary)
                }

                if busy {
                    ProgressView().frame(maxWidth: .infinity, minHeight: 44)
                } else if canMark {
                    HStack(spacing: Theme.Space.s) {
                        markButton("present", title: "participants.mark.present", symbol: "checkmark")
                        markButton("no_show", title: "participants.mark.noShow", symbol: "xmark")
                    }
                } else if let attendance = participant.attendance {
                    StatusPill(
                        attendance == "present" ? "participants.mark.present" : "participants.mark.noShow",
                        table: OrgText.table,
                        tone: attendance == "present" ? .good : .bad
                    )
                }
            }
        }
    }

    /// A second tap on the chosen mark takes it back.
    private func markButton(_ status: String, title: LocalizedStringKey, symbol: String) -> some View {
        let on = participant.attendance == status
        return Button {
            mark(on ? nil : status)
        } label: {
            Label { Text(title, tableName: OrgText.table) } icon: { Image(systemName: symbol) }
        }
        .capsuleButton(on ? .primary : .secondary)
        .accessibilityAddTraits(on ? .isSelected : [])
    }
}

#Preview("Participants") {
    NavigationStack {
        ParticipantsScreen(
            organizer: OrganizerSamples.organizer,
            source: .departure(id: "d1"),
            model: ParticipantsModel(
                source: .departure(id: "d1"),
                ownerID: OrganizerSamples.organizer.id,
                store: nil,
                sample: OrganizerSamples.participants
            )
        )
    }
    .environment(Navigator())
}

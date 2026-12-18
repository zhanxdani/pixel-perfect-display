import Observation
import SwiftUI

@MainActor
@Observable
final class OrganizerToursModel {
    enum State: Equatable {
        case loading, ready
        case failed(String)
    }

    private(set) var state: State = .loading
    private(set) var tours: [OrganizerTour] = []
    /// Upcoming departures by tour: «2 выезда» on a card.
    private(set) var upcoming: [String: Int] = [:]
    /// Tours a moderator edited since the organizer last looked.
    private(set) var moderatorEdited: Set<String> = []
    private(set) var busy: Set<String> = []
    private(set) var isOffline = false

    let organizerID: String
    @ObservationIgnored private var isSample = false

    init(organizerID: String, sample: [OrganizerTour]? = nil, upcoming: [String: Int] = [:]) {
        self.organizerID = organizerID
        if let sample {
            tours = sample
            self.upcoming = upcoming
            state = .ready
            isSample = true
        }
    }

    func load() async {
        guard !isSample else { return }
        do {
            tours = try await OrganizerReads.tours(organizerID: organizerID)
            isOffline = false
            state = .ready
        } catch {
            isOffline = RpcFailure.isOffline(error)
            if state != .ready { state = .failed(OrgText.error(error, .tour)) }
            return
        }
        moderatorEdited = Set(((try? await rpc(MyTourModerationEdits())) ?? []).map(\.tour_id))
        let group = tours.filter { TourRules.hasDepartures($0) && $0.status == .published }.map(\.id)
        let departures = await OrganizerReads.departures(tourIDs: group)
        upcoming = departures.mapValues { entry in entry.departures.filter { !$0.past }.count }
        await ParticipantsStore.shared.prefetch(departures.values.flatMap(\.departures), owner: organizerID)
    }

    private func run(_ tour: OrganizerTour, _ work: () async throws -> Void) async -> String? {
        guard !isSample else { return nil }
        busy.insert(tour.id)
        defer { busy.remove(tour.id) }
        do {
            try await work()
        } catch {
            return OrgText.error(error, .tour)
        }
        await load()
        return nil
    }

    func setHidden(_ tour: OrganizerTour, hidden: Bool) async -> String? {
        await run(tour) { _ = try await rpc(SetTourHidden(_tour_id: tour.id, _hidden: hidden)) }
    }

    func delete(_ tour: OrganizerTour) async -> String? {
        await run(tour) { _ = try await rpc(SoftDeleteTour(_tour_id: tour.id)) }
    }

    enum SubmitOutcome: Equatable {
        case sent
        /// The bot cannot write to the organizer: the site does not take a
        /// tour to moderation without it.
        case needsTelegram
        case failed(String)
    }

    /// «Опубликовать»: the tour goes to moderation.
    func submit(_ tour: OrganizerTour) async -> SubmitOutcome {
        if let telegram = try? await rpc(MyTelegramStatus()), !telegram.connected { return .needsTelegram }
        let failure = await run(tour) { _ = try await rpc(SubmitTourForReview(_tour_id: tour.id)) }
        return failure.map(SubmitOutcome.failed) ?? .sent
    }

    /// «Копировать». Answers the copy's id, or the text of a failure.
    func duplicate(_ tour: OrganizerTour) async -> Result<String, OrganizerNotice> {
        var copyID = ""
        let failure = await run(tour) { copyID = try await rpc(DuplicateTour(_tour_id: tour.id)) }
        return failure.map { .failure(.problem($0)) } ?? .success(copyID)
    }
}

/// «Мои туры»: every tour with its status and what can be done with it now.
struct OrganizerToursScreen: View {
    let organizer: OrganizerProfile

    @Environment(Navigator.self) private var navigator
    @State private var model: OrganizerToursModel
    @State private var notice: OrganizerNotice?
    @State private var deleting: OrganizerTour?
    @State private var needsTelegram = false
    @State private var departuresOf: OrganizerTour?
    @State private var editing: EditorTarget?
    @State private var statsOf: String?

    private var statsOn: Bool { OrganizerCabinet.shared.isOn("organizer_analytics") }

    init(organizer: OrganizerProfile, model: OrganizerToursModel? = nil) {
        self.organizer = organizer
        _model = State(initialValue: model ?? OrganizerToursModel(organizerID: organizer.id))
    }

    var body: some View {
        Group {
            switch model.state {
            case .loading:
                LoadingState()
            case .failed(let text):
                OrganizerFailure(text: text) { Task { await model.load() } }
            case .ready:
                list
            }
        }
        .background(Theme.background)
        .navigationTitle(Text("tours.title", tableName: OrgText.table))
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Button { editing = .new } label: {
                    Label { Text("tours.create", tableName: OrgText.table) } icon: { Image(systemName: "plus") }
                }
            }
        }
        .task { await model.load() }
        .refreshable { await model.load() }
        .navigationDestination(item: $departuresOf) { tour in
            OrganizerDeparturesScreen(organizer: organizer, tourID: tour.id, tourTitle: tour.title)
        }
        .navigationDestination(item: $statsOf) { tourID in
            OrganizerTourStatsScreen(organizer: organizer, tourID: tourID)
        }
        .navigationDestination(item: $editing) { target in
            TourEditorScreen(organizer: organizer, tourID: target.tourID) {
                notice = .done(OrgText.s("editor.submitted"))
            }
        }
        // Back from the form: the tour may have a new title, cover or status.
        .onChange(of: editing) { _, now in
            if now == nil { Task { await model.load() } }
        }
        .alert(
            Text("tours.delete.title", tableName: OrgText.table),
            isPresented: Binding(get: { deleting != nil }, set: { if !$0 { deleting = nil } }),
            presenting: deleting
        ) { tour in
            Button(role: .destructive) {
                Task {
                    if let failure = await model.delete(tour) { notice = .problem(failure) }
                }
            } label: {
                Text("tours.delete.confirm", tableName: OrgText.table)
            }
            Button(role: .cancel) {} label: { Text("dialog.cancel") }
        } message: { tour in
            Text(verbatim: OrgText.f("tours.delete.text", tour.title))
        }
        .alert(Text("tours.telegram.title", tableName: OrgText.table), isPresented: $needsTelegram) {
            // The site's «Мои туры» connects the bot and sends the tour.
            Button { navigator.open(.web(path: OrganizerRoute.tours.path)) } label: {
                Text("tours.telegram.open", tableName: OrgText.table)
            }
            Button(role: .cancel) {} label: { Text("dialog.cancel") }
        } message: {
            Text("tours.telegram.text", tableName: OrgText.table)
        }
    }

    private var list: some View {
        ScrollView {
            LazyVStack(spacing: Theme.Space.l) {
                if model.isOffline { OrganizerOfflineLine() }
                OrganizerNoticeBar(notice: $notice)

                if model.tours.isEmpty {
                    EmptyState(
                        title: "tours.empty.title",
                        message: "tours.empty.text",
                        symbol: "map",
                        table: OrgText.table,
                        actionTitle: "tours.create",
                        action: { editing = .new }
                    )
                    .frame(minHeight: 360)
                } else {
                    ForEach(model.tours) { tour in
                        TourCard(
                            tour: tour,
                            upcoming: model.upcoming[tour.id],
                            moderatorEdited: model.moderatorEdited.contains(tour.id),
                            showStats: statsOn && TourRules.hasStats(tour),
                            busy: model.busy.contains(tour.id),
                            run: { run($0, on: tour) }
                        )
                    }
                }
            }
            .padding(Theme.Space.l)
        }
    }

    private func run(_ action: TourCard.Action, on tour: OrganizerTour) {
        switch action {
        case .departures:
            departuresOf = tour
        case .stats:
            statsOf = tour.id
        case .edit:
            editing = .tour(tour.id)
        case .page:
            navigator.open(.tour(slug: tour.slug))
        case .delete:
            deleting = tour
        case .hide, .show:
            Task {
                if let failure = await model.setHidden(tour, hidden: action == .hide) { notice = .problem(failure) }
            }
        case .submit:
            Task {
                switch await model.submit(tour) {
                case .sent: notice = .done(OrgText.s("tours.submitted"))
                case .needsTelegram: needsTelegram = true
                case .failed(let text): notice = .problem(text)
                }
            }
        case .copy:
            Task {
                switch await model.duplicate(tour) {
                case .success(let id):
                    notice = .done(OrgText.s("tours.copied"))
                    if !id.isEmpty { editing = .tour(id) }
                case .failure(let problem):
                    notice = problem
                }
            }
        }
    }
}

struct TourCard: View {
    enum Action { case departures, stats, edit, page, submit, hide, show, copy, delete }

    let tour: OrganizerTour
    /// Upcoming departures; nil — not known or not a group tour.
    let upcoming: Int?
    let moderatorEdited: Bool
    let showStats: Bool
    let busy: Bool
    let run: (Action) -> Void

    private var tone: StatusPill.Tone {
        switch tour.status {
        case .published: .good
        case .pending_review: .accent
        case .rejected: .bad
        case .hidden: .warning
        case .draft, .other: .neutral
        }
    }

    var body: some View {
        GlassCard {
            VStack(alignment: .leading, spacing: Theme.Space.m) {
                HStack(alignment: .top, spacing: Theme.Space.m) {
                    cover
                    VStack(alignment: .leading, spacing: Theme.Space.xs) {
                        StatusPill(text: OrgText.tourStatus(tour.status), tone: tone)
                        Text(verbatim: tour.title).font(.headline).multilineTextAlignment(.leading)
                        Text(verbatim: subtitle).font(.footnote).foregroundStyle(.secondary)
                    }
                    Spacer(minLength: 0)
                }

                notes

                if busy {
                    ProgressView().frame(maxWidth: .infinity, minHeight: 44)
                } else {
                    actions
                }
            }
        }
    }

    private var cover: some View {
        ZStack {
            RoundedRectangle(cornerRadius: Theme.Radius.control, style: .continuous).fill(Color.primary.opacity(0.06))
            Image(systemName: "photo").foregroundStyle(.tertiary)
            if let raw = tour.cover_url, let url = URL(string: raw) {
                AsyncImage(url: url) { image in
                    image.resizable().scaledToFill()
                } placeholder: {
                    Color.clear
                }
            }
        }
        .frame(width: 72, height: 72)
        .clipShape(RoundedRectangle(cornerRadius: Theme.Radius.control, style: .continuous))
        .accessibilityHidden(true)
    }

    /// «4 500 сом · 2 выезда»
    private var subtitle: String {
        var parts = [OrgText.price(tour.price_kgs)]
        if let upcoming, TourRules.hasDepartures(tour) {
            parts.append(upcoming > 0 ? OrgText.plural("tours.departures", upcoming) : OrgText.s("tours.departures.none"))
        }
        return parts.joined(separator: " · ")
    }

    @ViewBuilder private var notes: some View {
        if tour.status == .rejected {
            let titles = OrgText.rejectionTitles(tour.rejection_codes)
            VStack(alignment: .leading, spacing: Theme.Space.xs) {
                if !titles.isEmpty {
                    Text(verbatim: OrgText.f("tours.rejection.reasons", titles.joined(separator: "; ")))
                }
                if let reason = tour.rejection_reason, !reason.isEmpty {
                    Text(verbatim: OrgText.f("tours.rejection.reason", reason))
                }
            }
            .font(.footnote)
            .foregroundStyle(.red)
        }
        if let reason = tour.admin_hidden_reason, !reason.isEmpty {
            Text(verbatim: OrgText.f("tours.hiddenByAdmin", reason)).font(.footnote).foregroundStyle(.orange)
        }
        if moderatorEdited {
            Text("tours.moderatorEdited", tableName: OrgText.table).font(.footnote).foregroundStyle(.secondary)
        }
    }

    private var actions: some View {
        HStack(spacing: Theme.Space.s) {
            if TourRules.canSubmit(tour) {
                Button { run(.submit) } label: { Text("tours.action.submit", tableName: OrgText.table) }
                    .capsuleButton(.primary)
            } else if TourRules.hasDepartures(tour) {
                Button { run(.departures) } label: { Text("tours.action.departures", tableName: OrgText.table) }
                    .capsuleButton(.secondary)
            } else {
                Button { run(.edit) } label: { Text("tours.action.edit", tableName: OrgText.table) }
                    .capsuleButton(.secondary)
            }
            Menu {
                if TourRules.hasDepartures(tour) { item(.departures, "tours.action.departures", "calendar") }
                if showStats { item(.stats, "tours.action.stats", "chart.bar") }
                item(.edit, "tours.action.edit", "pencil")
                if tour.status == .published { item(.page, "tours.action.page", "safari") }
                if TourRules.canHide(tour) { item(.hide, "tours.action.hide", "eye.slash") }
                if TourRules.canShow(tour) { item(.show, "tours.action.show", "eye") }
                item(.copy, "tours.action.copy", "doc.on.doc")
                Button(role: .destructive) { run(.delete) } label: {
                    Label { Text("tours.action.delete", tableName: OrgText.table) } icon: { Image(systemName: "trash") }
                }
            } label: {
                Image(systemName: "ellipsis")
                    .font(.body.weight(.semibold))
                    .frame(width: 50, height: 50)
                    .contentShape(Rectangle())
            }
            .accessibilityLabel(Text("tours.action.more", tableName: OrgText.table))
        }
    }

    private func item(_ action: Action, _ title: LocalizedStringKey, _ symbol: String) -> some View {
        Button { run(action) } label: {
            Label { Text(title, tableName: OrgText.table) } icon: { Image(systemName: symbol) }
        }
    }
}

#Preview("My tours") {
    NavigationStack {
        OrganizerToursScreen(
            organizer: OrganizerSamples.organizer,
            model: OrganizerToursModel(
                organizerID: OrganizerSamples.organizer.id,
                sample: OrganizerSamples.tours,
                upcoming: ["t1": 2]
            )
        )
    }
    .environment(Navigator())
}

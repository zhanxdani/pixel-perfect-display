import Observation
import SwiftUI

/// The departures of one tour (docs/departures.md).
@MainActor
@Observable
final class OrganizerDeparturesModel {
    enum State: Equatable {
        case loading, ready
        case failed(String)
    }

    private(set) var state: State = .loading
    private(set) var tour: OrganizerDepartures.Tour?
    private(set) var departures: [OrganizerDeparture] = []
    private(set) var busy: Set<String> = []
    private(set) var isOffline = false

    let tourID: String
    let ownerID: String
    @ObservationIgnored private var isSample = false

    init(tourID: String, ownerID: String, sample: OrganizerDepartures? = nil) {
        self.tourID = tourID
        self.ownerID = ownerID
        if let sample {
            tour = sample.tour
            departures = sample.departures
            state = .ready
            isSample = true
        }
    }

    var upcoming: [OrganizerDeparture] { departures.filter { !$0.past } }
    var past: [OrganizerDeparture] { departures.filter(\.past) }

    func load(saveParticipants: Bool) async {
        guard !isSample else { return }
        do {
            let answer = try await rpc(OrganizerTourDepartures(p_tour_id: tourID))
            tour = answer.tour
            departures = answer.departures
            isOffline = false
            state = .ready
        } catch {
            isOffline = RpcFailure.isOffline(error)
            if state != .ready { state = .failed(OrgText.error(error, .departure)) }
            return
        }
        if saveParticipants {
            await ParticipantsStore.shared.prefetch(departures, owner: ownerID)
        }
    }

    /// Runs one change and reads the departures again. Answers the text of a
    /// failure, or nil.
    private func run(_ id: String, _ work: () async throws -> Void) async -> String? {
        guard !isSample else { return nil }
        busy.insert(id)
        defer { busy.remove(id) }
        do {
            try await work()
        } catch {
            return OrgText.error(error, .departure)
        }
        await load(saveParticipants: false)
        return nil
    }

    /// Answers how many dates were added, or the text of a failure.
    func add(dates: [String], seats: Int) async -> Result<Int, OrganizerNotice> {
        var added = 0
        let failure = await run("add") {
            added = try await rpc(OrganizerAddDepartures(p_tour_id: tourID, p_dates: dates, p_seats: seats))
        }
        return failure.map { .failure(.problem($0)) } ?? .success(added)
    }

    func setSeats(_ departure: OrganizerDeparture, seats: Int) async -> String? {
        await run(departure.id) {
            _ = try await rpc(OrganizerUpdateDeparture(p_departure_id: departure.id, p_seats: seats, p_status: nil))
        }
    }

    func setOpen(_ departure: OrganizerDeparture, open: Bool) async -> String? {
        await run(departure.id) {
            _ = try await rpc(
                OrganizerUpdateDeparture(p_departure_id: departure.id, p_seats: nil, p_status: open ? "open" : "closed")
            )
        }
    }

    /// Cancels a departure and its bookings. Answers how many bookings were
    /// cancelled, or the text of a failure.
    func cancel(_ departure: OrganizerDeparture, reason: String?) async -> Result<Int, OrganizerNotice> {
        var cancelled = 0
        let failure = await run(departure.id) {
            cancelled = try await rpc(OrganizerCancelDeparture(p_departure_id: departure.id, p_reason: reason))
        }
        if failure == nil, cancelled > 0 { OrganizerNotifications.kick() }
        return failure.map { .failure(.problem($0)) } ?? .success(cancelled)
    }

    func setAllowCustomDate(_ allow: Bool) async -> String? {
        await run("custom") {
            _ = try await rpc(SetTourAllowCustomDate(p_tour_id: tourID, p_allow: allow))
        }
    }
}

/// «Выезды»: the dates a traveller can book, their seats and who is going.
struct OrganizerDeparturesScreen: View {
    let organizer: OrganizerProfile
    let tourTitle: String

    @Environment(Navigator.self) private var navigator
    @State private var model: OrganizerDeparturesModel
    @State private var notice: OrganizerNotice?
    @State private var adding = false
    @State private var seatsFor: OrganizerDeparture?
    @State private var cancelFor: OrganizerDeparture?
    @State private var cancelEmpty: OrganizerDeparture?
    @State private var participants: ParticipantsSource?
    @State private var otherDate = Date()
    @State private var showPast = false

    private var cabinet: OrganizerCabinet { OrganizerCabinet.shared }
    private var participantsOn: Bool { cabinet.isOn("participants_list") }

    init(organizer: OrganizerProfile, tourID: String, tourTitle: String, model: OrganizerDeparturesModel? = nil) {
        self.organizer = organizer
        self.tourTitle = tourTitle
        _model = State(initialValue: model ?? OrganizerDeparturesModel(tourID: tourID, ownerID: organizer.id))
    }

    var body: some View {
        Group {
            switch model.state {
            case .loading:
                LoadingState()
            case .failed(let text):
                OrganizerFailure(text: text) { Task { await model.load(saveParticipants: participantsOn) } }
            case .ready:
                content
            }
        }
        .background(Theme.background)
        .navigationTitle(Text("departures.title", tableName: OrgText.table))
        .navigationBarTitleDisplayMode(.inline)
        .task { await model.load(saveParticipants: participantsOn) }
        .refreshable { await model.load(saveParticipants: participantsOn) }
        .navigationDestination(item: $participants) { source in
            ParticipantsScreen(organizer: organizer, source: source)
        }
        .sheet(isPresented: $adding) {
            AddDeparturesSheet(defaultSeats: model.tour?.max_participants ?? 10) { dates, seats in
                switch await model.add(dates: dates, seats: seats) {
                case .success(let added):
                    notice = .done(added > 0 ? OrgText.f("departures.added", String(added)) : OrgText.s("departures.addedNone"))
                    return nil
                case .failure(let problem):
                    return problem.text
                }
            }
        }
        .sheet(item: $seatsFor) { departure in
            SeatsSheet(departure: departure) { seats in
                let failure = await model.setSeats(departure, seats: seats)
                if failure == nil { notice = .done(OrgText.s("departures.saved")) }
                return failure
            }
            .presentationDetents([.medium])
        }
        .sheet(item: $cancelFor) { departure in
            ReasonSheet(
                title: OrgText.s("departures.cancel.reasonTitle"),
                text: OrgText.f("departures.cancel.reasonText", OrgText.day(departure.starts_on, weekday: false)),
                reasons: OrganizerReasons.list("departures.cancel.reasons"),
                submitTitle: OrgText.s("departures.cancel.confirm")
            ) { reason in
                switch await model.cancel(departure, reason: reason) {
                case .success(let count):
                    notice = .done(OrgText.f("departures.cancelled", String(count)))
                    return nil
                case .failure(let problem):
                    return problem.text
                }
            }
        }
        .confirmationDialog(
            Text(verbatim: OrgText.f("departures.cancel.title", OrgText.day(cancelEmpty?.starts_on ?? "", weekday: false))),
            isPresented: Binding(get: { cancelEmpty != nil }, set: { if !$0 { cancelEmpty = nil } }),
            titleVisibility: .visible,
            presenting: cancelEmpty
        ) { departure in
            Button(role: .destructive) {
                Task {
                    switch await model.cancel(departure, reason: nil) {
                    case .success: notice = .done(OrgText.s("departures.removed"))
                    case .failure(let problem): notice = problem
                    }
                }
            } label: {
                Text("departures.cancel.confirm", tableName: OrgText.table)
            }
            Button(role: .cancel) {} label: { Text("departures.cancel.keep", tableName: OrgText.table) }
        } message: { _ in
            Text("departures.cancel.empty", tableName: OrgText.table)
        }
    }

    @ViewBuilder private var content: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: Theme.Space.l) {
                Text(verbatim: model.tour?.title ?? tourTitle)
                    .font(.title3.weight(.semibold))
                    .frame(maxWidth: .infinity, alignment: .leading)

                if model.isOffline { OrganizerOfflineLine() }
                OrganizerNoticeBar(notice: $notice)

                if model.tour?.isGroup == false {
                    GlassCard { Text("departures.groupOnly", tableName: OrgText.table).font(.callout) }
                } else {
                    Text("departures.lead", tableName: OrgText.table)
                        .font(.footnote)
                        .foregroundStyle(.secondary)

                    Button { adding = true } label: {
                        Label { Text("departures.add.title", tableName: OrgText.table) } icon: { Image(systemName: "plus") }
                    }
                    .capsuleButton(.primary)

                    customDateToggle

                    SectionHeader("departures.list.title", table: OrgText.table)
                    if model.upcoming.isEmpty {
                        GlassCard {
                            Text("departures.empty", tableName: OrgText.table).font(.callout).foregroundStyle(.secondary)
                        }
                    } else {
                        ForEach(model.upcoming) { departure in
                            DepartureCard(
                                departure: departure,
                                busy: model.busy.contains(departure.id),
                                showParticipants: participantsOn,
                                openParticipants: { participants = .departure(id: departure.id) },
                                editSeats: { seatsFor = departure },
                                toggleOpen: { toggle(departure) },
                                cancel: {
                                    if departure.hasActiveBookings { cancelFor = departure } else { cancelEmpty = departure }
                                }
                            )
                        }
                    }
                }

                if participantsOn, model.tour?.allow_custom_date == true || model.tour?.isGroup == false {
                    otherDateCard
                }

                if !model.past.isEmpty {
                    DisclosureGroup(isExpanded: $showPast) {
                        VStack(spacing: Theme.Space.m) {
                            ForEach(model.past) { departure in
                                DepartureCard(
                                    departure: departure,
                                    busy: false,
                                    showParticipants: participantsOn,
                                    openParticipants: { participants = .departure(id: departure.id) },
                                    editSeats: {},
                                    toggleOpen: {},
                                    cancel: {}
                                )
                            }
                        }
                        .padding(.top, Theme.Space.m)
                    } label: {
                        Text("departures.past.title", tableName: OrgText.table)
                            .font(.footnote.weight(.semibold))
                            .textCase(.uppercase)
                            .foregroundStyle(.secondary)
                            .frame(minHeight: 44)
                    }
                }
            }
            .padding(Theme.Space.l)
        }
    }

    private var customDateToggle: some View {
        GlassCard {
            Toggle(
                isOn: Binding(
                    get: { model.tour?.allow_custom_date ?? false },
                    set: { allow in
                        Task {
                            if let failure = await model.setAllowCustomDate(allow) {
                                notice = .problem(failure)
                            } else {
                                notice = .done(OrgText.s("departures.saved"))
                            }
                        }
                    }
                )
            ) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("departures.custom.title", tableName: OrgText.table).font(.body)
                    Text("departures.custom.hint", tableName: OrgText.table).font(.footnote).foregroundStyle(.secondary)
                }
            }
            .disabled(model.busy.contains("custom"))
        }
    }

    /// The bookings of travellers who chose their own date.
    private var otherDateCard: some View {
        GlassCard {
            VStack(alignment: .leading, spacing: Theme.Space.m) {
                Text("departures.otherDate.title", tableName: OrgText.table).font(.headline)
                Text("departures.otherDate.hint", tableName: OrgText.table).font(.footnote).foregroundStyle(.secondary)
                DatePicker(selection: $otherDate, displayedComponents: .date) {
                    Text("departures.add.date", tableName: OrgText.table)
                }
                .environment(\.timeZone, DepartureRules.calendar.timeZone)
                .environment(\.calendar, DepartureRules.calendar)
                Button {
                    participants = .date(tourID: model.tourID, day: DepartureRules.day(otherDate))
                } label: {
                    Text("departures.otherDate.open", tableName: OrgText.table)
                }
                .capsuleButton(.secondary)
            }
        }
    }

    private func toggle(_ departure: OrganizerDeparture) {
        Task {
            if let failure = await model.setOpen(departure, open: !departure.isOpen) {
                notice = .problem(failure)
            } else {
                notice = .done(OrgText.s("departures.saved"))
            }
        }
    }
}

// MARK: - A departure's card

struct DepartureCard: View {
    let departure: OrganizerDeparture
    let busy: Bool
    let showParticipants: Bool
    let openParticipants: () -> Void
    let editSeats: () -> Void
    let toggleOpen: () -> Void
    let cancel: () -> Void

    var body: some View {
        GlassCard {
            VStack(alignment: .leading, spacing: Theme.Space.m) {
                HStack(alignment: .firstTextBaseline) {
                    Text(verbatim: OrgText.day(departure.starts_on)).font(.headline)
                    Spacer(minLength: Theme.Space.s)
                    if !departure.isOpen {
                        StatusPill("departures.closed", table: OrgText.table, tone: .warning)
                    } else if departure.isFull {
                        StatusPill("departures.full", table: OrgText.table, tone: .bad)
                    }
                }

                SeatsBar(taken: departure.taken, seats: departure.seats)

                Text(verbatim: counts).font(.footnote).foregroundStyle(.secondary)

                if busy {
                    ProgressView().frame(maxWidth: .infinity, minHeight: 44)
                } else {
                    HStack(spacing: Theme.Space.s) {
                        if showParticipants {
                            Button(action: openParticipants) {
                                Text("departures.participants", tableName: OrgText.table)
                            }
                            .capsuleButton(.secondary)
                        }
                        if !departure.past {
                            Menu {
                                Button(action: editSeats) {
                                    Label {
                                        Text("departures.seats.edit", tableName: OrgText.table)
                                    } icon: {
                                        Image(systemName: "person.2")
                                    }
                                }
                                Button(action: toggleOpen) {
                                    Label {
                                        Text(departure.isOpen ? "departures.close" : "departures.reopen", tableName: OrgText.table)
                                    } icon: {
                                        Image(systemName: departure.isOpen ? "lock" : "lock.open")
                                    }
                                }
                                Button(role: .destructive, action: cancel) {
                                    Label {
                                        Text("departures.cancel", tableName: OrgText.table)
                                    } icon: {
                                        Image(systemName: "xmark.circle")
                                    }
                                }
                            } label: {
                                Text("departures.change", tableName: OrgText.table)
                                    .font(.body.weight(.semibold))
                                    .frame(maxWidth: showParticipants ? nil : .infinity, minHeight: 44)
                                    .padding(.horizontal, Theme.Space.l)
                                    .contentShape(Rectangle())
                            }
                        }
                    }
                }
            }
        }
    }

    /// «новых заявок: 2 · подтверждено: 6 · ждут место: 1»
    private var counts: String {
        var parts: [String] = []
        if departure.new_count > 0 { parts.append(OrgText.f("departures.count.new", String(departure.new_count))) }
        if departure.accepted_count > 0 {
            parts.append(OrgText.f("departures.count.accepted", String(departure.accepted_count)))
        }
        if departure.waitlist > 0 { parts.append(OrgText.f("departures.count.waitlist", String(departure.waitlist))) }
        return parts.isEmpty ? OrgText.s("departures.count.none") : parts.joined(separator: " · ")
    }
}

/// «8 из 12 мест занято · свободно 4» with a bar.
struct SeatsBar: View {
    let taken: Int
    let seats: Int

    private var line: String {
        OrgText.f("seats.taken", String(taken), String(seats)) + " · "
            + OrgText.f("seats.left", String(max(0, seats - taken)))
    }

    var body: some View {
        VStack(alignment: .leading, spacing: Theme.Space.xs) {
            Text(verbatim: line).font(.subheadline)
            ProgressView(value: Double(min(taken, seats)), total: Double(max(seats, 1)))
                .tint(taken >= seats ? .red : .accentColor)
                .accessibilityHidden(true)
        }
        .accessibilityElement(children: .combine)
    }
}

// MARK: - The seats of a departure

struct SeatsSheet: View {
    let departure: OrganizerDeparture
    let save: (Int) async -> String?

    @Environment(\.dismiss) private var dismiss
    @State private var seats: Int
    @State private var problem: String?
    @State private var busy = false

    init(departure: OrganizerDeparture, save: @escaping (Int) async -> String?) {
        self.departure = departure
        self.save = save
        _seats = State(initialValue: departure.seats)
    }

    var body: some View {
        NavigationStack {
            VStack(alignment: .leading, spacing: Theme.Space.l) {
                Text(verbatim: OrgText.day(departure.starts_on)).font(.headline)
                Stepper(value: $seats, in: DepartureRules.minSeats...DepartureRules.maxSeats) {
                    Text(verbatim: OrgText.f("departures.seats.value", String(seats)))
                }
                Text(verbatim: OrgText.f("departures.seats.taken", String(departure.taken)))
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                if let problem {
                    Text(verbatim: problem).font(.footnote).foregroundStyle(.red)
                }
                Button {
                    // The database checks it too; this saves a round trip.
                    guard seats >= departure.taken else {
                        problem = OrgText.s("error.departure.departure_seats_below_taken")
                        return
                    }
                    busy = true
                    Task {
                        let failure = await save(seats)
                        busy = false
                        if let failure { problem = failure } else { dismiss() }
                    }
                } label: {
                    if busy { ProgressView() } else { Text("departures.seats.save", tableName: OrgText.table) }
                }
                .capsuleButton(.primary)
                .disabled(busy || seats == departure.seats)
                Spacer(minLength: 0)
            }
            .padding(Theme.Space.l)
            .background(Theme.background)
            .navigationTitle(Text("departures.seats.edit", tableName: OrgText.table))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button { dismiss() } label: { Text("dialog.cancel") }
                }
            }
        }
    }
}

// MARK: - New departures

/// «Добавить выезды»: one date, or every chosen weekday of a period.
struct AddDeparturesSheet: View {
    let defaultSeats: Int
    /// Adds the dates. Answers the text of a failure, or nil when done.
    let add: ([String], Int) async -> String?

    enum Mode: Hashable { case one, weekly }

    @Environment(\.dismiss) private var dismiss
    @State private var mode: Mode = .one
    @State private var date: Date
    @State private var from: Date
    @State private var to: Date
    @State private var weekdays: Set<Int> = [6]
    @State private var seats: Int
    @State private var problem: String?
    @State private var busy = false

    /// Tomorrow in Kyrgyzstan: the first day a departure can be on.
    private let firstDay: Date

    init(defaultSeats: Int, add: @escaping ([String], Int) async -> String?) {
        self.defaultSeats = defaultSeats
        self.add = add
        let tomorrow = DepartureRules.date(DepartureRules.day(OrgText.today(), adding: 1)) ?? Date()
        firstDay = tomorrow
        _date = State(initialValue: tomorrow)
        _from = State(initialValue: tomorrow)
        _to = State(
            initialValue: DepartureRules.calendar.date(byAdding: .month, value: 1, to: tomorrow) ?? tomorrow
        )
        _seats = State(
            initialValue: min(max(defaultSeats, DepartureRules.minSeats), DepartureRules.maxSeats)
        )
    }

    private var dates: [String] {
        switch mode {
        case .one:
            [DepartureRules.day(date)]
        case .weekly:
            DepartureRules.seriesDates(from: DepartureRules.day(from), to: DepartureRules.day(to), weekdays: weekdays)
        }
    }

    private var tooMany: Bool { dates.count > DepartureRules.seriesLimit }

    /// Monday first, as the site shows them; the values are 0 — Sunday … 6 — Saturday.
    private static let weekdayOrder = [1, 2, 3, 4, 5, 6, 0]

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: Theme.Space.l) {
                    Picker(selection: $mode) {
                        Text("departures.add.one", tableName: OrgText.table).tag(Mode.one)
                        Text("departures.add.weekly", tableName: OrgText.table).tag(Mode.weekly)
                    } label: {
                        Text("departures.add.title", tableName: OrgText.table)
                    }
                    .pickerStyle(.segmented)

                    GlassCard {
                        VStack(alignment: .leading, spacing: Theme.Space.m) {
                            switch mode {
                            case .one:
                                DatePicker(selection: $date, in: firstDay..., displayedComponents: .date) {
                                    Text("departures.add.date", tableName: OrgText.table)
                                }
                            case .weekly:
                                DatePicker(selection: $from, in: firstDay..., displayedComponents: .date) {
                                    Text("departures.add.from", tableName: OrgText.table)
                                }
                                DatePicker(selection: $to, in: from..., displayedComponents: .date) {
                                    Text("departures.add.to", tableName: OrgText.table)
                                }
                                Text("departures.add.weekdays", tableName: OrgText.table)
                                    .font(.footnote.weight(.semibold))
                                    .foregroundStyle(.secondary)
                                weekdayChips
                            }
                            Stepper(value: $seats, in: DepartureRules.minSeats...DepartureRules.maxSeats) {
                                Text(verbatim: OrgText.f("departures.seats.value", String(seats)))
                            }
                        }
                        .environment(\.timeZone, DepartureRules.calendar.timeZone)
                        .environment(\.calendar, DepartureRules.calendar)
                    }

                    if mode == .weekly { preview }

                    if let problem {
                        Text(verbatim: problem).font(.footnote).foregroundStyle(.red)
                    }

                    Button(action: send) {
                        if busy { ProgressView() } else { Text("departures.add.submit", tableName: OrgText.table) }
                    }
                    .capsuleButton(.primary)
                    .disabled(busy || dates.isEmpty || tooMany)
                }
                .padding(Theme.Space.l)
            }
            .background(Theme.background)
            .navigationTitle(Text("departures.add.title", tableName: OrgText.table))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button { dismiss() } label: { Text("dialog.cancel") }
                }
            }
            .onChange(of: from) { _, new in
                if to < new { to = new }
            }
        }
        .interactiveDismissDisabled(busy)
    }

    private var weekdayChips: some View {
        let symbols = OrganizerReasons.list("weekday.short")
        return LazyVGrid(columns: [GridItem(.adaptive(minimum: 52), spacing: Theme.Space.s)], spacing: Theme.Space.s) {
            ForEach(Self.weekdayOrder, id: \.self) { weekday in
                let on = weekdays.contains(weekday)
                Button {
                    if on { weekdays.remove(weekday) } else { weekdays.insert(weekday) }
                } label: {
                    Text(verbatim: weekday < symbols.count ? symbols[weekday] : String(weekday))
                        .font(.callout.weight(.semibold))
                        .frame(maxWidth: .infinity, minHeight: 44)
                        .foregroundStyle(on ? Theme.onAccent : Color.primary)
                        .background(on ? Color.accentColor : Color.primary.opacity(0.06), in: Capsule())
                        .contentShape(Capsule())
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(on ? .isSelected : [])
            }
        }
    }

    @ViewBuilder private var preview: some View {
        if tooMany {
            Text("departures.add.tooMany", tableName: OrgText.table).font(.footnote).foregroundStyle(.red)
        } else if let first = dates.first, let last = dates.last {
            Text(
                verbatim: OrgText.f(
                    "departures.add.preview",
                    String(dates.count),
                    OrgText.day(first, weekday: false),
                    OrgText.day(last, weekday: false)
                )
            )
            .font(.footnote)
            .foregroundStyle(.secondary)
        } else {
            Text("departures.add.seriesEmpty", tableName: OrgText.table).font(.footnote).foregroundStyle(.secondary)
        }
    }

    private func send() {
        let dates = dates
        guard !dates.isEmpty, !tooMany else { return }
        busy = true
        problem = nil
        Task {
            let failure = await add(dates, seats)
            busy = false
            if let failure { problem = failure } else { dismiss() }
        }
    }
}

#Preview("Departures") {
    NavigationStack {
        OrganizerDeparturesScreen(
            organizer: OrganizerSamples.organizer,
            tourID: OrganizerSamples.departures.tour.id,
            tourTitle: OrganizerSamples.departures.tour.title,
            model: OrganizerDeparturesModel(
                tourID: OrganizerSamples.departures.tour.id,
                ownerID: OrganizerSamples.organizer.id,
                sample: OrganizerSamples.departures
            )
        )
    }
    .environment(Navigator())
}

#Preview("Add departures") {
    AddDeparturesSheet(defaultSeats: 12) { _, _ in nil }
}

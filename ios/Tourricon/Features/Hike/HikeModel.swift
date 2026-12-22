import Foundation
import Observation

/// Everything the «В походе» tab shows. It always shows the copy kept on the
/// phone (HikeStore) and brings that copy up to date when there is a network:
/// the screen never waits for the server (docs/ios-native-plan.md, «Раздел „В походе“»).
@MainActor
@Observable
final class HikeModel {
    static let shared = HikeModel()

    private(set) var guides: [HikeGuide] = []
    /// Files of the kept covers by the article's id.
    private(set) var covers: [String: URL] = [:]
    private(set) var guidesState = HikeGuidesState()
    /// The signed-in person's trips from today on, nearest first.
    private(set) var trips: [HikeTrip] = []
    private(set) var notes: [String: HikeTripNote] = [:]
    private(set) var saved: [SavedTourSnapshot] = []
    private(set) var isRefreshing = false
    /// The last try to reach the server found no network.
    private(set) var lastTryFailed = false
    private(set) var reminderPermission: HikeReminderCenter.Permission = .allowed

    /// Sample data of a preview: no store, no network, shown as a signed-in person's.
    @ObservationIgnored let isPreview: Bool
    @ObservationIgnored private var started = false
    @ObservationIgnored private var tripsAt: Date?
    @ObservationIgnored private var observer: NSObjectProtocol?

    var nearest: HikeTrip? { HikeTripsRules.nearest(trips) }
    var isStale: Bool { HikeGuidesRules.isStale(guidesState, now: Date()) }

    private init() { isPreview = false }

    /// For previews and tests of the screens: sample data, no store, no network.
    init(
        guides: [HikeGuide], trips: [HikeTrip] = [], notes: [String: HikeTripNote] = [:],
        saved: [SavedTourSnapshot] = [], state: HikeGuidesState = HikeGuidesState()
    ) {
        isPreview = true
        self.guides = HikeGuidesRules.sorted(guides)
        self.trips = trips
        self.notes = notes
        self.saved = saved
        guidesState = state
    }

    // MARK: - Starting

    /// Reads the kept copy. Called when the tab first appears.
    func start() {
        guard !started, !isPreview else { return }
        started = true
        guides = HikeStore.guides()
        covers = HikeStore.covers()
        guidesState = HikeStore.guidesState
        saved = SavedTours.all()
        loadPersonal()
        observer = NotificationCenter.default.addObserver(forName: SavedTours.didChange, object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { self?.saved = SavedTours.all() }
        }
        Reachability.shared.onChange { [weak self] online in
            if online { Task { await self?.refresh(.automatic) } }
        }
        // Before the phone forgets the session: nothing personal stays behind.
        SessionStore.shared.onSignOut { [weak self] in await self?.signedOut() }
    }

    private var userID: String? { SessionStore.shared.user?.id.uuidString.lowercased() }

    /// The kept trips, if they are this account's. Trips of someone who
    /// signed out while the tab was not running are wiped here.
    private func loadPersonal() {
        if let owner = HikeStore.owner, owner != userID, SessionStore.shared.isReady {
            HikeStore.wipePersonal()
            Task { await HikeReminderCenter.clear() }
        }
        guard userID != nil, HikeStore.owner == userID else {
            trips = []
            notes = [:]
            return
        }
        trips = HikeTripsRules.upcoming(HikeStore.trips(), today: HikeDates.today())
        notes = HikeStore.notes()
    }

    private func signedOut() async {
        HikeStore.wipePersonal()
        trips = []
        notes = [:]
        tripsAt = nil
        await HikeReminderCenter.clear()
    }

    // MARK: - Refreshing

    /// Brings the kept copy up to date. `.automatic`: the tab appeared, the
    /// app came to the front, the network came back — asks the server no more
    /// often than HikeGuidesRules.checkEvery. `.pull`: asks for everything now.
    func refresh(_ trigger: HikeGuidesRules.Trigger) async {
        guard !isPreview, !isRefreshing else { return }
        isRefreshing = true
        defer { isRefreshing = false }
        saved = SavedTours.all()
        async let articles: Void = refreshGuides(trigger)
        async let personal: Void = refreshTrips(trigger)
        _ = await (articles, personal)
    }

    private func refreshGuides(_ trigger: HikeGuidesRules.Trigger) async {
        let language = HikeText.language
        let now = Date()
        let state = guidesState
        if HikeGuidesRules.isDue(state, language: language, trigger: trigger, now: now) {
            let since = HikeGuidesRules.since(state, language: language, trigger: trigger, now: now)
            do {
                let answer = try await rpc(GetHikeGuides(p_lang: language, p_since: since))
                let changes = HikeGuidesRules.changes(stored: guides.map(\.id), answer: answer)
                HikeStore.apply(write: changes.write, remove: changes.remove)
                guidesState = HikeGuidesRules.after(answer, language: language, wasFull: since == nil, state: state, now: Date())
                HikeStore.guidesState = guidesState
                guides = HikeStore.guides()
                covers = HikeStore.covers()
                lastTryFailed = false
            } catch {
                if RpcFailure.isMissingFunction(error) {
                    guidesState.missingOnServer = true
                    HikeStore.guidesState = guidesState
                } else {
                    lastTryFailed = true
                }
                return
            }
        }
        await downloadCovers()
    }

    /// Downloads the covers that are not on the phone, one after another,
    /// until the budget for them is used up.
    private func downloadCovers() async {
        var size = HikeStore.coversSize()
        for (id, address) in HikeStore.missingCovers() {
            guard size < HikeStore.coversBudget, let url = HikeStore.coverURL(address) else { continue }
            guard let (data, answer) = try? await URLSession.shared.data(from: url),
                  (answer as? HTTPURLResponse)?.statusCode == 200 else { continue }
            let side = HikeStore.coverSide
            let small = await Task.detached(priority: .utility) { HikeStore.resized(data, side: side) }.value
            guard let small, size + small.count <= HikeStore.coversBudget else { continue }
            if HikeStore.keepCover(small, of: id, from: address) {
                size += small.count
                covers = HikeStore.covers()
            }
        }
    }

    private func refreshTrips(_ trigger: HikeGuidesRules.Trigger) async {
        guard SessionStore.shared.isReady else { return }
        guard let userID else {
            if HikeStore.owner != nil || !trips.isEmpty { await signedOut() }
            return
        }
        // The session became known after the tab had started, or the account changed.
        if trips.isEmpty || HikeStore.owner != userID { loadPersonal() }
        // Bookings change rarely; a pull always asks.
        if trigger == .automatic, let last = tripsAt, Date().timeIntervalSince(last) < 5 * 60 {
            await setReminders()
            return
        }
        let language = HikeText.language
        let today = HikeDates.today()
        async let confirmedAnswer = try? await rpc(HikeMyTrips(p_lang: language))
        async let bookingsAnswer = try? await HikeTripsAPI.bookings(userID: userID, today: today)
        let (confirmed, bookings) = await (confirmedAnswer, bookingsAnswer)
        // No answer about the confirmed trips: the kept copy stays as it is.
        guard let confirmed, self.userID == userID else {
            trips = HikeTripsRules.upcoming(trips, today: today)
            await setReminders()
            return
        }
        var merged = HikeTripsRules.merge(bookings: bookings, confirmed: confirmed, kept: trips, today: today)
        store(merged, for: userID)

        // «Программа и что взять» of the nearest confirmed trips.
        var read = 0
        for index in merged.indices where merged[index].isConfirmed && read < HikeTripsRules.detailedTrips {
            read += 1
            guard let slug = merged[index].tourSlug,
                  let page = (try? await rpc(HikeTourPage(p_slug: slug, p_lang: language))) ?? nil else { continue }
            merged[index].days = (page.days ?? []).sorted { $0.day_number < $1.day_number }
                .map { HikeTrip.Day(number: $0.day_number, title: $0.title, text: $0.description) }
            merged[index].bring = page.tour?.what_to_bring ?? []
            merged[index].pageRead = true
        }
        guard self.userID == userID else { return }
        store(merged, for: userID)
        tripsAt = Date()
        await setReminders()
    }

    private func store(_ merged: [HikeTrip], for userID: String) {
        HikeStore.replaceTrips(merged)
        HikeStore.owner = userID
        trips = merged
        notes = HikeStore.notes()
    }

    // MARK: - The person's own marks

    func note(of bookingID: String) -> HikeTripNote { notes[bookingID] ?? HikeTripNote(bookingID: bookingID) }

    func toggle(_ key: String, of bookingID: String) {
        var note = note(of: bookingID)
        if note.ticks.contains(key) { note.ticks.remove(key) } else { note.ticks.insert(key) }
        write(note)
    }

    /// The meeting time the guide named, minutes from midnight in Bishkek;
    /// nil takes it away. The reminder follows it.
    func setMeeting(_ minutes: Int?, of bookingID: String) {
        var note = note(of: bookingID)
        note.meetingMinutes = minutes
        write(note)
        Task { await setReminders() }
    }

    private func write(_ note: HikeTripNote) {
        notes[note.bookingID] = note
        if !isPreview { HikeStore.save(note) }
    }

    /// Brings the pending reminders to what the trips and the meeting times say now.
    func setReminders() async {
        guard !isPreview else { return }
        let planned = HikeReminders.plan(trips, notes: notes, now: Date())
        reminderPermission = await HikeReminderCenter.apply(planned)
    }
}

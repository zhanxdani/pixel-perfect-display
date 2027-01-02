import Foundation
import Observation
import SwiftUI

/// The tour's form (docs/tour-wizard.md): a new tour and a draft go step by
/// step and save themselves; a tour that went to moderation opens the same
/// parts as tabs and is saved by «Сохранить изменения». The rules are the
/// site's (TourDraft.swift); when to save is TourAutosave.
@MainActor
@Observable
final class TourEditorModel {
    enum State: Equatable {
        case loading, ready
        /// «Вокруг света»: its form («Куда едем») is the site's page.
        case world
        case notFound
        case failed(String)
    }

    enum Busy: Equatable {
        case saving, publishing
        case copying(String)
    }

    let organizer: OrganizerProfile
    let userID: String

    private(set) var state: State = .loading
    /// The tour in the database; nil — a new one, not saved yet.
    private(set) var tour: EditableTour?
    private(set) var draft = TourDraft()
    private(set) var whatsapp = ""
    private(set) var step: EditorStep = .start
    private(set) var errors: [TourField: TourFieldProblem] = [:]
    private(set) var whatsappInvalid = false
    private(set) var kinds: [TourKind] = []
    private(set) var places: [TourPlace] = []
    private(set) var regions: [TourRegion] = []
    /// The organizer's latest tours, for «Копия» on the first step.
    private(set) var myTours: [OrganizerTour] = []
    /// The profile's number shown to everyone, as digits.
    private(set) var profileWhatsapp: String?
    private(set) var templateID: String?
    /// A new tour was brought back from the phone's copy.
    private(set) var restored = false
    private(set) var busy: Busy?
    private(set) var autosave = TourAutosave(kind: .newTour, saved: .init(draft: TourDraft(), whatsapp: ""))
    /// The tour went to moderation: the editor closes.
    private(set) var wasSubmitted = false
    var notice: OrganizerNotice?
    var needsTelegram = false
    /// «Вокруг света» was picked as the kind: it is filled in on the site.
    var worldAsked = false

    @ObservationIgnored private var tourID: String?
    @ObservationIgnored private var firstStep: EditorStep?
    @ObservationIgnored private let store: TourLocalStore
    @ObservationIgnored private let shelf: TourPhotoShelf
    @ObservationIgnored private var isSample = false
    @ObservationIgnored private var savedWhatsapp: String?
    @ObservationIgnored private var savedSeason: [Int] = []
    @ObservationIgnored private var localTimer: Task<Void, Never>?
    @ObservationIgnored private var saveTimer: Task<Void, Never>?

    init(
        organizer: OrganizerProfile,
        userID: String,
        tourID: String?,
        step: EditorStep? = nil,
        store: TourLocalStore? = nil,
        shelf: TourPhotoShelf = .shared
    ) {
        self.organizer = organizer
        self.userID = userID
        self.tourID = tourID
        firstStep = step
        self.store = store ?? TourLocalStore(userID: userID)
        self.shelf = shelf
    }

    /// For previews: a form that is already there, and no network.
    convenience init(sample: EditorSample) {
        self.init(
            organizer: OrganizerSamples.organizer,
            userID: "sample",
            tourID: sample.tour?.id,
            store: TourLocalStore(userID: "sample", defaults: UserDefaults(suiteName: "tourricon.preview") ?? .standard),
            shelf: TourPhotoShelf(
                directory: FileManager.default.temporaryDirectory.appendingPathComponent("tourricon-preview-photos"),
                outbox: nil
            )
        )
        isSample = true
        kinds = sample.kinds
        places = sample.places
        regions = sample.regions
        myTours = sample.myTours
        if let tour = sample.tour {
            adopt(tour, step: sample.step)
        } else {
            draft = sample.draft
            step = sample.step
        }
        state = .ready
    }

    // MARK: - What the screen asks

    var status: TourStatus { tour?.status ?? .draft }
    var mode: EditorMode { EditorMode.of(saved: tour != nil, status: status) }
    var steps: [EditorStep] { mode.steps }
    var canSubmit: Bool { status == .draft || status == .rejected }
    var isBusy: Bool { busy != nil }

    private var index: Int { max(steps.firstIndex(of: step) ?? 0, 0) }
    var previousStep: EditorStep? { index > 0 ? steps[index - 1] : nil }
    var nextStep: EditorStep? { index + 1 < steps.count ? steps[index + 1] : nil }
    var stepNumber: Int { index + 1 }

    /// A step that is behind in the wizard: shown ticked.
    func isDone(_ s: EditorStep) -> Bool {
        guard mode == .wizard, s != step, let at = steps.firstIndex(of: s) else { return false }
        return at < index || (s == .start && (tour != nil || templateID != nil))
    }

    var kind: TourKind? { kinds.first { $0.id == draft.category_ids.first } }
    var template: TourTemplate? { TourTemplates.all().first { $0.id == templateID } }
    var hints: [QualityHint] { TourQuality.hints(draft) }
    var defaultSeason: [Int] { SeasonRules.defaultMonths(slugs: [kind?.slug].compactMap { $0 }) }

    var waitingPhotos: [TourPhotoShelf.Item] { shelf.waiting(owner: userID, tour: shelfKey) }
    var photoRoom: Int { TourPhotoRules.room(photos: draft.photos.count, waiting: waitingPhotos.count) }
    func picture(_ item: TourPhotoShelf.Item) -> UIImage? { shelf.picture(item) }

    private var shelfKey: String { tour?.id ?? TourPhotoShelf.newTourKey }
    private var snapshot: TourAutosave.Snapshot { .init(draft: draft, whatsapp: whatsapp) }

    func placeName(_ id: String) -> String { places.first { $0.id == id }?.name.text() ?? "…" }

    /// The site's page of this tour's form: what the app does not have yet.
    var sitePath: String { tour.map { OrganizerPaths.edit(tourID: $0.id) } ?? OrganizerPaths.newTour }

    // MARK: - Loading

    func load() async {
        guard !isSample else { return }
        do {
            async let kinds = TourEditorReads.kinds()
            async let places = TourEditorReads.places()
            async let regions = TourEditorReads.regions()
            var loaded: EditableTour?
            if let tourID {
                loaded = try await TourEditorReads.tour(id: tourID)
                if loaded == nil {
                    state = .notFound
                    return
                }
            }
            self.kinds = try await kinds
            self.places = try await places
            self.regions = try await regions

            if let loaded {
                let world = Set(self.kinds.filter(\.isWorld).map(\.id))
                if !world.isDisjoint(with: loaded.draft.category_ids) {
                    state = .world
                    return
                }
                adopt(loaded, step: firstStep)
            } else {
                startNew()
                myTours = (try? await OrganizerReads.tours(organizerID: organizer.id)) ?? []
            }
            profileWhatsapp = await TourEditorReads.profileWhatsapp()
            state = .ready
        } catch {
            if state != .ready { state = .failed(OrgText.error(error, .tour)) }
        }
    }

    private func adopt(_ loaded: EditableTour, step requested: EditorStep?) {
        tour = loaded
        draft = loaded.draft
        whatsapp = loaded.whatsapp.map(WaNumber.format) ?? ""
        savedWhatsapp = loaded.whatsapp
        savedSeason = loaded.draft.season_months
        errors = [:]
        whatsappInvalid = false
        restored = false
        step = requested.flatMap { steps.contains($0) ? $0 : nil } ?? .main
        autosave = TourAutosave(kind: loaded.status == .draft ? .draft : .moderated, saved: snapshot)
        takeArrivedPhotos()
    }

    private func startNew() {
        tour = nil
        autosave = TourAutosave(kind: .newTour, saved: snapshot)
        guard let copy = store.read() else { return }
        draft = copy.draft
        whatsapp = copy.whatsapp
        templateID = copy.template
        step = copy.step
        restored = true
        autosave = TourAutosave(kind: .newTour, saved: snapshot)
    }

    // MARK: - Typing

    func set<Value: Equatable>(_ keyPath: WritableKeyPath<TourDraft, Value>, _ value: Value, clearing field: TourField? = nil) {
        guard draft[keyPath: keyPath] != value else { return }
        draft[keyPath: keyPath] = value
        if let field { errors[field] = nil }
        changed()
    }

    func binding<Value: Equatable>(
        _ keyPath: WritableKeyPath<TourDraft, Value>, clearing field: TourField? = nil
    ) -> Binding<Value> {
        Binding(
            get: { self.draft[keyPath: keyPath] },
            set: { self.set(keyPath, $0, clearing: field) }
        )
    }

    var whatsappBinding: Binding<String> {
        Binding(
            get: { self.whatsapp },
            set: { value in
                guard self.whatsapp != value else { return }
                self.whatsapp = value
                self.whatsappInvalid = false
                self.changed()
            }
        )
    }

    /// One kind per tour: a tap on the chosen one takes it off.
    func pick(_ kind: TourKind) {
        if kind.isWorld {
            worldAsked = true
            return
        }
        set(\.category_ids, draft.category_ids == [kind.id] ? [] : [kind.id], clearing: .category_ids)
    }

    func togglePlace(_ id: String) {
        set(\.location_ids, draft.location_ids.contains(id) ? draft.location_ids.filter { $0 != id } : draft.location_ids + [id])
    }

    func toggleMonth(_ month: Int) {
        set(\.season_months, SeasonRules.toggle(month, in: draft.season_months))
    }

    private func changed() {
        run(autosave.handle(.edited(snapshot)))
    }

    // MARK: - Steps

    func goTo(_ next: EditorStep) {
        guard steps.contains(next), next != step else { return }
        step = next
        notice = nil
        // The step is part of a new tour's copy on the phone.
        if tour == nil { changed() }
    }

    /// «Далее»: this step's checks, then a save — or, before the tour has a
    /// title and a price, the copy on this phone.
    func next() async {
        guard let nextStep, !isBusy else { return }
        if step == .start { return goTo(nextStep) }
        let all = TourDraftRules.validate(draft)
        let here = TourDraftRules.problems(all, on: step)
        if let first = TourDraftRules.first(here) {
            errors = here
            notice = .problem(Self.text(first.problem))
            return
        }
        errors = [:]
        if tour == nil, !all.isEmpty { return goTo(nextStep) }
        guard await persist() != nil else { return }
        goTo(nextStep)
    }

    func back() {
        if let previousStep { goTo(previousStep) }
    }

    // MARK: - The first step

    func choose(_ template: TourTemplate) {
        draft = TourTemplateRules.apply(template, to: draft, kinds: kinds.map { (id: $0.id, slug: $0.slug) })
        templateID = template.id
        changed()
        goTo(.main)
    }

    /// «Копия»: a draft with everything the tour has opens in place of the new one.
    func copy(_ source: OrganizerTour) async {
        guard !isBusy, !isSample else { return }
        busy = .copying(source.id)
        defer { busy = nil }
        do {
            let id = try await rpc(DuplicateTour(_tour_id: source.id))
            run(autosave.handle(.restarted(snapshot)))
            guard let copy = try await TourEditorReads.tour(id: id) else { return }
            tourID = id
            templateID = nil
            adopt(copy, step: .main)
        } catch {
            notice = .problem(OrgText.error(error, .tour))
        }
    }

    /// «Начать заново»: the copy on the phone is forgotten.
    func restart() {
        guard tour == nil else { return }
        draft = TourDraft()
        whatsapp = ""
        templateID = nil
        restored = false
        errors = [:]
        whatsappInvalid = false
        notice = nil
        step = .start
        shelf.removeAll(owner: userID, tour: TourPhotoShelf.newTourKey)
        run(autosave.handle(.restarted(snapshot)))
    }

    // MARK: - Saving

    static func text(_ problem: TourFieldProblem) -> String { OrgText.s("editor.problem.\(problem.rawValue)") }

    func errorText(_ field: TourField) -> String? { errors[field].map(Self.text) }

    /// «Сохранить изменения» of a tour that went to moderation.
    func save() async {
        guard !isBusy else { return }
        if await persist() != nil { notice = .done(OrgText.s("editor.saved")) }
    }

    /// «Опубликовать»: saves, then sends the tour to moderation. Requests
    /// arrive in Telegram, so without the bot the database refuses; the tour
    /// is saved all the same.
    func publish() async {
        guard !isBusy, canSubmit else { return }
        // A status that could not be read: the database decides.
        var telegram: TelegramStatus?
        if !isSample { telegram = try? await rpc(MyTelegramStatus()) }
        guard let id = await persist() else { return }
        if let telegram, !telegram.connected {
            needsTelegram = true
            return
        }
        guard !isSample else { return }
        busy = .publishing
        defer { busy = nil }
        do {
            _ = try await rpc(SubmitTourForReview(_tour_id: id))
            run(autosave.handle(.submitted))
            wasSubmitted = true
        } catch {
            notice = .problem(OrgText.error(error, .tour))
        }
    }

    /// Checks the form and saves it. Answers the tour's id, or nil with the
    /// reason in `notice` and the step with the problem opened.
    private func persist() async -> String? {
        notice = nil
        takeArrivedPhotos()
        let problems = TourDraftRules.validate(draft)
        errors = problems
        if let first = TourDraftRules.first(problems) {
            notice = .problem(Self.text(first.problem))
            open(TourDraftRules.step(of: first.field))
            return nil
        }
        let typed = whatsapp.trimmed
        let number = typed.isEmpty ? nil : WaNumber.digits(typed)
        if !typed.isEmpty, number == nil {
            whatsappInvalid = true
            notice = .problem(OrgText.s("editor.whatsapp.invalid"))
            open(.contact)
            return nil
        }
        if isSample { return tour?.id ?? "sample" }

        busy = .saving
        defer { busy = nil }
        run(autosave.handle(.saveStarted))
        do {
            let id = try await write(draft, whatsapp: number)
            if let number { whatsapp = WaNumber.format(number) }
            run(autosave.handle(.saveSucceeded(snapshot)))
            return id
        } catch {
            run(autosave.handle(.saveFailed))
            notice = .problem(OrgText.error(error, .tour))
            return nil
        }
    }

    private func open(_ target: EditorStep) {
        if steps.contains(target) { step = target }
    }

    /// The three calls of a save, as the site makes them: the tour, then its
    /// WhatsApp and its season when they changed.
    private func write(_ form: TourDraft, whatsapp number: String?) async throws -> String {
        let id = try await rpc(
            SaveTour(
                _tour_id: tour?.id,
                _data: TourDraftRules.payload(form, originalLanguage: tour == nil ? AppConfig.language : nil)
            )
        )
        if tour == nil {
            // The tour exists from here on, whatever happens to the next two
            // calls: a second try must not create it again.
            created(id, form: form)
        }
        if number != savedWhatsapp {
            _ = try await rpc(SetTourWhatsapp(_tour_id: id, _whatsapp: number ?? ""))
            savedWhatsapp = number
        }
        if form.season_months != savedSeason {
            _ = try await rpc(SetTourSeason(_tour_id: id, _months: form.season_months))
            savedSeason = form.season_months
        }
        return id
    }

    private func created(_ id: String, form: TourDraft) {
        tourID = id
        tour = EditableTour(
            id: id,
            slug: "",
            status: .draft,
            rejection_reason: nil,
            rejection_codes: [],
            admin_hidden_reason: nil,
            whatsapp: nil,
            draft: form
        )
        restored = false
        shelf.rename(owner: userID, from: TourPhotoShelf.newTourKey, to: id)
        // What the database has now: the form without the season and the
        // number, which are saved next.
        var kept = form
        kept.season_months = savedSeason
        run(autosave.handle(.saveSucceeded(.init(draft: kept, whatsapp: ""))))
    }

    // MARK: - Leaving

    func movedToBackground() {
        flagWhatsapp()
        run(autosave.handle(.movedToBackground))
    }

    func leaving() {
        run(autosave.handle(.leaving))
    }

    /// The one check said at once, under the field, without stopping the person.
    private func flagWhatsapp() {
        if autosave.kind == .draft, !WaNumber.isAcceptable(whatsapp) { whatsappInvalid = true }
    }

    // MARK: - Photos

    /// Photos the person picked: each is made small, kept on the phone and
    /// sent when there is a network (TourPhotoShelf).
    func addPhotos(_ files: [Data]) async {
        var unreadable = 0
        for data in files.prefix(photoRoom) {
            let jpeg = await Task.detached(priority: .userInitiated) { TourPhotoFile.prepare(data) }.value
            guard let jpeg else {
                unreadable += 1
                continue
            }
            do {
                try shelf.add(jpeg: jpeg, owner: userID, tour: shelfKey)
            } catch {
                unreadable += 1
            }
        }
        if unreadable > 0 { notice = .problem(OrgText.s("editor.photos.unreadable")) }
    }

    /// Photos that arrived on the site go into the form.
    func takeArrivedPhotos() {
        let urls = shelf.takeArrived(owner: userID, tour: shelfKey)
        guard !urls.isEmpty else { return }
        let room = max(0, TourPhotoRules.maxPhotos - draft.photos.count)
        set(\.photos, draft.photos + urls.prefix(room))
    }

    func removePhoto(at index: Int) {
        guard draft.photos.indices.contains(index) else { return }
        var photos = draft.photos
        photos.remove(at: index)
        set(\.photos, photos)
    }

    func makeCover(_ index: Int) { set(\.photos, TourPhotoRules.makeCover(index, in: draft.photos)) }
    func movePhoto(_ index: Int, by step: Int) { set(\.photos, TourPhotoRules.move(index, by: step, in: draft.photos)) }
    func removeWaiting(_ item: TourPhotoShelf.Item) { shelf.remove(item.id) }
    func sendAgain(_ item: TourPhotoShelf.Item) { shelf.sendAgain(item.id) }

    // MARK: - Days

    func addDay() { set(\.days, draft.days + [TourDay()]) }

    func removeDay(at index: Int) {
        guard draft.days.indices.contains(index), draft.days.count > 1 else { return }
        var days = draft.days
        days.remove(at: index)
        set(\.days, days)
    }

    func dayBinding(_ index: Int, _ keyPath: WritableKeyPath<TourDay, String>) -> Binding<String> {
        Binding(
            get: { self.draft.days.indices.contains(index) ? self.draft.days[index][keyPath: keyPath] : "" },
            set: { value in
                guard self.draft.days.indices.contains(index) else { return }
                var days = self.draft.days
                days[index][keyPath: keyPath] = value
                self.set(\.days, days)
            }
        )
    }

    // MARK: - What the autosave asks for

    private func run(_ effects: [TourAutosave.Effect]) {
        for effect in effects {
            switch effect {
            case .scheduleLocalWrite:
                localTimer?.cancel()
                localTimer = timer(TourAutosave.localDelay) { $0.run($0.autosave.handle(.localTimerFired)) }
            case .cancelLocalWrite:
                localTimer?.cancel()
                localTimer = nil
            case .writeLocal(let snapshot):
                // Nothing is kept from the first step: the form is still empty there.
                guard step != .start, !isSample else { continue }
                store.write(
                    TourLocalCopy(draft: snapshot.draft, step: step, whatsapp: whatsapp, template: templateID)
                )
            case .clearLocal:
                store.clear()
            case .scheduleSave:
                saveTimer?.cancel()
                saveTimer = timer(TourAutosave.saveDelay) {
                    $0.flagWhatsapp()
                    $0.run($0.autosave.handle(.saveTimerFired))
                }
            case .cancelSave:
                saveTimer?.cancel()
                saveTimer = nil
            case .save(let snapshot):
                Task { await self.saveQuietly(snapshot) }
            }
        }
    }

    private func timer(_ delay: TimeInterval, _ fire: @escaping @MainActor (TourEditorModel) -> Void) -> Task<Void, Never> {
        Task { [weak self] in
            try? await Task.sleep(for: .seconds(delay))
            guard !Task.isCancelled, let self else { return }
            fire(self)
        }
    }

    /// A save nobody asked for: a failure says nothing — the next change,
    /// «Далее» or «Опубликовать» saves again and says why it could not.
    private func saveQuietly(_ snapshot: TourAutosave.Snapshot) async {
        guard !isBusy, !isSample, tour != nil else {
            run(autosave.handle(.saveFailed))
            return
        }
        do {
            _ = try await write(snapshot.draft, whatsapp: snapshot.whatsapp.isEmpty ? nil : WaNumber.digits(snapshot.whatsapp))
            run(autosave.handle(.saveSucceeded(snapshot)))
        } catch {
            run(autosave.handle(.saveFailed))
        }
    }
}

/// What a preview of the editor starts from.
struct EditorSample {
    var tour: EditableTour?
    var draft = TourDraft()
    var step: EditorStep = .start
    var kinds: [TourKind] = []
    var places: [TourPlace] = []
    var regions: [TourRegion] = []
    var myTours: [OrganizerTour] = []
}

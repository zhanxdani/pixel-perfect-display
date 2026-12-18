import Foundation

/// When a tour is saved without a button (docs/tour-wizard.md, «Когда тур
/// сохраняется»), as a state machine: it is told what happened and answers
/// what to do. It starts no timers and calls nothing itself — the editor's
/// model does that — so every rule can be tested (TourAutosaveTests).
///
/// - A new tour is kept on the phone: 0.4 s after a change, and at once when
///   the app goes to the background. The copy is dropped for good when the
///   tour is first saved to the database.
/// - A draft saves itself: 2 s after the last change, when the app goes to
///   the background and when the editor closes. Not while another save runs,
///   not when nothing changed, and not while the form does not pass its own
///   checks — «Далее» or «Опубликовать» says what is missing.
/// - A tour that went to moderation is saved by «Сохранить изменения» only.
struct TourAutosave: Equatable, Sendable {
    static let localDelay: TimeInterval = 0.4
    static let saveDelay: TimeInterval = 2

    /// What is compared to tell a change: the form and the WhatsApp as typed,
    /// trimmed.
    struct Snapshot: Equatable, Sendable {
        var draft: TourDraft
        var whatsapp: String

        init(draft: TourDraft, whatsapp: String) {
            self.draft = draft
            self.whatsapp = whatsapp.trimmed
        }

        /// The form passes its own checks, the number is empty or a number.
        var isValid: Bool {
            TourDraftRules.validate(draft).isEmpty && WaNumber.isAcceptable(whatsapp)
        }
    }

    enum Kind: Equatable, Sendable {
        /// Not in the database yet.
        case newTour
        /// In the database, not sent to moderation yet.
        case draft
        /// Went to moderation: no saving without the button.
        case moderated
    }

    /// «Сохранено» / «Сохранено на этом устройстве».
    enum Note: Equatable, Sendable { case server, local }

    enum Event: Equatable, Sendable {
        /// The form, the WhatsApp or — for a new tour — the step changed.
        case edited(Snapshot)
        case localTimerFired
        case saveTimerFired
        case movedToBackground
        /// The editor is being closed.
        case leaving
        /// A save by a button started («Далее», «Сохранить изменения», «Опубликовать»).
        case saveStarted
        /// A save, by a button or by itself, stored this snapshot.
        case saveSucceeded(Snapshot)
        case saveFailed
        /// «Опубликовать» went through: the tour is on moderation.
        case submitted
        /// «Начать заново» on a new tour.
        case restarted(Snapshot)
    }

    enum Effect: Equatable, Sendable {
        /// Fire `localTimerFired` in `localDelay`, instead of a timer already set.
        case scheduleLocalWrite
        case cancelLocalWrite
        case writeLocal(Snapshot)
        case clearLocal
        /// Fire `saveTimerFired` in `saveDelay`, instead of a timer already set.
        case scheduleSave
        case cancelSave
        /// Save now, quietly; answer with `saveSucceeded` or `saveFailed`.
        case save(Snapshot)
    }

    private(set) var kind: Kind
    private(set) var current: Snapshot
    /// What the database has; nil for a new tour.
    private(set) var lastSaved: Snapshot?
    private(set) var isSaving = false
    private(set) var note: Note?
    /// A new tour changed since its copy on the phone was written.
    private(set) var localIsStale = false

    init(kind: Kind, saved: Snapshot) {
        self.kind = kind
        current = saved
        lastSaved = kind == .newTour ? nil : saved
    }

    var hasUnsavedChanges: Bool { current != lastSaved }

    mutating func handle(_ event: Event) -> [Effect] {
        switch event {
        case .edited(let snapshot):
            current = snapshot
            switch kind {
            case .newTour:
                localIsStale = true
                return [.scheduleLocalWrite]
            case .draft:
                return [.scheduleSave]
            case .moderated:
                return []
            }

        case .localTimerFired:
            return writeLocalIfStale()

        case .saveTimerFired:
            return saveIfNeeded()

        case .movedToBackground, .leaving:
            if kind == .newTour {
                let write = writeLocalIfStale()
                return write.isEmpty ? [] : [.cancelLocalWrite] + write
            }
            return saveIfNeeded()

        case .saveStarted:
            isSaving = true
            return [.cancelSave]

        case .saveSucceeded(let snapshot):
            isSaving = false
            lastSaved = snapshot
            note = .server
            if kind == .newTour {
                // The tour is in the database now: a copy written after this
                // would come back as the next new tour's draft.
                kind = .draft
                localIsStale = false
                return [.cancelLocalWrite, .clearLocal] + (current != snapshot ? [.scheduleSave] : [])
            }
            // Something was typed while the save ran.
            return kind == .draft && current != snapshot ? [.scheduleSave] : []

        case .saveFailed:
            // Quietly: the next change, «Далее» or «Опубликовать» saves again
            // and says why it could not.
            isSaving = false
            return []

        case .submitted:
            kind = .moderated
            return [.cancelSave]

        case .restarted(let snapshot):
            guard kind == .newTour else { return [] }
            current = snapshot
            note = nil
            localIsStale = false
            return [.cancelLocalWrite, .clearLocal]
        }
    }

    private mutating func writeLocalIfStale() -> [Effect] {
        guard kind == .newTour, localIsStale else { return [] }
        localIsStale = false
        note = .local
        return [.writeLocal(current)]
    }

    private mutating func saveIfNeeded() -> [Effect] {
        guard kind == .draft, !isSaving, current != lastSaved, current.isValid else { return [] }
        isSaving = true
        return [.cancelSave, .save(current)]
    }
}

/// The copy of a new tour kept on the phone, as the site keeps it in the
/// browser: one per person, under `tourricon:new-tour:<user id>`.
struct TourLocalCopy: Codable, Equatable, Sendable {
    var draft: TourDraft
    var step: EditorStep
    var whatsapp: String
    var template: String?
}

struct TourLocalStore: @unchecked Sendable {
    let key: String
    let defaults: UserDefaults

    init(userID: String, defaults: UserDefaults = .standard) {
        key = "tourricon:new-tour:\(userID)"
        self.defaults = defaults
    }

    func read() -> TourLocalCopy? {
        guard let data = defaults.data(forKey: key) else { return nil }
        return try? JSONDecoder().decode(TourLocalCopy.self, from: data)
    }

    func write(_ copy: TourLocalCopy) {
        guard let data = try? JSONEncoder().encode(copy) else { return }
        defaults.set(data, forKey: key)
    }

    func clear() {
        defaults.removeObject(forKey: key)
    }
}

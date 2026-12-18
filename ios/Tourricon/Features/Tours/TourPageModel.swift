import Foundation
import Observation

/// A tour's page: its texts, departures, reviews and 👍, and what decides
/// whether the person may book (src/components/tours/TourPage.tsx,
/// booking/BookingCard.tsx). Without a network it shows the saved copy.
@MainActor
@Observable
final class TourPageModel {
    enum Phase: Equatable {
        case loading, ready, missing
        case failed(offline: Bool)
    }

    /// Who is looking, as far as booking goes (BookingCard on the site).
    enum Booker: Equatable {
        case unknown
        case ownTour
        case unconfirmed(email: String)
        case alreadySent(bookingID: String)
        case incompleteProfile
        case allowed
    }

    let slug: String
    let language: String

    private(set) var phase: Phase = .loading
    private(set) var page: TourPageData?
    /// What the screen shows: the page as loaded, or the saved copy.
    private(set) var content: SavedTourContent?
    /// File addresses of a saved copy's photos; web addresses otherwise.
    private(set) var photos: [URL] = []
    /// True: the saved copy is shown because the page did not load.
    private(set) var isOfflineCopy = false
    private(set) var departures: TourDepartures = .none
    private(set) var reviews: [TourReview] = []
    private(set) var like: TourLike?
    private(set) var booker: Booker = .unknown
    private(set) var profile: BookerProfile?
    /// Departures whose waitlist switch is being sent.
    private(set) var waitlistBusy: Set<String> = []
    private(set) var likeBusy = false

    init(slug: String, language: String = ToursFormat.language) {
        self.slug = slug
        self.language = language
    }

    /// For previews: a page that is already there.
    init(content: SavedTourContent, departures: TourDepartures = .none, reviews: [TourReview] = [], offline: Bool = false) {
        slug = content.slug
        language = content.language
        self.content = content
        self.departures = departures
        self.reviews = reviews
        isOfflineCopy = offline
        phase = .ready
    }

    var isGroup: Bool { content?.format == "group" }

    /// «Переведено автоматически» / «Показано на языке оригинала (…)», or nil.
    var translationNote: String? {
        guard let tour = page?.tour else { return nil }
        if tour.is_translated, tour.translation_source == "auto" { return ToursText.string("tourPage.translatedAuto") }
        if !tour.is_translated, tour.original_language != language {
            return ToursText.string(
                "tourPage.originalNote", ["lang": ToursText.string("langNames.\(tour.original_language)")]
            )
        }
        return nil
    }

    /// The page's address on the site, for «Поделиться».
    var shareURL: URL { AppConfig.siteURL(path: Route.tour(slug: slug).webPath, language: language) }

    var bookingTour: BookingForm.Tour? {
        guard let content else { return nil }
        return BookingForm.Tour(id: content.id, maxParticipants: content.maxParticipants, departures: isGroup ? departures : .none)
    }

    // MARK: Loading

    func load(userID: String?, email: String?, emailConfirmed: Bool) async {
        if page == nil, content == nil { phase = .loading }
        do {
            guard let loaded = try await rpc(GetTourPage(p_slug: slug, p_lang: language)) else {
                phase = .missing
                return
            }
            page = loaded
            isOfflineCopy = false
            photos = loaded.photos.compactMap { ToursImage.url($0, width: 1200) }
            content = SavedTourContent(page: loaded, departures: departures, language: language)
            phase = .ready
        } catch {
            if content == nil, let saved = SavedTours.tour(slug: slug) {
                content = saved.content
                photos = saved.photos
                departures = TourDepartures(
                    allow_custom_date: saved.content.allowsCustomDate,
                    departures: saved.content.departures.map {
                        TourDeparture(id: $0.id, starts_on: $0.startsOn, seats_left: $0.seatsLeft, status: $0.status)
                    }
                )
                isOfflineCopy = true
                phase = .ready
            } else if content == nil {
                phase = .failed(offline: RpcFailure.isOffline(error))
            }
            return
        }
        guard let tour = page?.tour else { return }

        // «Топ-выбор» counts a published tour's page views; nobody waits for it.
        if tour.status == "published" { Task { _ = try? await rpc(TrackTour(p_tour_id: tour.id, p_kind: "view")) } }

        async let dates: TourDepartures? = tour.format == "group"
            ? ((try? await rpc(GetTourDepartures(p_tour_id: tour.id))) ?? nil) : nil
        async let texts = try? await rpc(TourReviews(_tour_id: tour.id))
        async let mark = try? await rpc(TourLikeState(p_tour_id: tour.id))
        departures = await dates ?? .none
        reviews = await texts ?? reviews
        like = await mark ?? like
        if let page {
            content = SavedTourContent(page: page, departures: departures, language: language)
            SavedToursStore.shared.refresh(page: page, departures: departures)
        }
        await loadBooker(userID: userID, email: email, emailConfirmed: emailConfirmed)
    }

    /// Who is looking: asked again after a sign-in and after a request is sent.
    func loadBooker(userID: String?, email: String?, emailConfirmed: Bool) async {
        guard let tour = page?.tour, let userID else {
            booker = .unknown
            profile = nil
            return
        }
        async let organizer = try? await rpc(MyOrganizerID())
        async let open = try? await BookingReads.open(tourID: tour.id, userID: userID)
        async let row = try? await BookerProfile.read(userID: userID)
        let mine = (await organizer) ?? nil
        let openID = (await open) ?? nil
        profile = await row
        if let mine, mine == page?.organizer?.id {
            booker = .ownTour
        } else if !emailConfirmed {
            booker = .unconfirmed(email: email ?? "")
        } else if let openID {
            booker = .alreadySent(bookingID: openID)
        } else if let profile, !profile.isComplete {
            booker = .incompleteProfile
        } else {
            booker = .allowed
        }
        if let mark = try? await rpc(TourLikeState(p_tour_id: tour.id)) { like = mark }
    }

    func reloadDepartures() async {
        guard let tour = page?.tour, tour.format == "group" else { return }
        if let fresh = (try? await rpc(GetTourDepartures(p_tour_id: tour.id))) ?? nil { departures = fresh }
    }

    // MARK: Actions

    /// «Сообщить, если освободится» and back. Returns the words of a failure.
    func toggleWaitlist(_ departure: TourDeparture) async -> String? {
        guard !waitlistBusy.contains(departure.id) else { return nil }
        waitlistBusy.insert(departure.id)
        defer { waitlistBusy.remove(departure.id) }
        do {
            let waiting = try await rpc(SetDepartureWaitlist(p_departure_id: departure.id, p_on: !departure.waiting))
            if let index = departures.departures.firstIndex(where: { $0.id == departure.id }) {
                departures.departures[index].waiting = waiting
            }
            return nil
        } catch {
            await reloadDepartures()
            return ToursText.failure(error, prefix: "booking.errors")
        }
    }

    /// 👍 and back. Returns the words of a failure.
    func toggleLike() async -> String? {
        guard let tour = page?.tour, !likeBusy else { return nil }
        if like?.own == true { return ToursText.string("likes.own") }
        likeBusy = true
        defer { likeBusy = false }
        do {
            let answer = try await rpc(SetTourLike(p_tour_id: tour.id, p_on: !(like?.liked ?? false)))
            like = TourLike(likes: answer.likes, liked: answer.liked, own: like?.own ?? false)
            return nil
        } catch {
            return RpcFailure.isOffline(error) ? ToursText.string("error.offline") : ToursText.string("error.generic")
        }
    }
}

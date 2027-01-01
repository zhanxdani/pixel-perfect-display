import Foundation

/// Every place on the phone where a section keeps something, and what becomes
/// of it when the person who was signed in is not any more (PhoneOwner): the
/// one list of the app, called by it whatever tabs were open.
///
/// A new place is added here — scripts/ios-app.test.mjs finds the ones left
/// out. Paths are from ios/.
@MainActor
enum PersonalData {
    enum Leaving {
        case forgets(@MainActor () -> Void)
        /// Stays, and why: there is nothing of the person in it, or it is work
        /// that would be lost and that nobody else is shown.
        case keeps(String)
    }

    struct Place {
        let file: String
        let leaving: Leaving

        init(_ file: String, _ leaving: Leaving) {
            self.file = file
            self.leaving = leaving
        }
    }

    static let places: [Place] = [
        Place("Tourricon/Features/Chats/ChatsPush.swift", .forgets { ChatsPush.shared.forget() }),
        Place("Tourricon/Features/Chats/ChatModels.swift", .forgets { ChatCache.shared.clear() }),
        Place("Tourricon/Features/Chats/ChatOutbox.swift", .forgets { ChatOutbox.clear() }),
        Place("Tourricon/Features/Reviews/Reviews.swift", .forgets { ReviewsModel.shared.forget() }),
        Place("Tourricon/Features/Hike/HikeStore.swift", .forgets { HikeModel.shared.forget() }),
        Place("Tourricon/Features/Wallet/WalletStore.swift", .forgets { WalletTickets.shared.open(userID: nil) }),
        Place("Tourricon/Features/Wallet/TourDayActivity.swift", .forgets { Task { await TourDayActivity.shared.endAll() } }),
        Place("WalletShared/HomeWidgetData.swift", .forgets { HomeWidgets.tickets(nil) }),
        Place("Tourricon/Features/Passport/PassportModel.swift", .forgets { PassportModel.forget() }),
        Place("Tourricon/Features/Story/Trip.swift", .forgets { TripsModel.forget() }),
        Place("Tourricon/Features/Battle/Xp/XpMotion.swift", .forgets { LeagueUp.forget() }),
        // The catalogue of places and the rules of a claim stay: they are nobody's.
        Place("Tourricon/Features/Battle/Data/BattleCache.swift", .forgets { ClaimsOpen.forget() }),
        Place("Tourricon/Features/Organizer/ParticipantsStore.swift", .forgets { ParticipantsStore.shared.purge(owner: nil) }),

        Place("Tourricon/Core/Offline/Outbox.swift", .keeps(
            "a photo from a hike is not made twice: a check-in waits for its account (ClaimQueue); messages are removed above"
        )),
        Place("Tourricon/Features/Organizer/TourPhotoShelf.swift", .keeps("photos of an unfinished tour, shown to their owner only")),
        Place("Tourricon/Features/Organizer/TourAutosave.swift", .keeps("an unfinished tour, read by its owner's id only")),
        Place("Tourricon/Core/Backend/AppleSignIn.swift", .keeps(
            "the name Apple gives once, shown to nobody: it is written before the session changes and goes when the server has it"
        )),
        Place("Tourricon/Core/Backend/PhoneOwner.swift", .keeps("the id this list works by")),
        Place("Tourricon/Core/Backend/SessionStore.swift", .keeps("ids of sessions that are over")),
        Place("Tourricon/Core/Design/AppAppearance.swift", .keeps("the phone's look")),
        Place("Tourricon/Features/Profile/ProfileRoot.swift", .keeps("the phone's look")),
        Place("Tourricon/Features/Tours/SavedTours.swift", .keeps("open tours; a guest saves them too")),
        Place("Tourricon/Features/Quiz/Quiz.swift", .keeps("the phone's answer to a game; a guest has it too")),
        Place("Tourricon/Features/Hike/HikeWeather.swift", .keeps("the weather in Bishkek")),
        Place("Tourricon/Features/Wallet/WalletPass.swift", .keeps("whether the site makes passes")),
    ]

    static func forget() {
        for place in places {
            if case .forgets(let work) = place.leaving { work() }
        }
    }
}

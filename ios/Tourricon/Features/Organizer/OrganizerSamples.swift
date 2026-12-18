import Foundation

/// Made-up data for the previews and the tests: no network, no real people.
enum OrganizerSamples {
    static let organizer = OrganizerProfile(id: "org-1", display_name: "Алтын Тоо", slug: "altyn-too")

    static let stats = OrganizerStats(
        published_tours: 3,
        new_bookings: 2,
        bookings_30d: 14,
        total_reviews: 37,
        total_tours: 4,
        average_rating: 4.9
    )

    static let response = OrganizerResponseStats(
        requests: 12,
        answered: 11,
        avg_minutes: 14,
        median_minutes: 9,
        waiting_over_day: 0
    )

    static let tour = OrganizerBooking.Tour(
        id: "t1",
        title: "Ала-Куль за три дня",
        slug: "ala-kul-3-days",
        price_kgs: 4500,
        start_point: "Каракол, автовокзал"
    )

    static func booking(
        _ id: String,
        status: BookingStatus,
        name: String,
        people: Int,
        date: String = "2026-12-20",
        comment: String? = nil,
        language: String = "ru",
        account: Bool = true,
        departure: String? = "d1",
        reason: String? = nil
    ) -> OrganizerBooking {
        OrganizerBooking(
            id: id,
            status: status,
            desired_date: date,
            participants_count: people,
            comment: comment,
            cancel_reason: reason,
            created_at: "2026-12-17T08:15:00+00:00",
            contact_name: name,
            contact_phone: "+996555123456",
            contact_email: nil,
            language: language,
            tourist_id: account ? "user-\(id)" : nil,
            departure_id: departure,
            tour: tour
        )
    }

    static let bookings: [OrganizerBooking] = [
        booking("b1", status: .new, name: "Айгуль", people: 2, comment: "Можно ли взять палатку напрокат?"),
        booking("b2", status: .new, name: "James", people: 1, language: "en", account: false, departure: nil),
        booking("b3", status: .accepted, name: "Бекзат", people: 4),
        booking("b4", status: .rejected, name: "Нурлан", people: 6, reason: "Нет свободных мест"),
    ]

    static let history: [BookingHistoryEntry] = [
        BookingHistoryEntry(
            id: "h1",
            from_status: nil,
            to_status: "new",
            changed_by_role: "tourist",
            reason: nil,
            created_at: "2026-12-17T08:15:00+00:00"
        ),
        BookingHistoryEntry(
            id: "h2",
            from_status: "new",
            to_status: "accepted",
            changed_by_role: "organizer",
            reason: nil,
            created_at: "2026-12-17T08:29:00+00:00"
        ),
    ]

    static func departure(
        _ id: String,
        on day: String,
        seats: Int = 12,
        taken: Int = 8,
        status: String = "open",
        past: Bool = false,
        new: Int = 1,
        accepted: Int = 3,
        waitlist: Int = 0
    ) -> OrganizerDeparture {
        OrganizerDeparture(
            id: id,
            starts_on: day,
            seats: seats,
            taken: taken,
            status: status,
            past: past,
            new_count: new,
            accepted_count: accepted,
            waitlist: waitlist
        )
    }

    static let departures = OrganizerDepartures(
        tour: OrganizerDepartures.Tour(
            id: "t1",
            title: "Ала-Куль за три дня",
            slug: "ala-kul-3-days",
            status: "published",
            format: "group",
            max_participants: 12,
            allow_custom_date: true
        ),
        departures: [
            departure("d1", on: "2026-12-20"),
            departure("d2", on: "2026-12-27", taken: 12, new: 0, accepted: 5, waitlist: 2),
            departure("d3", on: "2027-01-03", taken: 0, status: "closed", new: 0, accepted: 0),
            departure("d0", on: "2026-12-06", past: true, new: 0),
        ]
    )

    static var departuresByID: [String: OrganizerDeparture] {
        Dictionary(uniqueKeysWithValues: departures.departures.map { ($0.id, $0) })
    }

    static func tour(_ id: String, _ title: String, status: TourStatus, format: String = "group") -> OrganizerTour {
        OrganizerTour(
            id: id,
            slug: "tour-\(id)",
            title: title,
            price_kgs: 4500,
            status: status,
            rejection_reason: status == .rejected ? "Добавьте программу второго дня." : nil,
            rejection_codes: status == .rejected ? ["no_program", "photos"] : [],
            published_at: status == .published || status == .hidden ? "2026-11-01T10:00:00+00:00" : nil,
            edited_after_review: false,
            admin_hidden_reason: nil,
            cover_url: nil,
            format: format
        )
    }

    static let tours: [OrganizerTour] = [
        tour("t1", "Ала-Куль за три дня", status: .published),
        tour("t2", "Конная прогулка в Джети-Огуз", status: .pending_review, format: "individual"),
        tour("t3", "Сон-Куль на выходные", status: .rejected),
        tour("t4", "Зимний Каракол", status: .hidden),
        tour("t5", "Перевал Арчалы-Тор", status: .draft),
    ]

    static func participant(
        _ id: String,
        _ name: String,
        people: Int = 1,
        status: String = "accepted",
        attendance: String? = nil,
        comment: String? = nil
    ) -> Participant {
        Participant(
            id: id,
            status: status,
            contact_name: name,
            contact_phone: "+996555123456",
            contact_email: nil,
            participants_count: people,
            comment: comment,
            language: "ru",
            created_at: "2026-12-10T08:00:00+00:00",
            group: nil,
            attendance: attendance,
            marked_at: nil
        )
    }

    static let participants = ParticipantsList(
        tour: ParticipantsList.Tour(
            id: "t1",
            title: "Ала-Куль за три дня",
            slug: "ala-kul-3-days",
            status: "published",
            format: "group",
            start_point: "Каракол, автовокзал",
            max_participants: 12
        ),
        departure: ParticipantsList.Departure(id: "d1", starts_on: "2026-12-20", seats: 12, taken: 8, status: "open"),
        date: "2026-12-20",
        can_mark: true,
        generated_at: "2026-12-18T04:00:00+00:00",
        accepted: [
            participant("p1", "Айгуль", people: 2, attendance: "present"),
            participant("p2", "Бекзат", people: 4, comment: "Вегетарианец"),
        ],
        fresh: [participant("p3", "Нурлан", people: 2, status: "new")],
        going: 6,
        waiting: 2,
        present: 2,
        no_show: 0
    )

    // MARK: - The tour's form

    static let kinds: [TourKind] = [
        TourKind(id: "k1", slug: "horse-tours", name: RefName(name_ru: "Конные туры", name_en: "Horse tours")),
        TourKind(id: "k2", slug: "hiking", name: RefName(name_ru: "Походы", name_en: "Hiking")),
        TourKind(id: "k3", slug: "jeep-tours", name: RefName(name_ru: "Джип-туры", name_en: "Jeep tours")),
        TourKind(id: "k4", slug: TourKind.worldSlug, name: RefName(name_ru: "Вокруг света", name_en: "Around the world")),
    ]

    static let regions: [TourRegion] = [
        TourRegion(id: "r1", name: RefName(name_ru: "Иссык-Кульская область", name_en: "Issyk-Kul region")),
        TourRegion(id: "r2", name: RefName(name_ru: "Нарынская область", name_en: "Naryn region")),
    ]

    static let places: [TourPlace] = [
        TourPlace(id: "p1", region_id: "r1", name: RefName(name_ru: "Каракол", name_en: "Karakol")),
        TourPlace(id: "p2", region_id: "r1", name: RefName(name_ru: "Джети-Огуз", name_en: "Jeti-Oguz")),
        TourPlace(id: "p3", region_id: "r2", name: RefName(name_ru: "Сон-Куль", name_en: "Son-Kul")),
    ]

    /// A form filled in the way a careful organizer fills it.
    static var draft: TourDraft {
        var d = TourDraft()
        d.title = "Конный тур на Сон-Куль"
        d.short_description = "Три дня верхом к высокогорному озеру, ночёвки в юртах."
        d.description = "Едем из Кочкора через перевал к озеру Сон-Куль."
        d.duration_hours = "72"
        d.max_participants = "8"
        d.price_kgs = "18000"
        d.difficulty = .medium
        d.included = "Лошадь и снаряжение\nГид-проводник"
        d.days = [
            TourDay(title: "Дорога и знакомство с лошадьми", description: ""),
            TourDay(title: "Переход через перевал", description: ""),
        ]
        d.photos = ["https://example.com/1.jpg", "https://example.com/2.jpg"]
        d.category_ids = ["k1"]
        d.location_ids = ["p3"]
        return d
    }

    /// A new tour on its first step.
    static var editorStart: EditorSample {
        EditorSample(kinds: kinds, places: places, regions: regions, myTours: tours)
    }

    /// A saved tour open at a step.
    static func editor(status: TourStatus, step: EditorStep) -> EditorSample {
        EditorSample(
            tour: EditableTour(
                id: "t9",
                slug: "son-kul-horse",
                status: status,
                rejection_reason: status == .rejected ? "Добавьте фото юрт и напишите, где ночуем." : nil,
                rejection_codes: status == .rejected ? ["photos", "description"] : [],
                admin_hidden_reason: nil,
                whatsapp: "996555123456",
                draft: draft
            ),
            step: step,
            kinds: kinds,
            places: places,
            regions: regions
        )
    }

    // MARK: - Reviews, statistics, the profile

    static let reviews: [OrganizerReview] = [
        OrganizerReview(
            id: "r1", rating: 5, text: "Отличный тур! Гид Айбек всё показал, накормил и довёз до дома. Поедем ещё.",
            organizer_reply: nil, created_at: "2026-12-10T09:30:00+00:00",
            tour_id: "t1", tour_title: "Ала-Арча: поход к водопаду Ак-Сай", author_name: "Мария"
        ),
        OrganizerReview(
            id: "r2", rating: 4, text: "Красиво, но выехали на сорок минут позже.",
            organizer_reply: "Спасибо за отзыв! Задержались из-за дороги, в следующий раз предупредим заранее.",
            created_at: "2026-11-28T14:00:00+00:00",
            tour_id: "t2", tour_title: "Иссык-Куль за два дня", author_name: nil
        ),
    ]

    static let statsRow = TourStatsRow(
        tour_id: "t1", slug: "ala-archa-ak-sai", title: "Ала-Арча: поход к водопаду Ак-Сай",
        status: "published", has_cover: true,
        views: 412, clicks: 96, whatsapp: 18, likes: 7, likes_total: 31,
        bookings: 9, accepted: 6, answered: 8,
        conversion: 2.2, response_minutes: 95, peer_conversion: 3.1
    )

    static let statsDaily: [TourStatsDay] = (1...14).map { day in
        TourStatsDay(
            day: String(format: "2026-12-%02d", day),
            views: 18 + (day * 7) % 23, clicks: 3 + (day * 5) % 9, whatsapp: day % 3,
            bookings: day % 4 == 0 ? 2 : (day % 3 == 0 ? 1 : 0), accepted: day % 4 == 0 ? 1 : 0
        )
    }

    static let profileDetails = OrganizerProfileDetails(
        id: "org-1", slug: "altyn-too", display_name: "Алтын Тоо", type: "company",
        description: "Водим в горы с 2015 года: однодневные походы и туры на Иссык-Куль. Говорим по-русски и по-английски.",
        region_id: "r1", city: "Бишкек",
        phone: "+996 555 123 456", whatsapp: "+996 555 123 456", telegram: "@altyn_too", whatsapp_public: true,
        instagram: "altyn.too", website: "https://altyn-too.kg"
    )

    static let profileTranslations: [OrganizerTranslation] = [
        OrganizerTranslation(
            lang: "en", description: "We have been guiding in the mountains since 2015.", isAuto: true
        ),
        OrganizerTranslation(lang: "ky", description: "", isAuto: false),
    ]
}

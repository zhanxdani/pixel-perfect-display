import SwiftUI

/// A tour's page (src/components/tours/TourView.tsx): the gallery, what the
/// tour is, its dates, the programme, the reviews, the organizer, and at the
/// bottom the price with «Оставить заявку».
struct TourPageScreen: View {
    @Environment(Navigator.self) private var navigator
    @Environment(SessionStore.self) private var session
    @Environment(SignInGate.self) private var gate
    @Environment(\.openURL) private var openURL
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    @State private var model: TourPageModel
    @State private var booking: BookingStart?
    @State private var notice: String?
    @State private var allDepartures = false
    /// The card this page was opened from: shown until the page has loaded.
    @State private var card: CatalogTour?
    /// The price rises from below once the page is there.
    @State private var barUp = false

    /// The booking sheet, opened on a departure or without one.
    struct BookingStart: Identifiable {
        let id = UUID()
        var departureID: String?
    }

    init(slug: String) {
        _model = State(initialValue: TourPageModel(slug: slug))
        _card = State(initialValue: TourHandoff.card(slug: slug))
    }

    /// For previews.
    init(model: TourPageModel) { _model = State(initialValue: model) }

    private var userID: String? { session.user?.id.uuidString.lowercased() }

    var body: some View {
        Group {
            switch model.phase {
            case .loading:
                if let card { preview(card) } else { LoadingState() }
            case .missing:
                EmptyState(
                    title: "app.tour.missing.title", message: "app.tour.missing.text", symbol: "map",
                    table: ToursText.table, actionTitle: "catalog.allTours"
                ) {
                    navigator.show(.tours)
                }
            case .failed(let offline):
                ErrorState(
                    title: offline ? "app.offline.title" : "app.loadError.title",
                    message: offline ? "app.offline.text" : "app.loadError.text",
                    symbol: offline ? "wifi.slash" : "exclamationmark.triangle",
                    table: ToursText.table
                ) {
                    Task { await load() }
                }
            case .ready:
                if let content = model.content { page(content) }
            }
        }
        .animation(reduceMotion ? nil : .easeOut(duration: 0.25), value: model.phase)
        .background(Theme.background.ignoresSafeArea())
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { toolbar }
        .tourZoomPage(slug: model.slug, fromCard: card != nil)
        .task(id: userID) {
            if model.page == nil { await load() } else { await loadBooker() }
            await ToursRates.shared.load()
        }
        .sheet(item: $booking) { start in
            BookingSheet(model: model, departureID: start.departureID) { await loadBooker() }
        }
        .alert(notice ?? "", isPresented: Binding(get: { notice != nil }, set: { if !$0 { notice = nil } })) {
            Button(ToursText.string("app.ok"), role: .cancel) {}
        }
    }

    private func load() async {
        await model.load(userID: userID, email: session.user?.email, emailConfirmed: session.user?.emailConfirmedAt != nil)
    }

    private func loadBooker() async {
        await model.loadBooker(
            userID: userID, email: session.user?.email, emailConfirmed: session.user?.emailConfirmedAt != nil
        )
    }

    @ToolbarContentBuilder private var toolbar: some ToolbarContent {
        ToolbarItemGroup(placement: .topBarTrailing) {
            if let content = model.content {
                if !model.isOfflineCopy, let like = model.like {
                    Button {
                        gate.require { Task { notice = await model.toggleLike() } }
                    } label: {
                        Label {
                            Text(verbatim: ToursFormat.number(like.likes))
                        } icon: {
                            Image(systemName: like.liked ? "hand.thumbsup.fill" : "hand.thumbsup")
                        }
                        .labelStyle(.titleAndIcon)
                    }
                    .disabled(model.likeBusy)
                    .accessibilityLabel(Text(verbatim: ToursText.string(like.liked ? "likes.unlike" : "likes.like")))
                    .accessibilityValue(Text(verbatim: ToursText.string("likes.count", ["n": String(like.likes)])))
                }
                SaveTourButton(
                    tourID: content.id, slug: content.slug, page: model.page, departures: model.departures, onPhoto: false
                )
                ShareLink(item: model.shareURL, subject: Text(verbatim: content.title)) {
                    Image(systemName: "square.and.arrow.up")
                }
                .accessibilityLabel(Text(verbatim: ToursText.string("app.share")))
            }
        }
    }

    // MARK: - The page

    /// The page as far as the card knows it: no wait on an empty screen.
    private func preview(_ card: CatalogTour) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                TourGallery(photos: [], cover: TourHandoff.photo(of: card))
                VStack(alignment: .leading, spacing: Theme.Space.s) {
                    Text(verbatim: card.title).font(.title.weight(.bold)).accessibilityAddTraits(.isHeader)
                    Text(verbatim: TourCardView.facts(of: card)).font(.subheadline).foregroundStyle(.secondary)
                    ProgressView().frame(maxWidth: .infinity).padding(.top, Theme.Space.xl)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, Theme.Space.l)
                .padding(.top, Theme.Space.xl)
            }
        }
    }

    private func page(_ content: SavedTourContent) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                TourGallery(photos: model.photos, cover: card.flatMap(TourHandoff.photo(of:)))
                    .parallaxHeader(reduceMotion: reduceMotion)
                VStack(alignment: .leading, spacing: Theme.Space.xl) {
                    head(content)
                    if model.isOfflineCopy { offlineNote }
                    if let text = content.text, !text.isEmpty {
                        Text(verbatim: text).font(.body).frame(maxWidth: .infinity, alignment: .leading)
                    }
                    TourFacts(content: content)
                    if model.isGroup, !model.departures.departures.isEmpty { departures }
                    if !content.days.isEmpty { programme(content.days) }
                    bullets("tourPage.included", content.included, symbol: "checkmark.circle.fill", tint: .green)
                    bullets("tourPage.notIncluded", content.notIncluded, symbol: "xmark.circle", tint: .secondary)
                    bullets("tourPage.whatToBring", content.whatToBring, symbol: "backpack", tint: .accentColor)
                    if let requirements = content.requirements, !requirements.isEmpty {
                        block("tourPage.requirements") { Text(verbatim: requirements).font(.body) }
                    }
                    if !model.isOfflineCopy { TourReviewsBlock(reviews: model.reviews) }
                    organizer(content)
                }
                .padding(.horizontal, Theme.Space.l)
                .padding(.top, Theme.Space.xl)
                .frame(maxWidth: .infinity, alignment: .leading)
                // Slides over the photo, which moves slower.
                .background(Theme.background)
            }
            .padding(.bottom, Theme.Space.xl)
        }
        .safeAreaInset(edge: .bottom) {
            if !model.isOfflineCopy {
                bookingBar(content)
                    .offset(y: barUp || reduceMotion ? 0 : 160)
                    .onAppear { withAnimation(Motion.spring.delay(0.2)) { barUp = true } }
            }
        }
    }

    private func head(_ content: SavedTourContent) -> some View {
        VStack(alignment: .leading, spacing: Theme.Space.s) {
            Text(verbatim: content.title)
                .font(.title.weight(.bold))
                .accessibilityAddTraits(.isHeader)
            let line = [
                content.regionName,
                content.durationHours.flatMap { $0 > 0 ? ToursFormat.duration(hours: $0) : nil },
                ToursText.string("tourPage.difficulty.\(content.difficulty)"),
            ].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " · ")
            Text(verbatim: line).font(.subheadline).foregroundStyle(.secondary)
            if let organizer = model.page?.organizer, organizer.total_reviews > 0 || !model.reviews.isEmpty {
                TourRatingLabel(
                    rating: Self.average(model.reviews) ?? organizer.average_rating,
                    reviews: model.reviews.isEmpty ? organizer.total_reviews : model.reviews.count
                )
            }
            if let note = model.translationNote {
                Label { Text(verbatim: note) } icon: { Image(systemName: "character.bubble") }
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
            if let summary = content.summary, !summary.isEmpty {
                Text(verbatim: summary).font(.callout).foregroundStyle(.secondary)
            }
        }
    }

    /// The tour's own rating, from its reviews.
    static func average(_ reviews: [TourReview]) -> Double? {
        guard !reviews.isEmpty else { return nil }
        return Double(reviews.reduce(0) { $0 + $1.rating }) / Double(reviews.count)
    }

    private var offlineNote: some View {
        Label {
            Text(verbatim: ToursText.string("app.saved.offlineNote"))
        } icon: {
            Image(systemName: "wifi.slash")
        }
        .font(.footnote)
        .padding(Theme.Space.m)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.orange.opacity(0.14), in: RoundedRectangle(cornerRadius: Theme.Radius.control, style: .continuous))
    }

    private func block<Content: View>(_ key: String, @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: Theme.Space.m) {
            Text(verbatim: ToursText.string(key)).font(.title3.weight(.semibold)).accessibilityAddTraits(.isHeader)
            content()
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    @ViewBuilder
    private func bullets(_ key: String, _ items: [String], symbol: String, tint: Color) -> some View {
        if !items.isEmpty {
            block(key) {
                ForEach(Array(items.enumerated()), id: \.offset) { _, item in
                    Label {
                        Text(verbatim: item).font(.body)
                    } icon: {
                        Image(systemName: symbol).foregroundStyle(tint)
                    }
                }
            }
        }
    }

    private func programme(_ days: [SavedTourContent.Day]) -> some View {
        block("tourPage.program") {
            ForEach(days, id: \.number) { day in
                VStack(alignment: .leading, spacing: 4) {
                    Text(verbatim: ToursText.string("tourPage.day", ["n": String(day.number)]))
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(Color.accentColor)
                    if let title = day.title, !title.isEmpty { Text(verbatim: title).font(.headline) }
                    if let text = day.text, !text.isEmpty {
                        Text(verbatim: text).font(.body).foregroundStyle(.secondary)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityElement(children: .combine)
            }
        }
    }

    // MARK: Departures

    private var departures: some View {
        block("booking.departures.title") {
            let all = model.departures.departures
            let shown = allDepartures ? all : Array(all.prefix(DepartureRow.firstShown))
            VStack(spacing: Theme.Space.s) {
                ForEach(shown) { departure in
                    DepartureRow(
                        departure: departure,
                        readOnly: model.isOfflineCopy,
                        busy: model.waitlistBusy.contains(departure.id),
                        book: { startBooking(departureID: departure.id) },
                        waitlist: {
                            gate.require {
                                Task { notice = await model.toggleWaitlist(departure) }
                            }
                        }
                    )
                }
            }
            if all.contains(where: \.waiting) {
                Text(verbatim: ToursText.string("booking.departures.waitlistOn")).font(.footnote).foregroundStyle(.secondary)
            }
            if all.count > DepartureRow.firstShown {
                Button {
                    withAnimation { allDepartures.toggle() }
                } label: {
                    Text(verbatim: allDepartures
                        ? ToursText.string("booking.departures.less")
                        : ToursText.string("booking.departures.more", ["count": String(all.count)]))
                        .font(.subheadline.weight(.semibold))
                        .frame(minHeight: 44)
                }
            }
        }
    }

    // MARK: The organizer

    @ViewBuilder
    private func organizer(_ content: SavedTourContent) -> some View {
        if let name = content.organizerName, !name.isEmpty {
            block("tourPage.organizer") {
                GlassCard {
                    VStack(alignment: .leading, spacing: Theme.Space.m) {
                        HStack(spacing: Theme.Space.m) {
                            TourPhoto(url: ToursImage.url(model.page?.organizer?.logo_url, width: 160))
                                .frame(width: 52, height: 52)
                                .clipShape(Circle())
                            VStack(alignment: .leading, spacing: 4) {
                                Text(verbatim: name).font(.headline)
                                if let organizer = model.page?.organizer, organizer.total_reviews > 0 {
                                    TourRatingLabel(rating: organizer.average_rating, reviews: organizer.total_reviews)
                                }
                            }
                        }
                        if let digits = content.organizerWhatsApp, !digits.isEmpty {
                            Button { writeToOrganizer(digits: digits, content: content) } label: {
                                Label {
                                    Text(verbatim: ToursText.string("tourPage.whatsapp"))
                                } icon: {
                                    Image(systemName: "message")
                                }
                            }
                            .capsuleButton(.secondary)
                        }
                        if !model.isOfflineCopy, let slug = model.page?.organizer?.slug, !slug.isEmpty {
                            Button {
                                navigator.open(.web(path: "/organizers/\(slug)"))
                            } label: {
                                Text(verbatim: ToursText.string("tourPage.organizerLink"))
                                    .font(.subheadline.weight(.semibold))
                                    .frame(minHeight: 44)
                            }
                        }
                    }
                }
            }
        }
    }

    /// «Написать в WhatsApp», with the site's ready message about this tour.
    private func writeToOrganizer(digits: String, content: SavedTourContent) {
        let message = ToursText.string(
            "tourPage.whatsappMessage", ["title": content.title, "url": model.shareURL.absoluteString]
        )
        var parts = URLComponents(string: "https://wa.me/\(digits.filter(\.isNumber))")
        parts?.queryItems = [URLQueryItem(name: "text", value: message)]
        guard let url = parts?.url else { return }
        if !model.isOfflineCopy {
            let id = content.id
            Task { _ = try? await rpc(TrackTour(p_tour_id: id, p_kind: "whatsapp")) }
        }
        openURL(url)
    }

    // MARK: The price and «Оставить заявку»

    private func bookingBar(_ content: SavedTourContent) -> some View {
        HStack(spacing: Theme.Space.m) {
            VStack(alignment: .leading, spacing: 2) {
                Text(verbatim: ToursFormat.price(content.priceSom)).font(.title3.weight(.bold))
                if let approx = ToursRates.shared.approx(content.priceSom) {
                    Text(verbatim: approx).font(.caption).foregroundStyle(.secondary)
                } else if content.priceSom > 0 {
                    Text(verbatim: ToursText.string("booking.perPerson")).font(.caption).foregroundStyle(.secondary)
                }
            }
            .accessibilityElement(children: .combine)
            Spacer(minLength: Theme.Space.s)
            Button { startBooking(departureID: nil) } label: { Text(verbatim: ToursText.string("booking.cta")) }
                .capsuleButton(.primary, fullWidth: false)
        }
        .padding(.horizontal, Theme.Space.l)
        .padding(.vertical, Theme.Space.m)
        .background(.bar)
    }

    private func startBooking(departureID: String?) {
        gate.require("auth.reason.booking") { booking = BookingStart(departureID: departureID) }
    }
}

// MARK: - Pieces

/// The photos of a tour, swiped sideways.
struct TourGallery: View {
    let photos: [URL]
    /// The card's picture, under the first photo until that one loads.
    var cover: URL?
    @State private var index = 0

    var body: some View {
        Group {
            if photos.isEmpty {
                TourPhoto(url: cover)
            } else {
                TabView(selection: $index) {
                    ForEach(Array(photos.enumerated()), id: \.offset) { offset, url in
                        TourPhoto(url: url, under: offset == 0 ? cover : nil).tag(offset)
                    }
                }
                .tabViewStyle(.page(indexDisplayMode: photos.count > 1 ? .automatic : .never))
            }
        }
        .frame(height: 300)
        .frame(maxWidth: .infinity)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(verbatim: ToursText.string(
            "app.gallery.photo", ["n": String(min(index + 1, max(1, photos.count))), "count": String(photos.count)]
        )))
        .accessibilityAdjustableAction { direction in
            switch direction {
            case .increment: index = min(index + 1, max(0, photos.count - 1))
            case .decrement: index = max(index - 1, 0)
            @unknown default: break
            }
        }
    }
}

/// «Длительность», «Группа», «Сложность», «Возраст», «Старт», «Финиш», «Формат».
struct TourFacts: View {
    let content: SavedTourContent

    /// The rows that have something to say: (key of the name, the value).
    static func rows(_ content: SavedTourContent) -> [(key: String, value: String)] {
        var rows: [(String, String)] = []
        if let hours = content.durationHours, hours > 0 {
            rows.append(("tourPage.facts.duration", ToursFormat.duration(hours: hours)))
        }
        if let max = content.maxParticipants, max > 0 {
            if let min = content.minParticipants, min > 1, min < max {
                rows.append(("tourPage.facts.group", ToursText.string(
                    "tourPage.facts.groupRange", ["min": String(min), "max": String(max)]
                )))
            } else {
                rows.append(("tourPage.facts.group", ToursText.string("tourPage.facts.groupMax", ["max": String(max)])))
            }
        }
        rows.append(("tourPage.facts.difficulty", ToursText.string("tourPage.difficulty.\(content.difficulty)")))
        if let age = content.minAge, age > 0 {
            rows.append(("tourPage.facts.age", ToursText.string("tourPage.facts.ageFrom", ["age": String(age)])))
        }
        if let start = content.startPoint, !start.isEmpty { rows.append(("tourPage.facts.start", start)) }
        if let end = content.endPoint, !end.isEmpty { rows.append(("tourPage.facts.end", end)) }
        rows.append((
            "tourPage.facts.format", ToursText.string(content.format == "individual" ? "catalog.individual" : "catalog.group")
        ))
        return rows.map { (key: $0.0, value: $0.1) }
    }

    var body: some View {
        let rows = Self.rows(content)
        GlassCard(padding: 0) {
            VStack(spacing: 0) {
                ForEach(Array(rows.enumerated()), id: \.offset) { offset, row in
                    if offset > 0 { Divider() }
                    HStack(alignment: .firstTextBaseline, spacing: Theme.Space.m) {
                        Text(verbatim: ToursText.string(row.key)).foregroundStyle(.secondary)
                        Spacer(minLength: Theme.Space.s)
                        Text(verbatim: row.value).multilineTextAlignment(.trailing)
                    }
                    .font(.subheadline)
                    .frame(minHeight: 44)
                    .accessibilityElement(children: .combine)
                }
            }
            .padding(.horizontal, Theme.Space.l)
        }
    }
}

/// One departure: its date, its seats, and «Оставить заявку» or the waitlist.
struct DepartureRow: View {
    /// Departures shown before «Все даты».
    static let firstShown = 4
    /// From this many seats down the number is highlighted.
    static let fewSeats = 3

    let departure: TourDeparture
    var readOnly = false
    var busy = false
    let book: () -> Void
    let waitlist: () -> Void

    /// «осталось 3 места», «Мест нет», «Запись закрыта».
    static func seatsText(_ departure: TourDeparture) -> String {
        if departure.isOpen {
            return ToursText.string(
                "booking.departures.seatsLeft", ["seats": ToursFormat.count(departure.seats_left, .seat)]
            )
        }
        return ToursText.string(departure.isFull ? "booking.departures.full" : "booking.departures.closed")
    }

    var body: some View {
        HStack(spacing: Theme.Space.m) {
            VStack(alignment: .leading, spacing: 2) {
                Text(verbatim: ToursFormat.departureDate(departure.starts_on)).font(.body.weight(.semibold))
                Text(verbatim: Self.seatsText(departure))
                    .font(.footnote)
                    .foregroundStyle(
                        departure.isOpen && departure.seats_left <= Self.fewSeats ? Color.orange : Color.secondary
                    )
            }
            .accessibilityElement(children: .combine)
            Spacer(minLength: Theme.Space.s)
            if readOnly {
                EmptyView()
            } else if departure.isOpen {
                Button(action: book) { Text(verbatim: ToursText.string("booking.cta")) }
                    .capsuleButton(.secondary, fullWidth: false)
            } else if departure.isFull {
                Button(action: waitlist) {
                    if busy {
                        ProgressView()
                    } else {
                        Text(verbatim: ToursText.string(
                            departure.waiting ? "booking.departures.waiting" : "booking.departures.waitlist"
                        ))
                        .font(.footnote.weight(.semibold))
                        .multilineTextAlignment(.trailing)
                    }
                }
                .frame(minHeight: 44)
                .disabled(busy)
            }
        }
        .padding(Theme.Space.m)
        .background(Theme.surface, in: RoundedRectangle(cornerRadius: Theme.Radius.control, style: .continuous))
    }
}

/// «Отзывы»: the tour's published reviews, each in its own language.
struct TourReviewsBlock: View {
    let reviews: [TourReview]
    /// Reviews shown before «Показать все».
    static let firstShown = 3
    @Environment(SignInGate.self) private var gate
    @State private var all = false
    @State private var reported: TourReview?

    var body: some View {
        VStack(alignment: .leading, spacing: Theme.Space.m) {
            Text(verbatim: ToursText.string("reviews.sectionTitle"))
                .font(.title3.weight(.semibold))
                .accessibilityAddTraits(.isHeader)
            if reviews.isEmpty {
                Text(verbatim: ToursText.string("reviews.sectionEmpty")).font(.callout).foregroundStyle(.secondary)
            }
            ForEach(all ? reviews : Array(reviews.prefix(Self.firstShown))) { review in
                VStack(alignment: .leading, spacing: 6) {
                    HStack(alignment: .firstTextBaseline) {
                        Text(verbatim: review.author_name.flatMap { $0.isEmpty ? nil : $0 } ?? ToursText.string("reviews.anonymous"))
                            .font(.subheadline.weight(.semibold))
                        Spacer(minLength: Theme.Space.s)
                        Text(verbatim: ToursFormat.longDate(timestamp: review.created_at))
                            .font(.caption)
                            .foregroundStyle(.secondary)
                        Menu {
                            Button { gate.require { reported = review } } label: {
                                Label { Text(verbatim: ReviewText.string("report")) } icon: { Image(systemName: "flag") }
                            }
                        } label: {
                            Image(systemName: "ellipsis")
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(.secondary)
                                .frame(width: 44, height: 44)
                                .contentShape(Rectangle())
                        }
                        // The dots are small, the place to tap is not: it takes
                        // the card's own margin instead of widening the row.
                        .padding(-Theme.Space.m)
                        .padding(.leading, Theme.Space.s)
                        .accessibilityLabel(Text(verbatim: ReviewText.string("report.menu")))
                    }
                    HStack(spacing: 2) {
                        ForEach(1...5, id: \.self) { star in
                            Image(systemName: star <= review.rating ? "star.fill" : "star")
                                .font(.caption)
                                .foregroundStyle(.orange)
                        }
                    }
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel(Text(verbatim: ToursText.string("app.review.stars", ["n": String(review.rating)])))
                    if let text = review.text, !text.isEmpty { Text(verbatim: text).font(.body) }
                    if let language = review.language, language != ToursFormat.language, ["ru", "en", "ky"].contains(language) {
                        Text(verbatim: ToursText.string("reviews.inLanguage", ["lang": ToursText.string("langNames.\(language)")]))
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                    if let reply = review.organizer_reply, !reply.isEmpty {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(verbatim: ToursText.string("reviews.reply")).font(.caption.weight(.semibold))
                            Text(verbatim: reply).font(.callout)
                        }
                        .padding(Theme.Space.m)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(Color(.secondarySystemFill), in: RoundedRectangle(cornerRadius: Theme.Radius.control))
                    }
                }
                .padding(Theme.Space.m)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Theme.surface, in: RoundedRectangle(cornerRadius: Theme.Radius.control, style: .continuous))
            }
            if reviews.count > Self.firstShown, !all {
                Button { withAnimation { all = true } } label: {
                    Text(verbatim: ToursText.string("app.reviews.all", ["count": String(reviews.count)]))
                        .font(.subheadline.weight(.semibold))
                        .frame(minHeight: 44)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .sheet(item: $reported) { ReviewReportSheet(reviewID: $0.id) }
    }
}

extension ToursSamples {
    static let content = SavedTourContent(
        id: "1", slug: "ala-archa", language: "ru", title: "Ала-Арча: ледник Ак-Сай",
        summary: "Однодневный поход к леднику с видом на пик Корона.",
        text: "Выезжаем из Бишкека рано утром, к обеду поднимаемся к хижине Рацека.",
        regionName: "Чуйская область", places: ["Ала-Арча"], durationHours: 9, difficulty: "medium", format: "group",
        priceSom: 2500, minParticipants: 2, maxParticipants: 12, minAge: 12, startPoint: "Бишкек", endPoint: "Бишкек",
        days: [.init(number: 1, title: "Подъём к хижине Рацека", text: "Набор высоты 1 200 м.")],
        included: ["Трансфер", "Гид"], notIncluded: ["Обед"], whatToBring: ["Треккинговые ботинки", "Вода 1,5 л"],
        requirements: "Опыт походов не нужен.", organizerName: "Ала-Тоо Трек", organizerWhatsApp: "996555123456",
        departures: [], allowsCustomDate: true
    )
    static let departures = TourDepartures(allow_custom_date: true, departures: [
        TourDeparture(id: "d1", starts_on: "2027-07-12", seats_left: 3),
        TourDeparture(id: "d2", starts_on: "2027-07-19", seats_left: 0, status: "full"),
    ])
    static let reviews = [
        TourReview(id: "r1", rating: 5, text: "Отличный гид и маршрут.", author_name: "Айгуль", created_at: "2026-10-05T08:12:44+00:00"),
    ]
}

#Preview("Tour") {
    NavigationStack {
        TourPageScreen(model: TourPageModel(
            content: ToursSamples.content, departures: ToursSamples.departures, reviews: ToursSamples.reviews
        ))
    }
    .environment(Navigator())
    .environment(SessionStore.shared)
    .environment(SignInGate.shared)
}

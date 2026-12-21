import SwiftUI
import UIKit

/// A photo that fills the frame it is given: from the network, or a file kept
/// on the phone (a saved tour).
struct TourPhoto: View {
    let url: URL?
    /// A picture that is already loaded, shown until this one is.
    var under: URL?

    var body: some View {
        Color(.secondarySystemFill)
            .overlay { picture }
            .clipped()
            .accessibilityHidden(true)
    }

    @ViewBuilder private var picture: some View {
        if let url, url.isFileURL {
            if let image = UIImage(contentsOfFile: url.path) {
                Image(uiImage: image).resizable().scaledToFill()
            } else {
                placeholder
            }
        } else if let url {
            RemotePhoto(url: url, under: under) { placeholder }
        } else {
            placeholder
        }
    }

    private var placeholder: some View {
        Image(systemName: "mountain.2")
            .font(.system(size: 34, weight: .light))
            .foregroundStyle(.tertiary)
    }
}

/// Photos already on the screen once, kept in memory: a card's picture is there
/// from the first frame of the page it opens (AsyncImage would load it again).
@MainActor
enum PhotoMemory {
    private static let cache: NSCache<NSURL, UIImage> = {
        let cache = NSCache<NSURL, UIImage>()
        cache.totalCostLimit = 96 * 1024 * 1024
        return cache
    }()

    static func image(_ url: URL?) -> UIImage? { url.flatMap { cache.object(forKey: $0 as NSURL) } }

    static func keep(_ image: UIImage, for url: URL) {
        let pixels = image.size.width * image.size.height * image.scale * image.scale
        cache.setObject(image, forKey: url as NSURL, cost: Int(pixels * 4))
    }

    /// The photo, from memory or the network; nil when it is not a picture.
    static func load(_ url: URL) async throws -> UIImage? {
        if let ready = image(url) { return ready }
        let (data, _) = try await URLSession.shared.data(from: url)
        // Decoded away from the screen's thread, so a scroll does not stutter.
        guard let image = await UIImage(data: data)?.byPreparingForDisplay() else { return nil }
        keep(image, for: url)
        return image
    }
}

/// A photo from the network, through PhotoMemory.
private struct RemotePhoto<Placeholder: View>: View {
    let url: URL
    let under: URL?
    @ViewBuilder let placeholder: Placeholder

    @State private var loaded: (url: URL, image: UIImage)?
    @State private var failed: URL?

    private var image: UIImage? {
        if let loaded, loaded.url == url { return loaded.image }
        return PhotoMemory.image(url) ?? (failed == url ? nil : PhotoMemory.image(under))
    }

    var body: some View {
        Group {
            if let image {
                Image(uiImage: image).resizable().scaledToFill()
            } else if failed == url {
                placeholder
            } else {
                ProgressView()
            }
        }
        .task(id: url) {
            do {
                if let image = try await PhotoMemory.load(url) { loaded = (url, image) } else { failed = url }
            } catch {
                // Scrolled away: it loads when it is back.
                if !Task.isCancelled { failed = url }
            }
        }
    }
}

/// A choice in a row of choices: a tour type, a region, a duration.
struct ToursChip: View {
    let title: String
    var count: Int?
    let isOn: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 6) {
                Text(verbatim: title).font(.subheadline.weight(.medium))
                if let count {
                    Text(verbatim: ToursFormat.number(count))
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(isOn ? Theme.onAccent.opacity(0.85) : Color.secondary)
                }
            }
            .padding(.horizontal, 14)
            .frame(minHeight: 44)
            .foregroundStyle(isOn ? Theme.onAccent : Color.primary)
            .background(isOn ? Color.accentColor : Color(.secondarySystemFill), in: Capsule())
            .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(isOn ? .isSelected : [])
    }
}

/// «Сохранить»: keeps the tour on the phone, or takes the copy away.
struct SaveTourButton: View {
    let tourID: String
    let slug: String
    var page: TourPageData?
    var departures: TourDepartures?
    /// On a photo: a round glass button. In a toolbar: the bare icon.
    var onPhoto = true

    @State private var failed = false
    /// Counts the saves made here, to burst once each (Motion.swift).
    @State private var saves = 0
    private var store: SavedToursStore { SavedToursStore.shared }

    var body: some View {
        let saved = store.isSaved(tourID)
        Button {
            Task {
                let done = await store.toggle(tourID: tourID, slug: slug, page: page, departures: departures)
                failed = !done
                if done, store.isSaved(tourID) { saves += 1 }
            }
        } label: {
            Group {
                if store.busy.contains(tourID) {
                    ProgressView()
                } else {
                    Image(systemName: saved ? "bookmark.fill" : "bookmark")
                        .font(.body.weight(.semibold))
                        .foregroundStyle(saved ? Color.accentColor : Color.primary)
                        .contentTransition(.symbolEffect(.replace))
                        .symbolEffect(.bounce, value: saves)
                }
            }
            .frame(width: 44, height: 44)
            .modifier(PhotoButtonBackground(on: onPhoto))
            .contentShape(Circle())
        }
        .buttonStyle(.plain)
        .overlay { Burst(trigger: saves) }
        .sensoryFeedback(.success, trigger: saves)
        .accessibilityLabel(Text(verbatim: ToursText.string(saved ? "app.save.remove" : "app.save.add")))
        .accessibilityHint(Text(verbatim: ToursText.string("app.save.hint")))
        .alert(ToursText.string("app.save.failed"), isPresented: $failed) {
            Button(ToursText.string("app.ok"), role: .cancel) {}
        }
    }
}

private struct PhotoButtonBackground: ViewModifier {
    let on: Bool

    func body(content: Content) -> some View {
        if on { content.glass(in: Circle(), interactive: true) } else { content }
    }
}

/// «★ 4,8 (12)», or «Новый» while a tour has no reviews.
struct TourRatingLabel: View {
    let rating: Double
    let reviews: Int

    var body: some View {
        if reviews > 0 {
            HStack(spacing: 3) {
                Image(systemName: "star.fill").foregroundStyle(.orange).accessibilityHidden(true)
                Text(verbatim: "\(ToursFormat.rating(rating)) (\(ToursFormat.number(reviews)))")
            }
            .font(.footnote.weight(.medium))
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(Text(verbatim: ToursText.string(
                "app.rating.label", ["rating": ToursFormat.rating(rating), "count": ToursFormat.number(reviews)]
            )))
        } else {
            StatusPill(text: ToursText.string("catalog.newTour"), tone: .accent)
        }
    }
}

/// A tour in the catalogue: the cover, the title, where and how long, the
/// price and «Сохранить».
struct TourCardView: View {
    let tour: CatalogTour
    let open: () -> Void

    private var rates: ToursRates { ToursRates.shared }

    /// «Иссык-Куль · 3 дня · Групповой».
    static func facts(of tour: CatalogTour) -> String {
        var parts: [String] = []
        if let region = tour.region_name, !region.isEmpty { parts.append(region) }
        if let hours = tour.duration_hours, hours > 0 { parts.append(ToursFormat.duration(hours: hours)) }
        parts.append(ToursText.string(tour.isIndividual ? "catalog.individual" : "catalog.group"))
        return parts.joined(separator: " · ")
    }

    var body: some View {
        ZStack(alignment: .topTrailing) {
            Button(action: open) { card }
                .buttonStyle(.plain)
                .accessibilityElement(children: .combine)
                .accessibilityAddTraits(.isButton)
                .tourZoomSource(tour)
            SaveTourButton(tourID: tour.id, slug: tour.slug).padding(Theme.Space.s)
        }
    }

    private var card: some View {
        VStack(alignment: .leading, spacing: 0) {
            TourPhoto(url: TourHandoff.photo(of: tour))
                .frame(height: 190)
                .frame(maxWidth: .infinity)
                .overlay(alignment: .topLeading) {
                    if tour.is_promoted {
                        Text(verbatim: ToursText.string("catalog.promoted"))
                            .font(.caption.weight(.semibold))
                            .padding(.horizontal, 10)
                            .padding(.vertical, 5)
                            .background(.regularMaterial, in: Capsule())
                            .padding(Theme.Space.m)
                    }
                }
            VStack(alignment: .leading, spacing: 6) {
                Text(verbatim: tour.title)
                    .font(.headline)
                    .multilineTextAlignment(.leading)
                    .lineLimit(3)
                Text(verbatim: Self.facts(of: tour))
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.leading)
                HStack(alignment: .firstTextBaseline) {
                    VStack(alignment: .leading, spacing: 2) {
                        HStack(alignment: .firstTextBaseline, spacing: 4) {
                            Text(verbatim: ToursFormat.price(tour.price_kgs)).font(.body.weight(.semibold))
                            if tour.price_kgs > 0 {
                                Text(verbatim: ToursText.string("catalog.perPersonShort"))
                                    .font(.footnote)
                                    .foregroundStyle(.secondary)
                            }
                        }
                        if let approx = rates.approx(tour.price_kgs) {
                            Text(verbatim: approx).font(.footnote).foregroundStyle(.secondary)
                        }
                    }
                    Spacer(minLength: Theme.Space.s)
                    TourRatingLabel(rating: tour.average_rating, reviews: tour.total_reviews)
                }
                .padding(.top, 2)
            }
            .padding(Theme.Space.l)
        }
        .background(Theme.surface)
        .clipShape(RoundedRectangle(cornerRadius: Theme.Radius.card, style: .continuous))
        .shadow(color: .black.opacity(0.07), radius: 12, y: 4)
        .contentShape(RoundedRectangle(cornerRadius: Theme.Radius.card, style: .continuous))
    }
}

/// Sample data for previews.
enum ToursSamples {
    static let cards: [CatalogTour] = [
        CatalogTour(
            id: "1", slug: "ala-archa", title: "Ала-Арча: ледник Ак-Сай", region_name: "Чуйская область",
            duration_hours: 9, price_kgs: 2500, average_rating: 4.8, total_reviews: 12, is_promoted: true,
            published_at: "2026-10-02", region_ids: ["chuy"], category_ids: ["hike"]
        ),
        CatalogTour(
            id: "2", slug: "son-kul", title: "Конный поход на Сон-Куль", region_name: "Нарынская область",
            duration_hours: 72, price_kgs: 18500, published_at: "2026-10-01", region_ids: ["naryn"], category_ids: ["horse"]
        ),
        CatalogTour(
            id: "3", slug: "issyk-kul", title: "Южный берег Иссык-Куля", region_name: "Иссык-Кульская область",
            duration_hours: 48, format: "individual", price_kgs: 0, average_rating: 4.5, total_reviews: 3,
            published_at: "2026-09-20", region_ids: ["issyk"], category_ids: ["hike"]
        ),
    ]
    static let categories = [CatalogRef(id: "hike", name: "Походы"), CatalogRef(id: "horse", name: "Конные туры")]
    static let regions = [
        CatalogRef(id: "chuy", name: "Чуйская область"), CatalogRef(id: "naryn", name: "Нарынская область"),
        CatalogRef(id: "issyk", name: "Иссык-Кульская область"),
    ]
}

#Preview("Card") {
    ScrollView {
        VStack(spacing: Theme.Space.l) {
            ForEach(ToursSamples.cards) { TourCardView(tour: $0) {} }
        }
        .padding()
    }
    .background(Theme.background)
}

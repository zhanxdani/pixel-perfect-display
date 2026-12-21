import SwiftUI

// A card opens into its tour (docs/ios-tour-map.md): the card grows into the
// page and the page shrinks back into it. iOS 18 and later draw it (the zoom
// transition); iOS 17, and a phone that asks for less motion, push the page
// the usual way.

/// What the card already knows about the tour being opened: the page shows it
/// at once, while the rest loads.
@MainActor
enum TourHandoff {
    private static var card: CatalogTour?

    static func open(_ tour: CatalogTour, _ navigator: Navigator) {
        card = tour
        navigator.open(.tour(slug: tour.slug))
        // Any later way to this tour — a link, a chat — is not from the card.
        Task {
            try? await Task.sleep(for: .seconds(1))
            if card?.id == tour.id { card = nil }
        }
    }

    static func card(slug: String) -> CatalogTour? { card?.slug == slug ? card : nil }

    /// The picture of a card: the page starts from the same one, already loaded.
    static func photo(of tour: CatalogTour) -> URL? { ToursImage.url(tour.cover, width: 800) }
}

private struct TourZoomKey: EnvironmentKey {
    static let defaultValue: Namespace.ID? = nil
}

extension EnvironmentValues {
    /// Joins the cards with the pages they open; RootView sets it.
    var tourZoom: Namespace.ID? {
        get { self[TourZoomKey.self] }
        set { self[TourZoomKey.self] = newValue }
    }
}

extension View {
    /// The card a tour's page grows out of.
    func tourZoomSource(_ tour: CatalogTour) -> some View { modifier(TourZoomSource(slug: tour.slug)) }

    /// The page: grows out of the card, when a card opened it.
    func tourZoomPage(slug: String, fromCard: Bool) -> some View { modifier(TourZoomPage(slug: slug, fromCard: fromCard)) }

    /// The photo at the top of a page: it moves slower than the page over it
    /// and stretches when the page is pulled down.
    func parallaxHeader(reduceMotion: Bool) -> some View {
        visualEffect { content, frame in
            let y = reduceMotion ? 0 : frame.frame(in: .scrollView(axis: .vertical)).minY
            let height = max(1, frame.size.height)
            return content
                .scaleEffect(1 + max(0, y) / height, anchor: .bottom)
                .offset(y: y < 0 ? -y * 0.45 : 0)
        }
    }
}

private struct TourZoomSource: ViewModifier {
    let slug: String
    @Environment(\.tourZoom) private var namespace

    func body(content: Content) -> some View {
        if #available(iOS 18.0, *), let namespace {
            content.matchedTransitionSource(id: slug, in: namespace) {
                $0.clipShape(RoundedRectangle(cornerRadius: Theme.Radius.card, style: .continuous))
            }
        } else {
            content
        }
    }
}

private struct TourZoomPage: ViewModifier {
    let slug: String
    let fromCard: Bool
    @Environment(\.tourZoom) private var namespace
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func body(content: Content) -> some View {
        if #available(iOS 18.0, *), let namespace, fromCard, !reduceMotion {
            content.navigationTransition(.zoom(sourceID: slug, in: namespace))
        } else {
            content
        }
    }
}

import SwiftUI

/// «Сохранённые туры»: the tours kept on this phone. They open without a
/// network: the tour's page shows the saved copy when it cannot load.
struct SavedToursScreen: View {
    @Environment(Navigator.self) private var navigator
    @State private var tours: [SavedTourSnapshot] = []

    var body: some View {
        Group {
            if tours.isEmpty {
                EmptyState(
                    title: "app.saved.empty.title", message: "app.saved.empty.text", symbol: "bookmark",
                    table: ToursText.table
                )
            } else {
                ScrollView {
                    LazyVStack(spacing: Theme.Space.m) {
                        ForEach(tours) { tour in
                            ZStack(alignment: .topTrailing) {
                                Button { navigator.open(.tour(slug: tour.content.slug)) } label: { row(tour) }
                                    .buttonStyle(.plain)
                                SaveTourButton(tourID: tour.content.id, slug: tour.content.slug, onPhoto: false)
                            }
                        }
                    }
                    .padding(Theme.Space.l)
                }
            }
        }
        .background(Theme.background.ignoresSafeArea())
        .navigationTitle(Text(verbatim: ToursText.string("app.saved.title")))
        .navigationBarTitleDisplayMode(.inline)
        .onAppear { tours = SavedTours.all() }
        .onReceive(NotificationCenter.default.publisher(for: SavedTours.didChange)) { _ in tours = SavedTours.all() }
    }

    private func row(_ tour: SavedTourSnapshot) -> some View {
        HStack(alignment: .top, spacing: Theme.Space.m) {
            TourPhoto(url: tour.photos.first)
                .frame(width: 88, height: 88)
                .clipShape(RoundedRectangle(cornerRadius: Theme.Radius.control, style: .continuous))
            VStack(alignment: .leading, spacing: 6) {
                Text(verbatim: tour.content.title)
                    .font(.headline)
                    .multilineTextAlignment(.leading)
                    .lineLimit(3)
                    .padding(.trailing, 44)
                Text(verbatim: Self.facts(tour.content)).font(.subheadline).foregroundStyle(.secondary)
                Text(verbatim: ToursFormat.price(tour.content.priceSom)).font(.subheadline.weight(.semibold))
            }
            Spacer(minLength: 0)
        }
        .padding(Theme.Space.m)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color(.systemBackground), in: RoundedRectangle(cornerRadius: Theme.Radius.card, style: .continuous))
        .contentShape(RoundedRectangle(cornerRadius: Theme.Radius.card, style: .continuous))
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isButton)
    }

    /// «Чуйская область · 9 часов».
    static func facts(_ content: SavedTourContent) -> String {
        [content.regionName, content.durationHours.flatMap { $0 > 0 ? ToursFormat.duration(hours: $0) : nil }]
            .compactMap { $0 }
            .filter { !$0.isEmpty }
            .joined(separator: " · ")
    }
}

import SwiftUI

/// «Фильтры»: where, how long, the price, the format and the reviews, and the
/// order of the list. Every choice narrows the list at once; the counts next
/// to the regions take the other filters into account, as on the site.
struct CatalogFiltersSheet: View {
    let model: CatalogModel
    @Environment(\.dismiss) private var dismiss

    private let columns = [GridItem(.adaptive(minimum: 150), spacing: Theme.Space.s, alignment: .leading)]

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: Theme.Space.xl) {
                    section("catalog.sort") {
                        Picker(ToursText.string("catalog.sort"), selection: binding(\.sort)) {
                            ForEach(CatalogSort.allCases) { sort in
                                Text(verbatim: ToursText.string(sort.titleKey)).tag(sort)
                            }
                        }
                        .pickerStyle(.menu)
                        .frame(minHeight: 44)
                    }
                    if !model.regionChoices.isEmpty {
                        section("catalog.where") {
                            LazyVGrid(columns: columns, alignment: .leading, spacing: Theme.Space.s) {
                                ForEach(model.regionChoices) { region in
                                    ToursChip(
                                        title: region.name(in: model.language),
                                        count: model.facets.byRegion[region.id] ?? 0,
                                        isOn: model.search.regions.contains(region.id)
                                    ) {
                                        model.update { $0.toggle(region: region.id) }
                                    }
                                }
                            }
                        }
                    }
                    section("catalog.duration") {
                        LazyVGrid(columns: columns, alignment: .leading, spacing: Theme.Space.s) {
                            ForEach(CatalogDuration.allCases) { choice in
                                ToursChip(
                                    title: ToursText.string("catalog.durations.\(choice.rawValue)"),
                                    isOn: model.search.duration == choice
                                ) {
                                    model.update { $0.duration = $0.duration == choice ? nil : choice }
                                }
                            }
                        }
                    }
                    section("catalog.price") {
                        HStack(spacing: Theme.Space.m) {
                            priceField("catalog.priceFrom", value: binding(\.priceMin))
                            priceField("catalog.priceTo", value: binding(\.priceMax))
                        }
                    }
                    section("catalog.formatAndReviews") {
                        LazyVGrid(columns: columns, alignment: .leading, spacing: Theme.Space.s) {
                            ForEach(["group", "individual"], id: \.self) { format in
                                ToursChip(
                                    title: ToursText.string("catalog.\(format)"),
                                    isOn: model.search.format == format
                                ) {
                                    model.update { $0.format = $0.format == format ? nil : format }
                                }
                            }
                            ToursChip(title: ToursText.string("catalog.rating45"), isOn: model.search.minRating != nil) {
                                model.update { $0.minRating = $0.minRating == nil ? 4.5 : nil }
                            }
                            ToursChip(title: ToursText.string("catalog.withReviews"), isOn: model.search.minReviews != nil) {
                                model.update { $0.minReviews = $0.minReviews == nil ? 1 : nil }
                            }
                        }
                    }
                }
                .padding(Theme.Space.l)
            }
            .background(Theme.background.ignoresSafeArea())
            .navigationTitle(Text(verbatim: ToursText.string("catalog.filters")))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button(ToursText.string("catalog.resetAll")) { model.update { $0.clearFilters() } }
                        .disabled(model.search.filterCount == 0)
                }
                ToolbarItem(placement: .topBarTrailing) {
                    Button(ToursText.string("catalog.close")) { dismiss() }
                }
            }
            .safeAreaInset(edge: .bottom) {
                let count = model.found.count
                Button { dismiss() } label: {
                    Text(verbatim: count == 0
                        ? ToursText.string("catalog.nothingFound")
                        : ToursText.string("catalog.showTours", ["tours": ToursFormat.count(count, .tour)]))
                }
                .capsuleButton(.primary)
                .padding(.horizontal, Theme.Space.l)
                .padding(.vertical, Theme.Space.s)
                .background(.bar)
            }
        }
        .presentationDetents([.large])
    }

    private func binding<Value>(_ path: WritableKeyPath<CatalogSearch, Value>) -> Binding<Value> {
        Binding(get: { model.search[keyPath: path] }, set: { value in model.update { $0[keyPath: path] = value } })
    }

    private func section<Content: View>(_ key: String, @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: Theme.Space.m) {
            Text(verbatim: ToursText.string(key)).font(.headline).accessibilityAddTraits(.isHeader)
            content()
        }
    }

    private func priceField(_ key: String, value: Binding<Int?>) -> some View {
        TextField(ToursText.string(key), value: value, format: .number.grouping(.never))
            .keyboardType(.numberPad)
            .textFieldStyle(.roundedBorder)
            .frame(minHeight: 44)
            .accessibilityLabel(Text(verbatim: ToursText.string(key)))
    }
}

#Preview("Filters") {
    CatalogFiltersSheet(model: CatalogModel(tours: ToursSamples.cards, categories: ToursSamples.categories, regions: ToursSamples.regions))
}

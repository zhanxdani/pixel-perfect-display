import SwiftUI

/// «Какой вы путешественник?» (docs/ios-quiz.md): the site's five questions as
/// cards, and at the end the kind of traveller with tours for them and a
/// picture for a story. A phone that knows the answer opens on the result.
struct QuizScreen: View {
    @Environment(Navigator.self) private var navigator
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.accessibilityVoiceOverEnabled) private var voiceOver
    @Environment(\.dynamicTypeSize) private var textSize
    @AccessibilityFocusState private var isOnQuestion: Bool

    @State private var phase: Phase
    @State private var game = QuizGame()
    @State private var catalog = CatalogModel()
    @State private var celebrations = 0

    private enum Phase: Equatable {
        case intro, asking
        case result(Traveller)
    }

    init() {
        _phase = State(initialValue: QuizMemory.shared.traveller.map(Phase.result) ?? .intro)
    }

    var body: some View {
        ZStack {
            switch phase {
            case .intro:
                QuizIntro { begin() }.transition(.opacity)
            case .asking:
                asking.transition(.opacity)
            case .result(let kind):
                QuizResult(kind: kind, catalog: catalog) { begin() }.transition(.opacity)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Theme.background.ignoresSafeArea())
        .overlay {
            Confetti(trigger: celebrations, colors: [Color("AccentColor"), Color(red: 0.88, green: 0.65, blue: 0.15), .white, .orange])
        }
        .sensoryFeedback(.success, trigger: celebrations)
        // The start and the result have large words of their own.
        .navigationTitle(Text(verbatim: phase == .asking ? QuizText.s("title") : ""))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if phase == .asking, game.step > 0 {
                ToolbarItem(placement: .topBarTrailing) {
                    Button { change { game.back() } } label: { Image(systemName: "arrow.uturn.backward") }
                        .accessibilityLabel(Text(verbatim: QuizText.s("back")))
                }
            }
        }
        .task { await catalog.load() }
    }

    private func change(_ action: () -> Void) {
        withAnimation(reduceMotion ? .easeInOut(duration: 0.2) : .spring(response: 0.4, dampingFraction: 0.86), action)
    }

    private func begin() {
        change {
            game = QuizGame()
            phase = .asking
        }
    }

    private func answer(_ kind: Traveller) {
        change {
            game.answer(kind)
            if let result = game.result {
                QuizMemory.shared.keep(result)
                phase = .result(result)
            }
        }
        if game.isOver { celebrations += 1 } else { isOnQuestion = true }
    }

    // MARK: - The questions

    private var isList: Bool { voiceOver || textSize.isAccessibilitySize }

    @ViewBuilder private var asking: some View {
        // After the last answer the screen still draws the fifth question once.
        let step = min(game.step, QuizRules.order.count - 1)
        if isList {
            ScrollView {
                VStack(alignment: .leading, spacing: Theme.Space.l) {
                    question(step)
                    QuizAnswerList(step: step, answer: answer)
                }
                .padding(Theme.Space.l)
            }
        } else {
            VStack(spacing: Theme.Space.l) {
                question(step)
                QuizDeck(game: game, answer: answer) { game.putAside() }
            }
            .padding(Theme.Space.l)
        }
    }

    private func question(_ step: Int) -> some View {
        VStack(spacing: Theme.Space.m) {
            HStack(spacing: 6) {
                ForEach(0..<QuizRules.order.count, id: \.self) { index in
                    Capsule().fill(index <= step ? Color.accentColor : Color(.tertiarySystemFill)).frame(height: 5)
                }
            }
            .accessibilityHidden(true)
            VStack(spacing: Theme.Space.xs) {
                Text(verbatim: QuizText.s("progress", ["n": String(step + 1)]))
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(.secondary)
                Text(verbatim: QuizText.question(step))
                    .font(.title2.weight(.bold))
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
                    .id(step)
                    .transition(.opacity)
            }
            .frame(maxWidth: .infinity)
            .accessibilityElement(children: .combine)
            .accessibilityAddTraits(.isHeader)
            .accessibilityFocused($isOnQuestion)
        }
    }
}

// MARK: - The start

/// The four lands in a fan and the ram before them.
private struct QuizIntro: View {
    let start: () -> Void

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var isOpen = false

    var body: some View {
        ScrollView {
            VStack(spacing: Theme.Space.l) {
                fan.padding(.top, Theme.Space.xl)
                Text(verbatim: QuizText.s("title"))
                    .font(.largeTitle.weight(.bold))
                    .accessibilityAddTraits(.isHeader)
                Text(verbatim: QuizText.s("intro"))
                    .font(.body)
                    .foregroundStyle(.secondary)
            }
            .multilineTextAlignment(.center)
            .frame(maxWidth: .infinity)
            .padding(Theme.Space.l)
        }
        .safeAreaInset(edge: .bottom) {
            Button(action: start) { Text(verbatim: QuizText.s("start")) }
                .capsuleButton(.primary)
                .padding(Theme.Space.l)
        }
        .onAppear {
            guard !isOpen else { return }
            withAnimation(reduceMotion ? nil : .spring(response: 0.7, dampingFraction: 0.68).delay(0.15)) { isOpen = true }
        }
    }

    private var fan: some View {
        ZStack(alignment: .bottom) {
            ForEach(Array(Traveller.allCases.enumerated()), id: \.element) { index, kind in
                let turn = isOpen ? Double(index) - 1.5 : 0
                MountainScene(moment: MountainMoment(hour: [7.2, 12, 18.6, 20.4][index]), place: kind.place, isAlive: false)
                    .frame(width: 128, height: 196)
                    .clipShape(RoundedRectangle(cornerRadius: 20, style: .continuous))
                    .overlay { RoundedRectangle(cornerRadius: 20, style: .continuous).strokeBorder(.white.opacity(0.85), lineWidth: 3) }
                    .shadow(color: .black.opacity(0.18), radius: 8, y: 4)
                    .rotationEffect(.degrees(turn * 13), anchor: UnitPoint(x: 0.5, y: 1.5))
                    .offset(y: -72)
            }
            QuizRam(size: 116).shadow(color: .black.opacity(0.2), radius: 10, y: 5)
        }
        .frame(height: 290)
        .accessibilityHidden(true)
    }
}

// MARK: - The result

private struct QuizResult: View {
    let kind: Traveller
    let catalog: CatalogModel
    let again: () -> Void

    @Environment(Navigator.self) private var navigator
    @Environment(\.dynamicTypeSize) private var textSize
    @State private var picture: (of: Traveller, file: StoryPicture)?

    private var category: CatalogRef? {
        QuizRules.category(for: kind, categories: catalog.categories, tours: catalog.tours)
    }

    /// The first of what «Подобрать тур» will show.
    private var tours: [CatalogTour] {
        guard let category else { return [] }
        var search = CatalogSearch()
        search.category = category.id
        return Array(Catalog.visible(catalog.tours, search: search, rank: nil).prefix(6))
    }

    var body: some View {
        ScrollView {
            VStack(spacing: Theme.Space.xl) {
                VStack(spacing: Theme.Space.m) {
                    hero
                    Text(verbatim: StoryText.unbroken(QuizText.s("result", ["type": kind.name])) + "\u{00A0}" + kind.emoji)
                        .font(.largeTitle.weight(.bold))
                        .accessibilityLabel(Text(verbatim: QuizText.s("result", ["type": kind.name])))
                        .accessibilityAddTraits(.isHeader)
                    Text(verbatim: QuizText.s("type.\(kind.rawValue).text")).font(.body)
                    VStack(spacing: 2) {
                        Text(verbatim: QuizText.s("places")).font(.footnote.weight(.semibold)).foregroundStyle(.secondary)
                        Text(verbatim: StoryText.unbroken(QuizText.s("type.\(kind.rawValue).places"))).font(.headline)
                    }
                    .accessibilityElement(children: .combine)
                }
                .multilineTextAlignment(.center)
                VStack(spacing: Theme.Space.m) {
                    Button { navigator.showTours(.category(category?.id)) } label: { Text(verbatim: QuizText.s("pick")) }
                        .capsuleButton(.primary)
                        // Until the kinds of tours are here the button would open all of them.
                        .disabled(catalog.phase == .loading)
                    share
                }
                if !tours.isEmpty { offers }
                Button(action: again) { Text(verbatim: QuizText.s("again")).font(.body.weight(.medium)).frame(minHeight: 44) }
            }
            .padding(Theme.Space.l)
        }
        .task(id: kind) {
            // The confetti goes first: making the picture holds the main thread.
            try? await Task.sleep(for: .milliseconds(1200))
            guard !Task.isCancelled, let file = StoryPicture.make(QuizPictureCard(kind: kind)) else { return }
            picture = (kind, file)
        }
        .task { await ToursRates.shared.load() }
    }

    private var hero: some View {
        MountainScene(moment: MountainMoment(hour: 18.4), place: kind.place)
            .frame(height: 230)
            .clipShape(RoundedRectangle(cornerRadius: Theme.Radius.card, style: .continuous))
            .padding(.bottom, 56)
            .overlay(alignment: .bottom) { QuizRam(size: 116).shadow(color: .black.opacity(0.2), radius: 8, y: 4) }
    }

    @ViewBuilder private var share: some View {
        if let picture, picture.of == kind {
            ShareLink(
                item: picture.file, message: Text(verbatim: QuizRules.shareText(kind)),
                preview: SharePreview(QuizText.s("result", ["type": kind.name]), image: Image(uiImage: picture.file.image))
            ) {
                Text(verbatim: QuizText.s("share"))
            }
            .capsuleButton(.secondary)
        } else {
            Button {} label: { Text(verbatim: QuizText.s("share")) }
                .capsuleButton(.secondary)
                .disabled(true)
        }
    }

    // MARK: Tours

    private var offers: some View {
        VStack(alignment: .leading, spacing: Theme.Space.m) {
            Text(verbatim: QuizText.s("tours")).font(.title3.weight(.bold)).accessibilityAddTraits(.isHeader)
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(alignment: .top, spacing: Theme.Space.m) {
                    ForEach(tours) { tour in
                        Button { navigator.open(.tour(slug: tour.slug)) } label: { offer(tour) }
                            .buttonStyle(.plain)
                            .accessibilityElement(children: .combine)
                            .accessibilityAddTraits(.isButton)
                    }
                }
                .padding(.horizontal, Theme.Space.l)
            }
            .padding(.horizontal, -Theme.Space.l)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func offer(_ tour: CatalogTour) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            TourPhoto(url: TourHandoff.photo(of: tour)).frame(height: 140)
            VStack(alignment: .leading, spacing: Theme.Space.xs) {
                Text(verbatim: StoryText.unbroken(tour.title)).font(.headline).lineLimit(textSize.isAccessibilitySize ? nil : 2)
                Text(verbatim: TourCardView.facts(of: tour)).font(.footnote).foregroundStyle(.secondary).lineLimit(textSize.isAccessibilitySize ? nil : 2)
                Text(verbatim: ToursFormat.price(tour.price_kgs)).font(.subheadline.weight(.semibold)).padding(.top, 2)
            }
            .multilineTextAlignment(.leading)
            .padding(Theme.Space.m)
        }
        .frame(width: textSize.isAccessibilitySize ? 300 : 230, alignment: .leading)
        .background(Theme.surface)
        .clipShape(RoundedRectangle(cornerRadius: Theme.Radius.card, style: .continuous))
        .contentShape(Rectangle())
    }
}

// MARK: - The way in

/// The quiz among the tours; once it is passed, the kind of the traveller.
struct QuizBanner: View {
    let open: () -> Void

    @Environment(\.dynamicTypeSize) private var textSize
    private var traveller: Traveller? { QuizMemory.shared.traveller }

    var body: some View {
        Button(action: open) {
            HStack(spacing: Theme.Space.m) {
                if !textSize.isAccessibilitySize { QuizRam(size: 52) }
                VStack(alignment: .leading, spacing: 2) {
                    Text(verbatim: title).font(.headline)
                    Text(verbatim: QuizText.s(traveller == nil ? "banner.text" : "tours")).font(.subheadline).foregroundStyle(.secondary)
                }
                .multilineTextAlignment(.leading)
                .frame(maxWidth: .infinity, alignment: .leading)
                Image(systemName: "chevron.right")
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(.tertiary)
                    .accessibilityHidden(true)
            }
            .padding(Theme.Space.m)
            .background(Theme.surface, in: RoundedRectangle(cornerRadius: Theme.Radius.card, style: .continuous))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isButton)
    }

    private var title: String {
        guard let traveller else { return QuizText.s("title") }
        return QuizText.s("banner.done", ["type": traveller.name]) + " " + traveller.emoji
    }
}

#Preview("Quiz") {
    NavigationStack { QuizScreen() }.environment(Navigator())
}

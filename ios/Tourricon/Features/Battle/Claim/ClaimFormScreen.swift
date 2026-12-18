import SwiftUI

/// «Отметить поход», step 2: the claim form with the site's fields and rules
/// (src/components/account/pages/XpClaimFormPage.tsx), filled from the shot —
/// the day and the altitude. Sending puts the claim into the outbox.
struct ClaimFormScreen: View {
    let shot: CapturedShot
    let onSaved: (UUID, ClaimPayload) -> Void
    let onRetake: () -> Void

    @Environment(SessionStore.self) private var session
    @Environment(Outbox.self) private var outbox
    @State private var support = ClaimSupport.shared
    @State private var form: ClaimForm
    @State private var problem: String?
    @State private var busy = false
    @FocusState private var focused: Bool

    init(shot: CapturedShot, onSaved: @escaping (UUID, ClaimPayload) -> Void, onRetake: @escaping () -> Void) {
        self.shot = shot
        self.onSaved = onSaved
        self.onRetake = onRetake
        _form = State(initialValue: ClaimForm(stamp: shot.stamp))
    }

    private var estimate: Int {
        support.rules.defaultXp(altitude: form.altitudeNumber, days: form.daysNumber, date: form.hikeDate)
    }

    /// Places of the catalog that fit what is typed; none once one is chosen.
    private var suggestions: [ClaimPlace] {
        let key = ClaimPlace.key(form.place)
        guard key.count >= 2, form.locationID == nil else { return [] }
        return Array(support.places.filter { ClaimPlace.key($0.name()).contains(key) || ClaimPlace.key($0.name_ru).contains(key) }.prefix(5))
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Space.l) {
                photoCard
                BattleCard { fields }
                BattleCard { consent }
                BattleProblem(text: problem)
                Button(action: submit) {
                    if busy { ProgressView() } else { Text(BT.s("claim.send")) }
                }
                .capsuleButton(.primary).tint(BattleTheme.button)
                .disabled(busy || !form.truth)
            }
            .padding(Theme.Space.l)
        }
        .scrollDismissesKeyboard(.interactively)
        .navigationTitle(BT.s("claim.form.title"))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .cancellationAction) {
                Button(BT.s("claim.retake"), action: onRetake)
            }
        }
        .task { await support.refresh() }
    }

    // MARK: - The photo and what it carries

    private var photoCard: some View {
        BattleCard {
            HStack(alignment: .top, spacing: Theme.Space.m) {
                if let image = UIImage(data: shot.jpeg) {
                    Image(uiImage: image)
                        .resizable()
                        .scaledToFill()
                        .frame(width: 96, height: 128)
                        .clipShape(RoundedRectangle(cornerRadius: Theme.Radius.control, style: .continuous))
                        .accessibilityLabel(BT.s("claim.photo"))
                }
                StampList(stamp: shot.stamp)
            }
        }
    }

    // MARK: - The fields

    @ViewBuilder private var fields: some View {
        VStack(alignment: .leading, spacing: Theme.Space.l) {
            BattleField(label: BT.s("claim.kind")) {
                Picker(BT.s("claim.kind"), selection: $form.kind) {
                    ForEach(ClaimKind.allCases) { Text($0.title).tag($0) }
                }
                .pickerStyle(.menu)
                .frame(maxWidth: .infinity, alignment: .leading)
            }

            BattleField(label: BT.s("claim.place"), hint: BT.s("claim.place.hint")) {
                TextField(BT.s("claim.place"), text: $form.place)
                    .focused($focused)
                    .onChange(of: form.place) { _, typed in
                        if typed.count > ClaimLimits.placeMax { form.place = String(typed.prefix(ClaimLimits.placeMax)) }
                        // A name of the catalog links the claim to the place; any other text is a free place.
                        form.locationID = support.places.first { $0.matches(typed) }?.id
                    }
            }
            if !suggestions.isEmpty {
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(suggestions) { place in
                        Button {
                            form.place = place.name()
                            form.locationID = place.id
                        } label: {
                            Label(place.name(), systemImage: "mappin")
                                .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                        }
                    }
                }
            }

            if form.locationID == nil {
                BattleField(label: BT.s("claim.region")) {
                    Picker(BT.s("claim.region"), selection: $form.region) {
                        Text(BT.s("claim.region.pick")).tag("")
                        ForEach(BattleRegions.codes, id: \.self) { Text(BattleRegions.name($0)).tag($0) }
                    }
                    .pickerStyle(.menu)
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
            }

            BattleField(label: BT.s("claim.date"), hint: BT.s(form.kind == .winter ? "claim.date.winter" : "claim.date.hint")) {
                DatePicker(
                    BT.s("claim.date"),
                    selection: Binding(
                        get: { BattleDates.day(form.hikeDate) ?? Date() },
                        set: { form.hikeDate = BattleDates.bishkekDay($0) }
                    ),
                    in: (BattleDates.day(ClaimForm.earliestDate(today: Date())) ?? .distantPast)...Date(),
                    displayedComponents: .date
                )
                .labelsHidden()
                .environment(\.timeZone, BT.bishkek)
                .frame(maxWidth: .infinity, alignment: .leading)
            }

            HStack(alignment: .top, spacing: Theme.Space.m) {
                BattleField(label: BT.s("claim.altitude")) {
                    TextField("0", text: $form.altitude)
                        .keyboardType(.numberPad)
                        .focused($focused)
                        .onChange(of: form.altitude) { _, typed in form.altitude = ClaimForm.digits(typed, max: 4) }
                }
                BattleField(label: BT.s("claim.days")) {
                    TextField("1", text: $form.days)
                        .keyboardType(.numberPad)
                        .focused($focused)
                        .onChange(of: form.days) { _, typed in form.days = ClaimForm.digits(typed, max: 2, dropLeadingZeros: true) }
                }
            }
            Text(BT.s("claim.altitude.hint")).font(.footnote).foregroundStyle(BattleTheme.secondaryText)

            BattleField(label: BT.s("claim.description"), hint: BT.s("claim.description.hint")) {
                TextField(BT.s("claim.description"), text: $form.description, axis: .vertical)
                    .lineLimit(3...8)
                    .focused($focused)
                    .padding(.vertical, Theme.Space.s)
                    .onChange(of: form.description) { _, typed in
                        if typed.count > ClaimLimits.textMax { form.description = String(typed.prefix(ClaimLimits.textMax)) }
                    }
            }
        }
        .toolbar {
            ToolbarItemGroup(placement: .keyboard) {
                Spacer()
                Button(BT.s("action.done")) { focused = false }
            }
        }
    }

    // MARK: - The estimate, the rules, «это правда»

    @ViewBuilder private var consent: some View {
        VStack(alignment: .leading, spacing: Theme.Space.m) {
            if estimate > 0 {
                Label(BT.f("claim.xpPreview", BT.number(estimate)), systemImage: "sparkles")
                    .font(.callout.weight(.semibold))
                    .foregroundStyle(BattleTheme.gold)
            }
            Text(BT.s("claim.rules")).font(.footnote).foregroundStyle(BattleTheme.secondaryText)
            Text(BT.s("claim.warning"))
                .font(.callout)
                .padding(Theme.Space.m)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(BattleTheme.gold.opacity(0.14), in: RoundedRectangle(cornerRadius: Theme.Radius.control, style: .continuous))
            BattleCheck(label: BT.s("claim.truth"), isOn: $form.truth)
        }
    }

    // MARK: - Sending

    private func submit() {
        guard !busy else { return }
        focused = false
        if let first = form.problems(winterMonths: support.rules.winterMonths).first {
            problem = BT.s(first.key)
            return
        }
        guard let userID = session.user?.id.uuidString.lowercased() else {
            problem = BT.s("error.signedOut")
            return
        }
        busy = true
        defer { busy = false }
        let fileName = "photo-1.jpg"
        let meta = ClaimPhotoMeta(
            fileName: fileName,
            sha256: shot.sha256,
            exif: ClaimPhotoMeta.exif(for: shot.stamp, device: ClaimPhoto.device)
        )
        let payload = ClaimPayload(form: form, userID: userID, photos: [meta], stamp: shot.stamp, rules: support.rules)
        do {
            ClaimQueue.register(in: outbox)
            let id = try outbox.enqueue(ClaimQueue.kind, payload: payload, files: [OutboxFile(name: fileName, data: shot.jpeg)])
            onSaved(id, payload)
        } catch {
            // The phone could not keep the claim (no space).
            problem = BT.s("claim.saveFailed")
        }
    }
}

/// What is attached to a photo: the place, the accuracy, the altitude, the time.
struct StampList: View {
    let stamp: CaptureStamp

    var body: some View {
        VStack(alignment: .leading, spacing: Theme.Space.s) {
            row("stamp.place", stamp.coordinatesText ?? BT.s("stamp.place.none"))
            if let accuracy = stamp.accuracy {
                row("stamp.accuracy", BT.f("capture.accuracy", String(Int(accuracy.rounded()))))
            }
            row("stamp.altitude", stamp.altitude.map { BT.f("claim.metres", BT.number(Int($0.rounded()))) } ?? BT.s("stamp.altitude.none"))
            row("stamp.time", BT.date(stamp.takenAt, time: true, zone: .current))
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func row(_ key: String, _ value: String) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(BT.s(key)).font(.caption).foregroundStyle(BattleTheme.secondaryText)
            Text(value).font(.subheadline.monospacedDigit())
        }
        .accessibilityElement(children: .combine)
    }
}

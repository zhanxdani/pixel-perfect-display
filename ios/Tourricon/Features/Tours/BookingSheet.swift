import SwiftUI

/// «Заявка на тур» (src/components/booking/BookingSheet.tsx): a departure or
/// a date of one's own, how many people, the contacts and a question to the
/// organizer. The request is free; the tour is paid to the organizer directly.
struct BookingSheet: View {
    let model: TourPageModel
    var departureID: String?
    /// Called after the request is sent: the page asks again who is looking.
    var onSent: () async -> Void = {}

    @Environment(Navigator.self) private var navigator
    @Environment(SessionStore.self) private var session
    @Environment(\.dismiss) private var dismiss

    @State private var form: BookingForm?
    @State private var problems: [BookingForm.Field: String] = [:]
    @State private var failure: String?
    @State private var sending = false
    @State private var sentID: String?

    var body: some View {
        NavigationStack {
            Group {
                if let sentID {
                    sent(bookingID: sentID)
                } else if let tour = model.bookingTour, let content = model.content {
                    switch model.booker {
                    case .unknown:
                        LoadingState()
                    case .ownTour:
                        message("booking.ownTour", symbol: "person.crop.circle.badge.checkmark")
                    case .unconfirmed(let email):
                        message(text: ToursText.string("booking.unconfirmed", ["email": email]), symbol: "envelope.badge")
                    case .alreadySent(let bookingID):
                        message("booking.alreadySent", symbol: "ticket", actionKey: "booking.alreadySentLink") {
                            dismiss()
                            navigator.open(.booking(id: bookingID))
                        }
                    case .incompleteProfile:
                        message(
                            "booking.completeProfile.title", detailKey: "booking.completeProfile.text",
                            symbol: "person.text.rectangle", actionKey: "booking.completeProfile.button"
                        ) {
                            dismiss()
                            navigator.open(.web(path: "/account/complete"))
                        }
                    case .allowed:
                        if tour.noDates {
                            message("booking.departures.none", symbol: "calendar.badge.exclamationmark")
                        } else {
                            fields(tour: tour, content: content)
                        }
                    }
                } else {
                    LoadingState()
                }
            }
            .background(Theme.background.ignoresSafeArea())
            .navigationTitle(Text(verbatim: ToursText.string("booking.sheetTitle")))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button(ToursText.string("booking.close")) { dismiss() }
                }
            }
        }
        .onChange(of: model.booker, initial: true) { prepare() }
    }

    /// Fills the form in once the page knows the person may book.
    private func prepare() {
        guard form == nil, model.booker == .allowed, let tour = model.bookingTour else { return }
        let email = session.user?.email
        form = BookingForm(
            tour: tour,
            name: model.profile?.name ?? "",
            phone: model.profile?.phone ?? "",
            email: BookingForm.isServiceEmail(email) ? "" : (email ?? ""),
            departureID: departureID
        )
    }

    // MARK: - The form

    @ViewBuilder
    private func fields(tour: BookingForm.Tour, content: SavedTourContent) -> some View {
        if let current = form {
            let formBinding = Binding<BookingForm>(get: { form ?? current }, set: { form = $0 })
            Form {
                Section {
                    Text(verbatim: content.title).font(.headline)
                }
                dateSection(tour: tour, form: formBinding)
                Section {
                    let limit = current.maxParticipants(in: tour)
                    Stepper(value: formBinding.participants, in: 1...max(1, limit)) {
                        HStack {
                            Text(verbatim: ToursText.string("booking.participants"))
                            Spacer()
                            Text(verbatim: String(current.participants)).font(.body.weight(.semibold)).monospacedDigit()
                        }
                    }
                    .accessibilityValue(Text(verbatim: ToursText.string("booking.people", ["count": String(current.participants)])))
                } footer: {
                    Text(verbatim: current.departure(in: tour) != nil
                        ? ToursText.string("booking.departures.participantsLeft", ["max": String(current.maxParticipants(in: tour))])
                        : ToursText.string("booking.participantsHint", ["max": String(current.maxParticipants(in: tour))]))
                }
                Section {
                    field("booking.name", text: formBinding.name, problem: .name, content: .name, keyboard: .default)
                    field("booking.phone", text: formBinding.phone, problem: .phone, content: .telephoneNumber, keyboard: .phonePad,
                          prompt: ToursText.string("booking.phonePlaceholder"))
                    field("booking.email", text: formBinding.email, problem: .email, content: .emailAddress, keyboard: .emailAddress)
                }
                Section {
                    TextField(
                        ToursText.string("booking.comment"), text: formBinding.comment,
                        prompt: Text(verbatim: ToursText.string("booking.commentPlaceholder")), axis: .vertical
                    )
                    .lineLimit(3...8)
                    problemText(.comment)
                } header: {
                    Text(verbatim: ToursText.string("booking.comment"))
                }
                Section {
                    if let summary = BookingForm.summary(participants: current.participants, priceSom: content.priceSom) {
                        Text(verbatim: summary).font(.body.weight(.semibold))
                    }
                    Label {
                        Text(verbatim: ToursText.string("app.booking.free"))
                    } icon: {
                        Image(systemName: "checkmark.seal").foregroundStyle(Color.accentColor)
                    }
                    .font(.footnote)
                    if let failure {
                        Text(verbatim: failure).font(.footnote).foregroundStyle(.red)
                    }
                    Button { submit(tour: tour) } label: {
                        if sending { ProgressView() } else { Text(verbatim: ToursText.string("booking.submit")) }
                    }
                    .capsuleButton(.primary)
                    .disabled(sending)
                    .listRowBackground(Color.clear)
                    .listRowInsets(EdgeInsets())
                }
            }
            .scrollDismissesKeyboard(.interactively)
        } else {
            LoadingState()
        }
    }

    @ViewBuilder
    private func dateSection(tour: BookingForm.Tour, form: Binding<BookingForm>) -> some View {
        let current = form.wrappedValue
        Section {
            if tour.hasDepartures {
                ForEach(tour.departures.departures) { departure in
                    Button {
                        form.wrappedValue.choose(departure: departure.id, in: tour)
                    } label: {
                        HStack {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(verbatim: ToursFormat.departureDate(departure.starts_on))
                                Text(verbatim: DepartureRow.seatsText(departure)).font(.footnote).foregroundStyle(.secondary)
                            }
                            Spacer()
                            if !current.ownDate, current.departureID == departure.id {
                                Image(systemName: "checkmark").foregroundStyle(Color.accentColor).accessibilityHidden(true)
                            }
                        }
                        .frame(minHeight: 44)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .disabled(!departure.isOpen)
                    .opacity(departure.isOpen ? 1 : 0.5)
                    .accessibilityAddTraits(!current.ownDate && current.departureID == departure.id ? .isSelected : [])
                }
                if tour.allowsOwnDate {
                    Button {
                        form.wrappedValue.chooseOwnDate(in: tour)
                    } label: {
                        HStack {
                            Text(verbatim: ToursText.string("booking.departures.other"))
                            Spacer()
                            if current.ownDate {
                                Image(systemName: "checkmark").foregroundStyle(Color.accentColor).accessibilityHidden(true)
                            }
                        }
                        .frame(minHeight: 44)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityAddTraits(current.ownDate ? .isSelected : [])
                }
            }
            if current.ownDate {
                DatePicker(
                    ToursText.string("booking.date"),
                    selection: Binding(
                        get: { current.date ?? BookingForm.earliestDate() },
                        set: { form.wrappedValue.date = $0 }
                    ),
                    in: BookingForm.earliestDate()...,
                    displayedComponents: .date
                )
                .environment(\.locale, ToursFormat.locale())
                .onAppear { if form.wrappedValue.date == nil { form.wrappedValue.date = BookingForm.earliestDate() } }
            }
            problemText(.date)
        } header: {
            Text(verbatim: ToursText.string(tour.hasDepartures ? "booking.departures.pick" : "booking.date"))
        } footer: {
            if current.ownDate, tour.hasDepartures {
                Text(verbatim: ToursText.string("booking.departures.otherHint"))
            }
        }
    }

    @ViewBuilder
    private func field(
        _ key: String, text: Binding<String>, problem: BookingForm.Field,
        content: UITextContentType, keyboard: UIKeyboardType, prompt: String? = nil
    ) -> some View {
        LabeledContent {
            TextField(ToursText.string(key), text: text, prompt: prompt.map { Text(verbatim: $0) })
                .textContentType(content)
                .keyboardType(keyboard)
                .textInputAutocapitalization(keyboard == .default ? .words : .never)
                .autocorrectionDisabled()
                .multilineTextAlignment(.trailing)
                .frame(minHeight: 44)
        } label: {
            Text(verbatim: ToursText.string(key))
        }
        problemText(problem)
    }

    @ViewBuilder
    private func problemText(_ field: BookingForm.Field) -> some View {
        if let key = problems[field] {
            Text(verbatim: ToursText.string(key)).font(.footnote).foregroundStyle(.red)
        }
    }

    // MARK: - Sending

    private func submit(tour: BookingForm.Tour) {
        guard var current = form, !sending else { return }
        current.clamp(in: tour)
        form = current
        problems = current.problems(in: tour)
        failure = nil
        guard let request = current.request(in: tour) else { return }
        sending = true
        Task {
            defer { sending = false }
            do {
                // The booking keeps the traveller's language (docs/i18n.md).
                if model.language != "ru" { _ = try? await rpc(SetPreferredLanguage(p_lang: model.language)) }
                switch request {
                case .departure(let call): sentID = try await rpc(call)
                case .ownDate(let call): sentID = try await rpc(call)
                }
                await model.reloadDepartures()
                await onSent()
            } catch {
                failure = ToursText.failure(error, prefix: "booking.errors")
                // The seats may have gone meanwhile.
                await model.reloadDepartures()
                if let fresh = model.bookingTour, var next = form {
                    next.clamp(in: fresh)
                    form = next
                }
            }
        }
    }

    // MARK: - States

    private func sent(bookingID: String) -> some View {
        VStack(spacing: Theme.Space.l) {
            Image(systemName: "checkmark.circle.fill")
                .font(.system(size: 56))
                .foregroundStyle(.green)
                .accessibilityHidden(true)
            Text(verbatim: ToursText.string("booking.successTitle")).font(.title2.weight(.semibold))
            Text(verbatim: ToursText.string("booking.successText"))
                .font(.body)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
            Button {
                dismiss()
                navigator.open(.booking(id: bookingID))
            } label: {
                Text(verbatim: ToursText.string("booking.alreadySentLink"))
            }
            .capsuleButton(.primary)
            Button { dismiss() } label: { Text(verbatim: ToursText.string("booking.close")) }
                .capsuleButton(.secondary)
        }
        .padding(32)
        .frame(maxWidth: 420)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private func message(
        _ key: String? = nil, text: String? = nil, detailKey: String? = nil, symbol: String,
        actionKey: String? = nil, action: (() -> Void)? = nil
    ) -> some View {
        VStack(spacing: Theme.Space.l) {
            Image(systemName: symbol)
                .font(.system(size: 44, weight: .light))
                .foregroundStyle(Color.accentColor)
                .accessibilityHidden(true)
            Text(verbatim: text ?? ToursText.string(key ?? ""))
                .font(.title3.weight(.semibold))
                .multilineTextAlignment(.center)
            if let detailKey {
                Text(verbatim: ToursText.string(detailKey))
                    .font(.body)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
            }
            if let actionKey, let action {
                Button(action: action) { Text(verbatim: ToursText.string(actionKey)) }.capsuleButton(.primary)
            }
        }
        .padding(32)
        .frame(maxWidth: 420)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

#Preview("Booking") {
    BookingSheet(model: TourPageModel(content: ToursSamples.content, departures: ToursSamples.departures))
        .environment(Navigator())
        .environment(SessionStore.shared)
}

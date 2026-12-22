import SwiftUI

/// «Ближайший тур»: the nearest confirmed trip with its date, meeting time
/// and place, the guide, and «Программа и что взять» as a checklist. All of
/// it comes from the copy on the phone.
struct HikeTripCard: View {
    let trip: HikeTrip
    let model: HikeModel

    @Environment(Navigator.self) private var navigator
    @State private var settingTime = false

    private var note: HikeTripNote { model.note(of: trip.bookingID) }

    var body: some View {
        GlassCard {
            VStack(alignment: .leading, spacing: Theme.Space.l) {
                VStack(alignment: .leading, spacing: Theme.Space.xs) {
                    Text("trip.nearest", tableName: HikeText.table)
                        .font(.footnote.weight(.semibold))
                        .textCase(.uppercase)
                        .foregroundStyle(Color.accentColor)
                    Text(verbatim: trip.tourTitle.isEmpty ? HikeText.string("trip.untitled") : trip.tourTitle)
                        .font(.title2.weight(.bold))
                        .accessibilityAddTraits(.isHeader)
                }

                VStack(alignment: .leading, spacing: Theme.Space.m) {
                    HikeFact(symbol: "calendar", label: "trip.date", value: HikeDates.longDay(trip.date))
                    meeting
                    if let place = trip.startPoint {
                        HikeFact(symbol: "mappin.and.ellipse", label: "trip.place", value: place)
                    }
                    if let guide = trip.organizer {
                        HikeFact(symbol: "person", label: "trip.guide", value: guide)
                    }
                }

                VStack(spacing: Theme.Space.s) {
                    Button {
                        navigator.open(.bookingChat(id: trip.bookingID, organizer: false))
                    } label: {
                        Label { Text("trip.writeGuide", tableName: HikeText.table) } icon: { Image(systemName: "bubble.left") }
                    }
                    .capsuleButton(.primary)
                    // The ticket is the Wallet section's screen (docs/ios-wallet.md). It is
                    // there without Wallet too, so the button does not name it.
                    Button {
                        navigator.open(.ticket(bookingID: trip.bookingID))
                    } label: {
                        Label { Text("trip.ticket", tableName: HikeText.table) } icon: { Image(systemName: "ticket") }
                    }
                    .capsuleButton(.secondary)
                    Button {
                        navigator.open(.booking(id: trip.bookingID))
                    } label: {
                        Text("trip.openBooking", tableName: HikeText.table)
                    }
                    .capsuleButton(.secondary)
                }

                if !trip.hasNoProgramme { HikeChecklistView(trip: trip, model: model) }
            }
        }
        .sheet(isPresented: $settingTime) {
            HikeMeetingSheet(day: trip.date, minutes: note.meetingMinutes) { model.setMeeting($0, of: trip.bookingID) }
        }
    }

    /// The meeting time is the person's own note: the database keeps only the day.
    private var meeting: some View {
        VStack(alignment: .leading, spacing: Theme.Space.s) {
            HikeFact(
                symbol: "clock", label: "trip.meeting",
                value: note.meetingMinutes.map { HikeText.string("trip.meeting.value", ["time": HikeDates.clock($0)]) }
                    ?? HikeText.string("trip.meeting.unknown")
            )
            Button { settingTime = true } label: {
                Text(note.meetingMinutes == nil ? "trip.meeting.set" : "trip.meeting.change", tableName: HikeText.table)
                    .font(.subheadline.weight(.semibold))
                    .frame(minHeight: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .foregroundStyle(Color.accentColor)
            .padding(.leading, 28 + Theme.Space.m)

            Group {
                if note.meetingMinutes == nil {
                    Text("trip.reminder.needTime", tableName: HikeText.table)
                } else if model.reminderPermission == .allowed {
                    Text("trip.reminder.on", tableName: HikeText.table)
                } else {
                    VStack(alignment: .leading, spacing: 0) {
                        Text("trip.reminder.off", tableName: HikeText.table)
                        Button { navigator.open(.notificationSettings) } label: {
                            Text("trip.reminder.settings", tableName: HikeText.table)
                                .font(.footnote.weight(.semibold))
                                .frame(minHeight: 44)
                                .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .foregroundStyle(Color.accentColor)
                    }
                }
            }
            .font(.footnote)
            .foregroundStyle(.secondary)
            .padding(.leading, 28 + Theme.Space.m)
        }
    }
}

/// A fact of the trip: what it is, above its value, so both wrap freely at
/// the largest text sizes.
struct HikeFact: View {
    let symbol: String
    let label: LocalizedStringKey
    let value: String

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: Theme.Space.m) {
            Image(systemName: symbol)
                .foregroundStyle(Color.accentColor)
                .frame(width: 28)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text(label, tableName: HikeText.table).font(.caption).foregroundStyle(.secondary)
                Text(verbatim: value).font(.body)
            }
            Spacer(minLength: 0)
        }
        .accessibilityElement(children: .combine)
    }
}

/// «Программа и что взять»: lines the person ticks. The ticks stay on this phone.
struct HikeChecklistView: View {
    let trip: HikeTrip
    let model: HikeModel

    private var ticks: Set<String> { model.note(of: trip.bookingID).ticks }

    var body: some View {
        VStack(alignment: .leading, spacing: Theme.Space.s) {
            Text("checklist.title", tableName: HikeText.table)
                .font(.headline)
                .accessibilityAddTraits(.isHeader)
            if trip.days.isEmpty, trip.bring.isEmpty {
                Text("checklist.empty", tableName: HikeText.table).font(.subheadline).foregroundStyle(.secondary)
            } else {
                let keys = trip.days.map { HikeChecklist.key(day: $0.number) } + trip.bring.map { HikeChecklist.key(bring: $0) }
                Text(verbatim: HikeText.string("checklist.progress", [
                    "done": String(keys.filter { ticks.contains($0) }.count), "all": String(keys.count),
                ]))
                .font(.footnote)
                .foregroundStyle(.secondary)
                if !trip.days.isEmpty {
                    group("checklist.programme")
                    ForEach(trip.days, id: \.number) { day in
                        let key = HikeChecklist.key(day: day.number)
                        HikeCheckRow(
                            title: [HikeText.string("checklist.day", ["n": String(day.number)]), day.title]
                                .compactMap { $0 }.joined(separator: " · "),
                            detail: day.text, isOn: ticks.contains(key)
                        ) {
                            model.toggle(key, of: trip.bookingID)
                        }
                    }
                }
                if !trip.bring.isEmpty {
                    group("checklist.bring")
                    ForEach(trip.bring, id: \.self) { item in
                        let key = HikeChecklist.key(bring: item)
                        HikeCheckRow(title: item, detail: nil, isOn: ticks.contains(key)) {
                            model.toggle(key, of: trip.bookingID)
                        }
                    }
                }
            }
        }
    }

    private func group(_ title: LocalizedStringKey) -> some View {
        Text(title, tableName: HikeText.table)
            .font(.footnote.weight(.semibold))
            .textCase(.uppercase)
            .foregroundStyle(.secondary)
            .padding(.top, Theme.Space.s)
            .accessibilityAddTraits(.isHeader)
    }
}

struct HikeCheckRow: View {
    let title: String
    let detail: String?
    let isOn: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(alignment: .firstTextBaseline, spacing: Theme.Space.m) {
                Image(systemName: isOn ? "checkmark.circle.fill" : "circle")
                    .font(.title3)
                    .foregroundStyle(isOn ? Color.accentColor : Color.secondary)
                    .frame(width: 28)
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 2) {
                    Text(verbatim: title)
                        .font(.body)
                        .strikethrough(isOn)
                        .foregroundStyle(isOn ? .secondary : .primary)
                        .multilineTextAlignment(.leading)
                    if let detail, !detail.isEmpty {
                        Text(verbatim: detail).font(.footnote).foregroundStyle(.secondary).multilineTextAlignment(.leading)
                    }
                }
                Spacer(minLength: 0)
            }
            .frame(minHeight: 44)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityValue(Text(isOn ? "checklist.done" : "checklist.notDone", tableName: HikeText.table))
        .accessibilityHint(Text("checklist.hint", tableName: HikeText.table))
    }
}

/// «Время встречи»: the hour the guide named, in Bishkek's time.
struct HikeMeetingSheet: View {
    let day: String
    let minutes: Int?
    let save: (Int?) -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var time: Date

    init(day: String, minutes: Int?, save: @escaping (Int?) -> Void) {
        self.day = day
        self.minutes = minutes
        self.save = save
        let start = HikeDates.start(of: day) ?? HikeDates.calendar.startOfDay(for: Date())
        // 08:00 is only where the wheel starts; nothing is kept until «Сохранить».
        _time = State(initialValue: HikeDates.calendar.date(byAdding: .minute, value: minutes ?? 8 * 60, to: start) ?? start)
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    DatePicker(selection: $time, displayedComponents: .hourAndMinute) {
                        Text("meeting.time", tableName: HikeText.table)
                    }
                    .datePickerStyle(.wheel)
                    .environment(\.timeZone, HikeDates.bishkek)
                } footer: {
                    Text("meeting.footer", tableName: HikeText.table)
                }
                if minutes != nil {
                    Section {
                        Button(role: .destructive) {
                            save(nil)
                            dismiss()
                        } label: {
                            Text("meeting.remove", tableName: HikeText.table)
                        }
                    }
                }
            }
            .navigationTitle(Text("meeting.title", tableName: HikeText.table))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button { dismiss() } label: { Text("meeting.cancel", tableName: HikeText.table) }
                }
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        let parts = HikeDates.calendar.dateComponents([.hour, .minute], from: time)
                        save((parts.hour ?? 0) * 60 + (parts.minute ?? 0))
                        dismiss()
                    } label: {
                        Text("meeting.save", tableName: HikeText.table).fontWeight(.semibold)
                    }
                }
            }
        }
        .presentationDetents([.medium, .large])
    }
}

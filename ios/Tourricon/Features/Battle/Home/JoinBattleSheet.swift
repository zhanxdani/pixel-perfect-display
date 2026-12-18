import SwiftUI

/// Joining «Батл областей»: the region, the city and what the others see — the
/// site's JoinBattleDialog. The region is changed and the battle is left on
/// the site's page.
struct JoinBattleSheet: View {
    let onNick: () -> Void
    let onJoined: () async -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var region = ""
    @State private var city = ""
    @State private var showCity = false
    @State private var showInRanking = true
    @State private var accept = false
    @State private var busy = false
    @State private var problem: String?
    @State private var needsNick = false

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: Theme.Space.l) {
                    if needsNick {
                        BattleNotice(symbol: "person.text.rectangle", title: BT.s("join.nick.title"), text: BT.s("join.nick.text"), actionTitle: BT.s("join.nick.cta")) {
                            dismiss()
                            onNick()
                        }
                    } else {
                        Text(BT.s("join.text")).font(.callout).foregroundStyle(BattleTheme.secondaryText)
                        BattleField(label: BT.s("join.region"), hint: BT.s("join.region.hint")) {
                            Picker(BT.s("join.region"), selection: $region) {
                                Text(BT.s("claim.region.pick")).tag("")
                                ForEach(BattleRegions.codes, id: \.self) { Text(BattleRegions.name($0)).tag($0) }
                            }
                            .pickerStyle(.menu)
                            .frame(maxWidth: .infinity, alignment: .leading)
                        }
                        BattleField(label: BT.s("join.city")) {
                            TextField(BT.s("join.city"), text: $city)
                                .onChange(of: city) { _, typed in if typed.count > 60 { city = String(typed.prefix(60)) } }
                        }
                        BattleCheck(label: BT.s("join.showCity"), isOn: $showCity)
                        BattleCheck(label: BT.s("join.showInRanking"), isOn: $showInRanking)
                        Text(BT.s("join.rules")).font(.footnote).foregroundStyle(BattleTheme.secondaryText)
                        BattleCheck(label: BT.s("join.accept"), isOn: $accept)
                        BattleProblem(text: problem)
                        Button(action: join) {
                            if busy { ProgressView() } else { Text(BT.s("join.cta")) }
                        }
                        .capsuleButton(.primary).tint(BattleTheme.button)
                        .disabled(busy || region.isEmpty || !accept)
                    }
                }
                .padding(Theme.Space.l)
            }
            .navigationTitle(BT.s("join.title"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(BT.s("action.cancel")) { dismiss() } }
            }
            .battleScreen()
        }
        .task {
            // Without a nick the database refuses: say so before the form.
            if let me = ((try? await rpc(GetBattle())) ?? nil)?.me, me.has_nick == false { needsNick = true }
        }
    }

    private func join() {
        busy = true
        problem = nil
        let typed = city.trimmingCharacters(in: .whitespacesAndNewlines)
        Task {
            defer { busy = false }
            do {
                _ = try await rpc(BattleJoin(p_region: region, p_city: typed.isEmpty ? nil : typed, p_show_city: showCity && !typed.isEmpty, p_show_in_ranking: showInRanking))
                await onJoined()
                dismiss()
            } catch {
                problem = BattleError.text(error)
            }
        }
    }
}

import PhotosUI
import SwiftUI

/// «Подать фото»: a photo from the camera or the gallery, the name, the story,
/// the place, the Instagram post and the consents — the site's
/// /contests/<slug>/submit. The file goes to the site's bucket, then
/// submit_contest_entry; the database checks every rule again.
struct SubmitEntrySheet: View {
    let contest: ContestDetails
    let onSubmitted: () async -> Void

    static let titleMax = 80
    static let storyMax = 500

    @Environment(\.dismiss) private var dismiss
    @Environment(SessionStore.self) private var session
    @State private var support = ClaimSupport.shared
    @State private var picked: PhotosPickerItem?
    @State private var photo: ContestPhoto.Prepared?
    @State private var camera = false
    @State private var title = ""
    @State private var story = ""
    @State private var locationID = ""
    @State private var post = ""
    @State private var rules = false
    @State private var license = false
    @State private var adult = false
    @State private var busy = false
    @State private var problem: String?
    @State private var done = false

    private var minWidth: Int { contest.min_photo_width ?? 0 }

    var body: some View {
        NavigationStack {
            ScrollView {
                if done {
                    BattleNotice(
                        symbol: "checkmark.circle.fill",
                        title: BT.s("submit.done.title"),
                        text: BT.s(contest.premoderate_entries == true ? "submit.done.moderation" : "submit.done.text"),
                        actionTitle: BT.s("action.done")
                    ) { dismiss() }
                    .padding(Theme.Space.l)
                } else {
                    form
                }
            }
            .scrollDismissesKeyboard(.interactively)
            .navigationTitle(BT.s("contest.submit.title"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button(BT.s("action.cancel")) { dismiss() } } }
            .battleScreen()
        }
        .fullScreenCover(isPresented: $camera) {
            ContestCameraScreen { data in
                camera = false
                if let data { use(data) }
            }
        }
        .onChange(of: picked) { _, item in
            guard let item else { return }
            Task {
                if let data = try? await item.loadTransferable(type: Data.self) { use(data) } else { problem = BT.s("submit.photo.unreadable") }
            }
        }
        .task { await support.refresh() }
    }

    private var form: some View {
        VStack(alignment: .leading, spacing: Theme.Space.l) {
            BattleCard {
                VStack(alignment: .leading, spacing: Theme.Space.m) {
                    if let photo, let image = UIImage(data: photo.jpeg) {
                        Image(uiImage: image).resizable().scaledToFit()
                            .frame(maxWidth: .infinity).frame(maxHeight: 260)
                            .clipShape(RoundedRectangle(cornerRadius: Theme.Radius.control, style: .continuous))
                            .accessibilityLabel(BT.s("submit.photo"))
                    }
                    HStack(spacing: Theme.Space.m) {
                        Button { camera = true } label: { Label(BT.s("submit.camera"), systemImage: "camera") }
                            .capsuleButton(.secondary)
                        PhotosPicker(selection: $picked, matching: .images) { Label(BT.s("submit.gallery"), systemImage: "photo.on.rectangle") }
                            .capsuleButton(.secondary)
                    }
                    if minWidth > 0 {
                        Text(BT.f("submit.photo.hint", String(minWidth))).font(.footnote).foregroundStyle(BattleTheme.secondaryText)
                    }
                }
            }
            BattleCard {
                VStack(alignment: .leading, spacing: Theme.Space.l) {
                    BattleField(label: BT.s("submit.title")) {
                        TextField(BT.s("submit.title"), text: $title)
                            .onChange(of: title) { _, typed in if typed.count > Self.titleMax { title = String(typed.prefix(Self.titleMax)) } }
                    }
                    BattleField(label: BT.s("submit.story")) {
                        TextField(BT.s("submit.story"), text: $story, axis: .vertical)
                            .lineLimit(3...8)
                            .padding(.vertical, Theme.Space.s)
                            .onChange(of: story) { _, typed in if typed.count > Self.storyMax { story = String(typed.prefix(Self.storyMax)) } }
                    }
                    if !support.places.isEmpty {
                        BattleField(label: BT.s("submit.place")) {
                            Picker(BT.s("submit.place"), selection: $locationID) {
                                Text(BT.s("submit.place.none")).tag("")
                                ForEach(support.places) { Text($0.name()).tag($0.id) }
                            }
                            .pickerStyle(.menu)
                            .frame(maxWidth: .infinity, alignment: .leading)
                        }
                    }
                    BattleField(label: BT.s("submit.post"), hint: BT.s(contest.require_instagram_post == true ? "submit.post.required" : "submit.post.optional")) {
                        TextField("instagram.com/p/…", text: $post)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .keyboardType(.URL)
                    }
                }
            }
            BattleCard {
                VStack(alignment: .leading, spacing: Theme.Space.s) {
                    BattleCheck(label: BT.s("submit.acceptRules"), isOn: $rules)
                    BattleCheck(label: BT.s("submit.acceptLicense"), isOn: $license)
                    if contest.require_adult == true { BattleCheck(label: BT.s("submit.adult"), isOn: $adult) }
                }
            }
            ContestAppleNote()
            BattleProblem(text: problem)
            Button(action: submit) {
                if busy { ProgressView() } else { Text(BT.s("submit.send")) }
            }
            .capsuleButton(.primary).tint(BattleTheme.button)
            .disabled(busy)
        }
        .padding(Theme.Space.l)
    }

    private func use(_ data: Data) {
        guard let prepared = ContestPhoto.prepare(data) else {
            problem = BT.s("submit.photo.unreadable")
            return
        }
        if prepared.width < minWidth {
            photo = nil
            problem = BT.f("submit.photo.small", String(prepared.width), String(minWidth))
            return
        }
        photo = prepared
        problem = nil
    }

    /// The site's checks, in its order.
    private func firstProblem() -> String? {
        if photo == nil { return BT.s("submit.photo.required") }
        if title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return BT.s("submit.title.required") }
        let link = post.trimmingCharacters(in: .whitespacesAndNewlines)
        if (contest.require_instagram_post == true && link.isEmpty) || (!link.isEmpty && !ContestRules.isInstagramPost(link)) {
            return BT.s("submit.post.invalid")
        }
        if !rules || !license || (contest.require_adult == true && !adult) { return BT.s("submit.consent.required") }
        return nil
    }

    private func submit() {
        problem = firstProblem()
        guard problem == nil, let photo, let userID = session.user?.id.uuidString.lowercased() else { return }
        busy = true
        let path = ContestPhoto.path(contestID: contest.id, userID: userID)
        Task {
            defer { busy = false }
            do {
                try await ContestPhoto.upload(photo, to: path)
            } catch {
                problem = RpcFailure.isOffline(error) ? BT.s("error.offline") : BT.s("submit.upload.failed")
                return
            }
            do {
                _ = try await rpc(SubmitContestEntry(
                    p_contest_id: contest.id, p_photo_path: path, p_width: photo.width, p_height: photo.height,
                    p_title: title.trimmingCharacters(in: .whitespacesAndNewlines),
                    p_story: story.trimmingCharacters(in: .whitespacesAndNewlines),
                    p_location_id: locationID.isEmpty ? nil : locationID,
                    p_instagram_post_url: post.trimmingCharacters(in: .whitespacesAndNewlines),
                    p_accept_rules: rules, p_accept_license: license,
                    p_confirm_adult: contest.require_adult == true ? adult : false
                ))
                done = true
                await onSubmitted()
            } catch {
                await ContestPhoto.remove(path)
                problem = BattleError.text(error)
            }
        }
    }
}

/// The camera for a contest photo: the same session as the hike's, without the stamp.
private struct ContestCameraScreen: View {
    let onDone: (Data?) -> Void
    @State private var session = CameraSession()
    @State private var state = 0   // 0 starting, 1 ready, 2 denied
    @State private var busy = false

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            if state == 1 { CameraPreview(session: session.session).ignoresSafeArea().accessibilityLabel(BT.s("capture.preview")) }
            if state == 2 {
                BattleNotice(symbol: "camera", title: BT.s("capture.camera.denied.title"), text: BT.s("capture.camera.denied.text"), actionTitle: BT.s("action.openSettings")) {
                    if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
                }
                .padding(Theme.Space.l)
            }
            VStack {
                HStack {
                    Button(BT.s("action.cancel")) { onDone(nil) }.frame(minWidth: 44, minHeight: 44)
                    Spacer()
                }
                Spacer()
                if state == 1 {
                    Button {
                        busy = true
                        Task {
                            let data = try? await session.capture()
                            busy = false
                            if let data { onDone(data) }
                        }
                    } label: {
                        Circle().fill(.white).frame(width: 76, height: 76).overlay { Circle().stroke(.white.opacity(0.5), lineWidth: 4).padding(-6) }
                    }
                    .disabled(busy)
                    .accessibilityLabel(BT.s("capture.shoot"))
                }
            }
            .padding(Theme.Space.l)
        }
        .foregroundStyle(.white)
        .task {
            guard await CameraSession.requestAccess() else { state = 2; return }
            state = await session.start() ? 1 : 2
        }
        .onDisappear { session.stop() }
    }
}

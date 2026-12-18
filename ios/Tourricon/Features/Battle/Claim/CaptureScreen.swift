import SwiftUI
import UIKit

/// A photo taken on the camera screen with what was attached to it.
struct CapturedShot: Equatable {
    /// What is uploaded: a JPEG of at most 2048 px.
    let jpeg: Data
    /// The fingerprint of the shot as the camera made it.
    let sha256: String
    let stamp: CaptureStamp
}

/// «Отметить поход», step 1 (the prototype's artboard 13): the camera with the
/// coordinates, the altitude and the time the photo will carry. The camera
/// and the location are asked for here, when the person has tapped «Отметить
/// поход», and nowhere earlier.
struct CaptureScreen: View {
    let onShot: (CapturedShot) -> Void
    let onCancel: () -> Void

    private enum CameraState { case asking, ready, denied, unavailable }

    @Environment(Reachability.self) private var network
    @Environment(\.scenePhase) private var scenePhase
    @State private var camera = CameraSession()
    @State private var location = HikeLocation()
    @State private var state: CameraState = .asking
    @State private var busy = false
    @State private var problem: String?

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            switch state {
            case .asking:
                ProgressView().controlSize(.large)
            case .ready:
                CameraPreview(session: camera.session)
                    .ignoresSafeArea()
                    .accessibilityLabel(BT.s("capture.preview"))
                overlay
            case .denied:
                denied
            case .unavailable:
                unavailable
            }
        }
        .navigationTitle(BT.s("capture.title"))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .cancellationAction) {
                Button(BT.s("action.cancel"), action: onCancel)
            }
        }
        .task { await begin() }
        .onDisappear {
            camera.stop()
            location.stop()
        }
        // No camera and no location while the app is not on screen.
        .onChange(of: scenePhase) { _, phase in
            if phase == .active {
                Task { await begin() }
            } else {
                camera.stop()
                location.stop()
            }
        }
    }

    private func begin() async {
        guard await CameraSession.requestAccess() else {
            state = .denied
            return
        }
        state = await camera.start() ? .ready : .unavailable
        location.start()
    }

    // MARK: - Over the picture

    private var overlay: some View {
        VStack(spacing: Theme.Space.m) {
            if !network.isOnline {
                Label(BT.s("capture.offline"), systemImage: "wifi.slash")
                    .font(.footnote.weight(.semibold))
                    .padding(.horizontal, Theme.Space.m)
                    .padding(.vertical, Theme.Space.s)
                    .background(.black.opacity(0.55), in: Capsule())
            }
            Text(BT.s("capture.hint"))
                .font(.callout.weight(.semibold))
                .multilineTextAlignment(.center)
                .shadow(radius: 4)
            Spacer()
            stampCard
            BattleProblem(text: problem)
            shutter
            Text(BT.s("capture.note"))
                .font(.footnote)
                .foregroundStyle(.white.opacity(0.85))
                .multilineTextAlignment(.center)
        }
        .padding(Theme.Space.l)
    }

    /// What the photo will carry, read out as one element.
    private var stampCard: some View {
        TimelineView(.periodic(from: .now, by: 1)) { moment in
            let fix = location.fresh(now: moment.date)
            VStack(alignment: .leading, spacing: Theme.Space.s) {
                HStack(spacing: Theme.Space.l) {
                    Label(placeText(fix), systemImage: "location.fill")
                    Spacer(minLength: 0)
                    Label(BT.time(moment.date), systemImage: "clock")
                }
                HStack(spacing: Theme.Space.l) {
                    Label(altitudeText(fix), systemImage: "mountain.2.fill")
                    Spacer(minLength: 0)
                    if let accuracy = fix?.accuracy {
                        Text(BT.f("capture.accuracy", String(Int(accuracy.rounded()))))
                    }
                }
                if location.access == .denied || location.access == .unavailable {
                    Text(BT.s(location.access == .denied ? "capture.location.denied" : "capture.location.unavailable"))
                        .font(.footnote)
                    if location.access == .denied {
                        Button(BT.s("action.openSettings"), action: openSettings)
                            .font(.footnote.weight(.semibold))
                            .frame(minHeight: 44)
                    }
                }
            }
            .font(.subheadline.monospacedDigit())
            .padding(Theme.Space.m)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(.black.opacity(0.55), in: RoundedRectangle(cornerRadius: Theme.Radius.control, style: .continuous))
            .accessibilityElement(children: .combine)
        }
    }

    private func placeText(_ fix: HikeLocation.Fix?) -> String {
        if let fix { return String(format: "%.4f, %.4f", locale: Locale(identifier: "en_US_POSIX"), fix.latitude, fix.longitude) }
        return BT.s(location.access == .allowed || location.access == .unknown ? "capture.location.searching" : "capture.location.none")
    }

    private func altitudeText(_ fix: HikeLocation.Fix?) -> String {
        guard let altitude = fix?.altitude else { return BT.s("capture.altitude.none") }
        return BT.f("claim.metres", BT.number(Int(altitude.rounded())))
    }

    private var shutter: some View {
        Button(action: shoot) {
            ZStack {
                Circle().fill(.white).frame(width: 68, height: 68)
                Circle().stroke(.white, lineWidth: 4).frame(width: 82, height: 82)
                if busy { ProgressView().tint(.black) }
            }
            .frame(width: 88, height: 88)
        }
        .disabled(busy)
        .accessibilityLabel(BT.s("capture.shoot"))
    }

    private func shoot() {
        guard !busy else { return }
        busy = true
        problem = nil
        Task {
            defer { busy = false }
            do {
                let original = try await camera.capture()
                deliver(original)
            } catch {
                problem = BT.s("capture.failed")
            }
        }
    }

    private func deliver(_ original: Data) {
        guard let jpeg = ClaimPhoto.prepare(original) else {
            problem = BT.s("capture.failed")
            return
        }
        let now = Date()
        let fix = location.fresh(now: now)
        let stamp = CaptureStamp(
            takenAt: now,
            latitude: fix?.latitude,
            longitude: fix?.longitude,
            accuracy: fix?.accuracy,
            altitude: fix?.altitude,
            altitudeAccuracy: fix?.altitudeAccuracy
        )
        UIImpactFeedbackGenerator(style: .medium).impactOccurred()
        onShot(CapturedShot(jpeg: jpeg, sha256: ClaimPhoto.sha256(original), stamp: stamp))
    }

    // MARK: - No camera

    private var denied: some View {
        VStack(spacing: Theme.Space.l) {
            Image(systemName: "camera.fill").font(.system(size: 40)).accessibilityHidden(true)
            Text(BT.s("capture.camera.denied.title")).font(.title2.weight(.semibold)).multilineTextAlignment(.center)
            Text(BT.s("capture.camera.denied.text")).font(.body).foregroundStyle(BattleTheme.secondaryText).multilineTextAlignment(.center)
            Button(BT.s("action.openSettings"), action: openSettings).capsuleButton(.primary).tint(BattleTheme.button)
            Button(BT.s("action.cancel"), action: onCancel).capsuleButton(.secondary)
        }
        .padding(Theme.Space.xl)
    }

    private var unavailable: some View {
        VStack(spacing: Theme.Space.l) {
            Image(systemName: "camera.fill").font(.system(size: 40)).accessibilityHidden(true)
            Text(BT.s("capture.camera.none")).font(.title3.weight(.semibold)).multilineTextAlignment(.center)
            #if targetEnvironment(simulator)
            // The simulator has no camera: a drawn picture lets the rest of
            // the flow be checked there. A real build never gets here.
            Button(BT.s("capture.simulator")) { deliver(Self.samplePhoto()) }
                .capsuleButton(.primary).tint(BattleTheme.button)
            stampCard
            #endif
            Button(BT.s("action.cancel"), action: onCancel).capsuleButton(.secondary)
        }
        .padding(Theme.Space.xl)
    }

    private func openSettings() {
        if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
    }

    #if targetEnvironment(simulator)
    /// A different picture every time: the server refuses a photo it has seen.
    private static func samplePhoto() -> Data {
        let size = CGSize(width: 1200, height: 1600)
        let image = UIGraphicsImageRenderer(size: size).image { context in
            UIColor(hue: .random(in: 0...1), saturation: 0.5, brightness: 0.6, alpha: 1).setFill()
            context.fill(CGRect(origin: .zero, size: size))
            let text = "Simulator \(Date().timeIntervalSince1970)" as NSString
            text.draw(at: CGPoint(x: 60, y: 60), withAttributes: [.font: UIFont.boldSystemFont(ofSize: 48), .foregroundColor: UIColor.white])
        }
        return image.jpegData(compressionQuality: 0.9) ?? Data()
    }
    #endif
}

import CoreLocation
import Foundation
import Observation

/// Where the phone is while the camera screen of «Отметить поход» is open.
/// Asked only then («when in use»), never in the background, and stopped when
/// the screen closes.
@MainActor
@Observable
final class HikeLocation: NSObject, CLLocationManagerDelegate {
    enum Access: Equatable {
        /// Not asked yet, or the answer has not come.
        case unknown
        case allowed
        /// The person said no, or the phone forbids it: Settings is the way.
        case denied
        /// This build has no usage text for the location in Info.plist.
        case unavailable
    }

    /// A position as plain values.
    struct Fix: Equatable, Sendable {
        var latitude: Double
        var longitude: Double
        /// Metres; nil when the phone does not know.
        var accuracy: Double?
        var altitude: Double?
        var altitudeAccuracy: Double?
        var at: Date

        init?(_ location: CLLocation) {
            guard CLLocationCoordinate2DIsValid(location.coordinate), location.horizontalAccuracy >= 0 else { return nil }
            latitude = location.coordinate.latitude
            longitude = location.coordinate.longitude
            accuracy = location.horizontalAccuracy
            // A negative vertical accuracy: the altitude is not known.
            altitude = location.verticalAccuracy > 0 ? location.altitude : nil
            altitudeAccuracy = location.verticalAccuracy > 0 ? location.verticalAccuracy : nil
            at = location.timestamp
        }
    }

    private(set) var access: Access = .unknown
    private(set) var fix: Fix?

    @ObservationIgnored private let manager = CLLocationManager()
    @ObservationIgnored private var running = false

    override init() {
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyBest
    }

    /// Asks for the permission if it was never asked, and starts reading.
    func start() {
        running = true
        guard Bundle.main.object(forInfoDictionaryKey: "NSLocationWhenInUseUsageDescription") != nil else {
            access = .unavailable
            return
        }
        apply(manager.authorizationStatus)
        if manager.authorizationStatus == .notDetermined { manager.requestWhenInUseAuthorization() }
    }

    func stop() {
        running = false
        manager.stopUpdatingLocation()
    }

    /// A position not older than a minute.
    func fresh(now: Date = Date()) -> Fix? {
        guard let fix, now.timeIntervalSince(fix.at) < 60 else { return nil }
        return fix
    }

    private func apply(_ status: CLAuthorizationStatus) {
        switch status {
        case .authorizedWhenInUse, .authorizedAlways:
            access = .allowed
            if running { manager.startUpdatingLocation() }
        case .denied, .restricted:
            access = .denied
        default:
            access = .unknown
        }
    }

    nonisolated func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        let status = manager.authorizationStatus
        Task { @MainActor in self.apply(status) }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard let last = locations.last.flatMap(Fix.init) else { return }
        Task { @MainActor in self.fix = last }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        // No position for now (indoors, no satellites): the screen says so and keeps waiting.
    }
}

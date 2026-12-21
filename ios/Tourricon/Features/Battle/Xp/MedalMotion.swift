import CoreMotion
import SwiftUI

/// How a medal turns: a push from the finger or a tap spins it, friction slows
/// it down, and then it settles with its face to the viewer and sways a
/// little, following the tilt of the phone.
struct MedalMotion: Equatable {
    /// Degrees: `turn` around the vertical axis, `nod` around the horizontal.
    var turn = Self.restTurn
    var nod = Self.restNod
    /// Degrees per frame at 60 frames a second.
    var speed = 0.0
    var isHeld = false
    private var clock = 0.0

    static let restTurn = -16.0
    static let restNod = -8.0
    private static let tapSpeed = 17.0

    init() {}

    mutating func spin() { speed = Self.tapSpeed }

    /// The finger has moved by `dx` points.
    mutating func drag(_ dx: Double) {
        turn += dx * 0.7
        speed = min(40, max(-40, dx * 0.7))
    }

    /// `tilt`: the phone's lean to the right and towards the viewer, -1…1.
    mutating func step(_ seconds: Double, tilt: (x: Double, y: Double) = (0, 0)) {
        let dt = min(0.05, max(0, seconds))
        clock += dt
        if !isHeld {
            turn += speed * dt * 60
            speed *= pow(0.955, dt * 60)
            if abs(speed) < 1.6 {
                // The nearest turn that shows the face.
                let face = (turn / 360).rounded() * 360
                let home = face + sin(clock * 0.9) * 14 + tilt.x * 35
                turn += (home - turn) * (1 - pow(0.05, dt))
            }
        }
        let home = Self.restNod + sin(clock * 0.7) * 4 + tilt.y * 25
        nod += (home - nod) * (1 - pow(0.15, dt))
    }

    /// Is the face, and not the back, towards the viewer.
    static func showsFace(turn: Double, nod: Double) -> Bool {
        cos(turn * .pi / 180) * cos(nod * .pi / 180) > 0
    }
}

/// The lean of the phone, read while a medal is on the screen. Needs no
/// permission; the simulator has none and gives zero.
@MainActor
final class PhoneTilt {
    static let shared = PhoneTilt()
    private let manager = CMMotionManager()
    private var readers = 0

    func start() {
        readers += 1
        guard readers == 1, manager.isDeviceMotionAvailable else { return }
        manager.deviceMotionUpdateInterval = 1 / 30
        manager.startDeviceMotionUpdates()
    }

    func stop() {
        readers = max(0, readers - 1)
        if readers == 0 { manager.stopDeviceMotionUpdates() }
    }

    var now: (x: Double, y: Double) {
        guard let gravity = manager.deviceMotion?.gravity else { return (0, 0) }
        // A phone in the hand leans back: gravity.y is about -0.7 there.
        return (gravity.x, max(-1, min(1, gravity.y + 0.7)))
    }
}

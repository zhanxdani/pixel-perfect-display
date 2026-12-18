import AVFoundation
import SwiftUI
import UIKit

/// The back camera for one still photo (AVFoundation). The shot is taken in
/// the app, now: there is no way in from the gallery (the owner's decision,
/// docs/ios-native-plan.md, «Отметка похода»).
final class CameraSession: NSObject, AVCapturePhotoCaptureDelegate, @unchecked Sendable {
    enum Failure: Error { case notReady, noData }

    let session = AVCaptureSession()
    private let output = AVCapturePhotoOutput()
    /// Everything that touches the session runs here.
    private let queue = DispatchQueue(label: "com.tourricon.app.battle.camera")
    private var configured = false
    private var waiting: CheckedContinuation<Data, Error>?

    /// Whether the person lets the app use the camera; asks when never asked.
    static func requestAccess() async -> Bool {
        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .authorized: return true
        case .notDetermined: return await AVCaptureDevice.requestAccess(for: .video)
        default: return false
        }
    }

    /// Starts the camera. False: the phone has none (the simulator).
    func start() async -> Bool {
        await withCheckedContinuation { done in
            queue.async {
                if !self.configured { self.configured = self.configure() }
                if self.configured, !self.session.isRunning { self.session.startRunning() }
                done.resume(returning: self.configured)
            }
        }
    }

    func stop() {
        queue.async {
            if self.session.isRunning { self.session.stopRunning() }
        }
    }

    private func configure() -> Bool {
        guard let device = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .back),
              let input = try? AVCaptureDeviceInput(device: device) else { return false }
        session.beginConfiguration()
        defer { session.commitConfiguration() }
        session.sessionPreset = .photo
        guard session.canAddInput(input), session.canAddOutput(output) else { return false }
        session.addInput(input)
        session.addOutput(output)
        return true
    }

    /// Takes a photo: the JPEG as the camera made it.
    func capture() async throws -> Data {
        try await withCheckedThrowingContinuation { done in
            queue.async {
                guard self.waiting == nil, self.configured, self.session.isRunning else {
                    done.resume(throwing: Failure.notReady)
                    return
                }
                self.waiting = done
                // The app is portrait only.
                if let connection = self.output.connection(with: .video), connection.isVideoRotationAngleSupported(90) {
                    connection.videoRotationAngle = 90
                }
                let settings = AVCapturePhotoSettings(format: [AVVideoCodecKey: AVVideoCodecType.jpeg])
                self.output.capturePhoto(with: settings, delegate: self)
            }
        }
    }

    func photoOutput(_ output: AVCapturePhotoOutput, didFinishProcessingPhoto photo: AVCapturePhoto, error: Error?) {
        let data = photo.fileDataRepresentation()
        queue.async {
            let done = self.waiting
            self.waiting = nil
            if let data { done?.resume(returning: data) } else { done?.resume(throwing: error ?? Failure.noData) }
        }
    }
}

/// What the camera sees.
struct CameraPreview: UIViewRepresentable {
    let session: AVCaptureSession

    final class PreviewView: UIView {
        override class var layerClass: AnyClass { AVCaptureVideoPreviewLayer.self }
        var previewLayer: AVCaptureVideoPreviewLayer { layer as! AVCaptureVideoPreviewLayer }
    }

    func makeUIView(context: Context) -> PreviewView {
        let view = PreviewView()
        view.backgroundColor = .black
        view.previewLayer.session = session
        view.previewLayer.videoGravity = .resizeAspectFill
        return view
    }

    func updateUIView(_ uiView: PreviewView, context: Context) {}
}

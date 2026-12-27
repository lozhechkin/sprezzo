import Foundation

#if canImport(UIKit) && canImport(AVFoundation)
import AVFoundation
import SwiftUI
import UIKit

/// Live AVFoundation mirror camera controller for full-length outfit shots and Step 6 Ghost Overlay.
final class MirrorCameraController: NSObject, ObservableObject {
    let session = AVCaptureSession()

    @Published var isAuthorized = false
    @Published var isUsingFrontCamera = false
    @Published var isSessionRunning = false
    @Published var isHardwareCameraAvailable = true

    private let sessionQueue = DispatchQueue(label: "app.sprezzo.camera.session")
    private let photoOutput = AVCapturePhotoOutput()
    private var currentInput: AVCaptureDeviceInput?
    private var captureContinuation: CheckedContinuation<UIImage?, Never>?

    func configureAndStart() {
        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .authorized:
            DispatchQueue.main.async { self.isAuthorized = true }
            setupAndRunSession(front: isUsingFrontCamera)
        case .notDetermined:
            AVCaptureDevice.requestAccess(for: .video) { granted in
                DispatchQueue.main.async { self.isAuthorized = granted }
                if granted {
                    self.setupAndRunSession(front: self.isUsingFrontCamera)
                }
            }
        default:
            DispatchQueue.main.async { self.isAuthorized = false }
        }
    }

    func stop() {
        sessionQueue.async {
            if self.session.isRunning {
                self.session.stopRunning()
                DispatchQueue.main.async { self.isSessionRunning = false }
            }
        }
    }

    func toggleCamera() {
        let nextFront = !isUsingFrontCamera
        DispatchQueue.main.async { self.isUsingFrontCamera = nextFront }
        setupAndRunSession(front: nextFront)
    }

    func capturePhoto() async -> UIImage? {
        guard isSessionRunning else { return nil }
        return await withCheckedContinuation { continuation in
            self.sessionQueue.async {
                self.captureContinuation = continuation
                let settings = AVCapturePhotoSettings()
                self.photoOutput.capturePhoto(with: settings, delegate: self)
            }
        }
    }

    private func setupAndRunSession(front: Bool) {
        sessionQueue.async {
            let position: AVCaptureDevice.Position = front ? .front : .back
            guard let device = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: position)
                    ?? AVCaptureDevice.default(for: .video),
                  let input = try? AVCaptureDeviceInput(device: device)
            else {
                DispatchQueue.main.async {
                    self.isHardwareCameraAvailable = false
                    self.isSessionRunning = false
                }
                return
            }

            self.session.beginConfiguration()
            self.session.sessionPreset = .photo

            if let existing = self.currentInput {
                self.session.removeInput(existing)
            }
            if self.session.canAddInput(input) {
                self.session.addInput(input)
                self.currentInput = input
            }
            if !self.session.outputs.contains(self.photoOutput), self.session.canAddOutput(self.photoOutput) {
                self.session.addOutput(self.photoOutput)
            }

            self.session.commitConfiguration()

            if !self.session.isRunning {
                self.session.startRunning()
            }
            DispatchQueue.main.async {
                self.isHardwareCameraAvailable = true
                self.isSessionRunning = self.session.isRunning
            }
        }
    }
}

extension MirrorCameraController: AVCapturePhotoCaptureDelegate {
    func photoOutput(
        _ output: AVCapturePhotoOutput,
        didFinishProcessingPhoto photo: AVCapturePhoto,
        error: Error?
    ) {
        let image: UIImage?
        if error == nil, let data = photo.fileDataRepresentation() {
            image = UIImage(data: data)
        } else {
            image = nil
        }
        DispatchQueue.main.async {
            self.captureContinuation?.resume(returning: image)
            self.captureContinuation = nil
        }
    }
}

struct CameraPreviewRepresentable: UIViewRepresentable {
    let session: AVCaptureSession

    final class PreviewUIView: UIView {
        override class var layerClass: AnyClass { AVCaptureVideoPreviewLayer.self }
        var previewLayer: AVCaptureVideoPreviewLayer {
            // Safe cast guaranteed by layerClass override
            layer as! AVCaptureVideoPreviewLayer
        }
    }

    func makeUIView(context: Context) -> PreviewUIView {
        let view = PreviewUIView()
        view.previewLayer.session = session
        view.previewLayer.videoGravity = .resizeAspectFill
        return view
    }

    func updateUIView(_ uiView: PreviewUIView, context: Context) {
        if uiView.previewLayer.session !== session {
            uiView.previewLayer.session = session
        }
    }
}
#endif

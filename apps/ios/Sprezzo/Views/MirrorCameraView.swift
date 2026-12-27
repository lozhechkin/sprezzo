import PhotosUI
import SwiftUI

#if canImport(UIKit) && canImport(AVFoundation)
import UIKit

struct MirrorCameraView: View {
    @ObservedObject var store: AppSessionStore
    let beforeLook: LookItem?
    let onClearBeforeLook: () -> Void
    let onLookAnalyzed: (LookItem) -> Void

    @StateObject private var camera = MirrorCameraController()
    @State private var blurFacesBeforeUpload = true
    @State private var occasion = ""
    @State private var ghostOpacity: Double = 0.25
    @State private var countdownSeconds: Int?
    @State private var pickedPhotoItem: PhotosPickerItem?
    @State private var statusNote: String?

    private let occasionPresets = ["Офис", "Ужин", "Прогулка", "Поездка"]

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    cameraPreviewCard

                    if beforeLook != nil {
                        VStack(alignment: .leading, spacing: 6) {
                            HStack {
                                Text("Прозрачность силуэта «До»")
                                    .font(.caption.weight(.medium))
                                    .foregroundStyle(SprezzoTheme.inkMuted)
                                Spacer()
                                Text("\(Int(ghostOpacity * 100))%")
                                    .font(.caption.monospacedDigit())
                                    .foregroundStyle(SprezzoTheme.ink)
                            }
                            Slider(value: $ghostOpacity, in: 0.1...0.5)
                                .tint(SprezzoTheme.brass)
                            Button("Выйти из режима «До → После»", action: onClearBeforeLook)
                                .font(.footnote.weight(.medium))
                                .frame(minHeight: SprezzoTheme.minTouchTarget)
                                .foregroundStyle(SprezzoTheme.inkMuted)
                        }
                        .padding(12)
                        .background(SprezzoTheme.surface)
                        .overlay(
                            RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius)
                                .stroke(SprezzoTheme.brass, lineWidth: 1)
                        )
                    }

                    VStack(alignment: .leading, spacing: 8) {
                        ScrollView(.horizontal, showsIndicators: false) {
                            HStack(spacing: 8) {
                                ForEach(occasionPresets, id: \.self) { preset in
                                    let selected = occasion == preset
                                    Button {
                                        occasion = selected ? "" : preset
                                    } label: {
                                        Text(preset)
                                            .font(.footnote.weight(.medium))
                                            .padding(.horizontal, 14)
                                            .frame(minHeight: SprezzoTheme.minTouchTarget)
                                            .foregroundStyle(selected ? SprezzoTheme.surface : SprezzoTheme.ink)
                                            .background(selected ? SprezzoTheme.ink : SprezzoTheme.surface)
                                            .overlay(
                                                RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius)
                                                    .stroke(selected ? SprezzoTheme.ink : SprezzoTheme.rule, lineWidth: 1)
                                            )
                                            .clipShape(RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius))
                                    }
                                    .buttonStyle(.plain)
                                }
                            }
                        }

                        TextField("Повод (необязательно): встреча, дождь, +12°C", text: $occasion)
                            .padding(12)
                            .frame(minHeight: SprezzoTheme.minTouchTarget)
                            .background(SprezzoTheme.surface)
                            .overlay(
                                RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius)
                                    .stroke(SprezzoTheme.rule, lineWidth: 1)
                            )

                        Toggle(isOn: $blurFacesBeforeUpload) {
                            Text("Скрывать лицо до отправки (on-device)")
                                .font(.subheadline)
                                .foregroundStyle(SprezzoTheme.ink)
                        }
                        .tint(SprezzoTheme.brass)
                        .frame(minHeight: SprezzoTheme.minTouchTarget)
                        .padding(.horizontal, 12)
                        .background(SprezzoTheme.surface)
                        .overlay(
                            RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius)
                                .stroke(SprezzoTheme.rule, lineWidth: 1)
                        )
                    }

                    if let note = statusNote ?? store.errorMessage {
                        Text(note)
                            .font(.footnote)
                            .foregroundStyle(SprezzoTheme.ink)
                            .padding(12)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(SprezzoTheme.surface)
                            .overlay(
                                RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius)
                                    .stroke(SprezzoTheme.brass, lineWidth: 1)
                            )
                    }

                    actionControls
                }
                .padding(16)
            }
            .background(SprezzoTheme.paperBackground)
            .navigationTitle(beforeLook == nil ? "Зеркало" : "До → После")
            .onAppear { camera.configureAndStart() }
            .onDisappear { camera.stop() }
            .onChange(of: pickedPhotoItem) { _, newItem in
                guard let newItem else { return }
                Task { await handlePickedPhoto(newItem) }
            }
        }
    }

    private var cameraPreviewCard: some View {
        ZStack {
            if camera.isAuthorized && camera.isHardwareCameraAvailable {
                CameraPreviewRepresentable(session: camera.session)
            } else {
                Rectangle()
                    .fill(SprezzoTheme.surface)
                    .overlay {
                        VStack(spacing: 8) {
                            Image(systemName: "camera")
                                .font(.title2)
                                .foregroundStyle(SprezzoTheme.inkMuted)
                            Text(camera.isHardwareCameraAvailable ? "Разреши доступ к камере в Настройках" : "Камера недоступна — выбери фото ниже")
                                .font(.footnote)
                                .foregroundStyle(SprezzoTheme.inkMuted)
                                .multilineTextAlignment(.center)
                                .padding(.horizontal, 20)
                        }
                    }
            }

            // Step 6 Ghost Overlay of the previous look
            if let before = beforeLook,
               let firstPath = before.photoUrls.first,
               let url = store.apiClient.fullMediaURL(for: firstPath) {
                AsyncImage(url: url) { phase in
                    if case .success(let image) = phase {
                        image
                            .resizable()
                            .scaledToFill()
                            .opacity(ghostOpacity)
                            .allowsHitTesting(false)
                    }
                }
            }

            // Minimal 1px framing guides (full-length silhouette cues)
            RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius)
                .stroke(beforeLook == nil ? SprezzoTheme.rule : SprezzoTheme.brass, lineWidth: 1.5)
                .padding(14)
                .allowsHitTesting(false)

            if let sec = countdownSeconds {
                Text("\(sec)")
                    .font(.system(size: 64, weight: .semibold).monospacedDigit())
                    .foregroundStyle(SprezzoTheme.surface)
                    .padding(24)
                    .background(SprezzoTheme.ink)
                    .clipShape(RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius))
            }
        }
        .frame(maxWidth: .infinity)
        .frame(height: 410)
        .clipShape(RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius))
        .overlay(
            RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius)
                .stroke(SprezzoTheme.rule, lineWidth: 1)
        )
    }

    private var actionControls: some View {
        VStack(spacing: 10) {
            HStack(spacing: 10) {
                Button {
                    Task { await captureAndAnalyze(withDelay: false) }
                } label: {
                    Text(store.isBusy ? "Анализирую…" : "Снять образ")
                        .font(.subheadline.weight(.semibold))
                        .frame(maxWidth: .infinity, minHeight: SprezzoTheme.minTouchTarget)
                }
                .buttonStyle(.borderedProminent)
                .tint(SprezzoTheme.ink)
                .disabled(store.isBusy || !camera.isSessionRunning || countdownSeconds != nil)

                Button {
                    Task { await captureAndAnalyze(withDelay: true) }
                } label: {
                    Text("3 сек")
                        .font(.subheadline.weight(.medium).monospacedDigit())
                        .padding(.horizontal, 14)
                        .frame(minHeight: SprezzoTheme.minTouchTarget)
                }
                .buttonStyle(.bordered)
                .tint(SprezzoTheme.ink)
                .disabled(store.isBusy || !camera.isSessionRunning || countdownSeconds != nil)

                Button {
                    camera.toggleCamera()
                } label: {
                    Image(systemName: "arrow.triangle.2.circlepath.camera")
                        .frame(width: SprezzoTheme.minTouchTarget, height: SprezzoTheme.minTouchTarget)
                }
                .buttonStyle(.bordered)
                .tint(SprezzoTheme.ink)
                .disabled(!camera.isHardwareCameraAvailable)
            }

            PhotosPicker(selection: $pickedPhotoItem, matching: .images) {
                Text("Или выбрать фото из медиатеки")
                    .font(.footnote.weight(.medium))
                    .frame(maxWidth: .infinity, minHeight: SprezzoTheme.minTouchTarget)
                    .foregroundStyle(SprezzoTheme.ink)
                    .background(SprezzoTheme.surface)
                    .overlay(
                        RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius)
                            .stroke(SprezzoTheme.rule, lineWidth: 1)
                    )
                    .clipShape(RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius))
            }
            .disabled(store.isBusy)
        }
    }

    private func captureAndAnalyze(withDelay: Bool) async {
        statusNote = nil
        if withDelay {
            for tick in [3, 2, 1] {
                countdownSeconds = tick
                try? await Task.sleep(nanoseconds: 1_000_000_000)
            }
            countdownSeconds = nil
        }

        guard let rawImage = await camera.capturePhoto() else {
            statusNote = "Не удалось снять кадр. Попробуй выбрать фото из медиатеки."
            return
        }
        await sanitizeAndSubmit(image: rawImage)
    }

    private func handlePickedPhoto(_ item: PhotosPickerItem) async {
        statusNote = nil
        defer { pickedPhotoItem = nil }
        guard let data = try? await item.loadTransferable(type: Data.self),
              let image = UIImage(data: data)
        else {
            statusNote = "Не удалось прочитать выбранное фото."
            return
        }
        await sanitizeAndSubmit(image: image)
    }

    private func sanitizeAndSubmit(image: UIImage) async {
        guard let processed = ImagePrivacyProcessor.prepareForUpload(
            image: image,
            blurFaces: blurFacesBeforeUpload
        ) else {
            statusNote = "Не удалось подготовить фото без EXIF."
            return
        }

        if let look = await store.analyzeCapturedPhoto(
            jpegData: processed.jpegData,
            width: processed.width,
            height: processed.height,
            occasion: occasion,
            beforeLookId: beforeLook?.lookId
        ) {
            onLookAnalyzed(look)
        }
    }
}
#else
struct MirrorCameraView: View {
    @ObservedObject var store: AppSessionStore
    let beforeLook: LookItem?
    let onClearBeforeLook: () -> Void
    let onLookAnalyzed: (LookItem) -> Void

    var body: some View {
        Text("Камера зеркала доступна на iPhone (iOS 17+).")
            .padding(16)
    }
}
#endif

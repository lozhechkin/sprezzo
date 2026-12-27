import Foundation

/// Framing coverage detected strictly on-device by Apple Vision.
enum ArchiveFraming: String, Codable, Equatable {
    case fullBody = "full_body"
    case threeQuarter = "three_quarter"

    var labelRu: String {
        switch self {
        case .fullBody: return "В полный рост"
        case .threeQuarter: return "3/4 образа"
        }
    }
}

/// Time-range presets for scanning the user's local Apple Photos archive.
enum ArchiveRangePreset: Int, CaseIterable, Identifiable {
    case days30 = 30
    case days90 = 90
    case months6 = 180
    case year1 = 365

    var id: Int { rawValue }

    var labelRu: String {
        switch self {
        case .days30: return "30 дн"
        case .days90: return "90 дн"
        case .months6: return "6 мес"
        case .year1: return "1 год"
        }
    }

    func startDate(relativeTo now: Date = Date()) -> Date {
        Calendar.current.date(byAdding: .day, value: -rawValue, to: now) ?? now
    }
}

struct ArchiveScanProgress: Equatable {
    var scannedCount: Int = 0
    var totalCount: Int = 0
    var foundCount: Int = 0
    var isScanning: Bool = false

    var fraction: Double {
        guard totalCount > 0 else { return 0 }
        return min(1.0, Double(scannedCount) / Double(totalCount))
    }
}

struct OutfitCandidate: Identifiable, Equatable {
    let id: String // PHAsset.localIdentifier (never leaves the device)
    let capturedAt: Date?
    let capturedDateString: String? // YYYY-MM-DD (no time, no GPS)
    let framing: ArchiveFraming
    let score: Double
    let pixelWidth: Int
    let pixelHeight: Int
}

/// Pure, deterministic heuristics for selecting outfit photos from a personal camera roll.
enum OutfitArchiveScoring {
    static func formatDateOnly(_ date: Date?) -> String? {
        guard let date else { return nil }
        let formatter = DateFormatter()
        formatter.calendar = Calendar(identifier: .gregorian)
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = TimeZone(secondsFromGMT: 0)
        formatter.dateFormat = "yyyy-MM-dd"
        return formatter.string(from: date)
    }

    static func evaluatePose(
        humanCount: Int,
        primaryBodyHeightRatio: Double,
        hasUpperTorso: Bool,
        hasHips: Bool,
        hasKnees: Bool,
        hasAnkles: Bool
    ) -> (framing: ArchiveFraming, score: Double)? {
        // Reject photos with no people or busy crowd/group shots (>2 people)
        guard humanCount >= 1, humanCount <= 2 else { return nil }
        // Person must occupy enough vertical height to inspect outfit fit and proportions
        guard primaryBodyHeightRatio >= 0.36 else { return nil }
        // Must see at least upper torso + hips (rejects close-up portraits & documents)
        guard hasUpperTorso, hasHips else { return nil }

        let soloBonus = humanCount == 1 ? 0.12 : 0.0
        let coverageBonus = min(0.14, max(0.0, (primaryBodyHeightRatio - 0.36) * 0.25))

        if hasAnkles {
            let score = min(1.0, 0.74 + soloBonus + coverageBonus)
            return (.fullBody, score)
        }
        if hasKnees {
            let score = min(0.84, 0.56 + soloBonus + coverageBonus)
            return (.threeQuarter, score)
        }
        return nil
    }

    /// Collapses rapid mirror-selfie bursts taken within `windowSeconds` into the single highest-scoring shot.
    static func deduplicateBurst(
        _ candidates: [OutfitCandidate],
        windowSeconds: TimeInterval = 180
    ) -> [OutfitCandidate] {
        let sorted = candidates.sorted { ($0.capturedAt ?? .distantPast) > ($1.capturedAt ?? .distantPast) }
        var kept: [OutfitCandidate] = []
        for candidate in sorted {
            guard let last = kept.last,
                  let lastDate = last.capturedAt,
                  let curDate = candidate.capturedAt,
                  abs(lastDate.timeIntervalSince(curDate)) <= windowSeconds
            else {
                kept.append(candidate)
                continue
            }
            if candidate.score > last.score {
                kept[kept.count - 1] = candidate
            }
        }
        return kept
    }
}

#if canImport(UIKit) && canImport(Photos) && canImport(Vision)
import Photos
import UIKit
import Vision

/// 100% on-device Apple Photos + Vision outfit archive finder.
/// Zero photos leave the iPhone during scanning; only user-selected assets are fetched
/// at full resolution and sanitized through `ImagePrivacyProcessor` prior to upload.
@MainActor
final class PhotoArchiveScanner: ObservableObject {
    @Published private(set) var authorizationStatus: PHAuthorizationStatus
    @Published private(set) var progress = ArchiveScanProgress()
    @Published private(set) var candidates: [OutfitCandidate] = []
    @Published private(set) var thumbnails: [String: UIImage] = [:]

    private var scanTask: Task<Void, Never>?

    init() {
        self.authorizationStatus = PHPhotoLibrary.authorizationStatus(for: .readWrite)
    }

    var hasUsablePhotoAccess: Bool {
        authorizationStatus == .authorized || authorizationStatus == .limited
    }

    func requestAccess() async -> PHAuthorizationStatus {
        let status = await PHPhotoLibrary.requestAuthorization(for: .readWrite)
        self.authorizationStatus = status
        return status
    }

    func cancelScan() {
        scanTask?.cancel()
        scanTask = nil
        progress.isScanning = false
    }

    func scan(range: ArchiveRangePreset, maxAssetsToInspect: Int = 350) {
        cancelScan()
        candidates = []
        thumbnails = [:]

        let startDate = range.startDate()
        scanTask = Task { [weak self] in
            guard let self else { return }
            let status = await self.requestAccess()
            guard status == .authorized || status == .limited else {
                self.progress = ArchiveScanProgress()
                return
            }

            let fetchOptions = PHFetchOptions()
            fetchOptions.sortDescriptors = [NSSortDescriptor(key: "creationDate", ascending: false)]
            fetchOptions.predicate = NSPredicate(
                format: "mediaType == %d AND creationDate >= %@",
                PHAssetMediaType.image.rawValue,
                startDate as NSDate
            )
            fetchOptions.fetchLimit = maxAssetsToInspect

            let fetched = PHAsset.fetchAssets(with: fetchOptions)
            var assets: [PHAsset] = []
            assets.reserveCapacity(fetched.count)
            fetched.enumerateObjects { asset, _, _ in
                // Skip screenshots and tiny images upfront without decoding pixels
                guard !asset.mediaSubtypes.contains(.photoScreenshot),
                      asset.pixelWidth >= 480,
                      asset.pixelHeight >= 600
                else { return }
                assets.append(asset)
            }

            self.progress = ArchiveScanProgress(
                scannedCount: 0,
                totalCount: assets.count,
                foundCount: 0,
                isScanning: true
            )

            var rawMatches: [OutfitCandidate] = []
            let imageManager = PHCachingImageManager()
            let thumbSize = CGSize(width: 512, height: 512)
            let reqOptions = PHImageRequestOptions()
            reqOptions.deliveryMode = .fastFormat
            reqOptions.resizeMode = .fast
            reqOptions.isNetworkAccessAllowed = false // Never pull iCloud originals during scanning
            reqOptions.isSynchronous = false

            for (index, asset) in assets.enumerated() {
                if Task.isCancelled { break }

                if let thumb = await Self.requestImage(
                    manager: imageManager,
                    asset: asset,
                    targetSize: thumbSize,
                    contentMode: .aspectFit,
                    options: reqOptions
                ), let cgImage = thumb.cgImage {
                    let result = await Task.detached(priority: .userInitiated) {
                        Self.detectOutfitPose(in: cgImage)
                    }.value

                    if let (framing, score) = result {
                        let candidate = OutfitCandidate(
                            id: asset.localIdentifier,
                            capturedAt: asset.creationDate,
                            capturedDateString: OutfitArchiveScoring.formatDateOnly(asset.creationDate),
                            framing: framing,
                            score: score,
                            pixelWidth: asset.pixelWidth,
                            pixelHeight: asset.pixelHeight
                        )
                        rawMatches.append(candidate)
                        self.thumbnails[candidate.id] = thumb
                        self.candidates = OutfitArchiveScoring.deduplicateBurst(rawMatches)
                    }
                }

                self.progress = ArchiveScanProgress(
                    scannedCount: index + 1,
                    totalCount: assets.count,
                    foundCount: self.candidates.count,
                    isScanning: true
                )
            }

            self.candidates = OutfitArchiveScoring.deduplicateBurst(rawMatches)
            self.progress = ArchiveScanProgress(
                scannedCount: assets.count,
                totalCount: assets.count,
                foundCount: self.candidates.count,
                isScanning: false
            )
        }
    }

    /// Loads the full-resolution UIImage ONLY for a user-selected candidate right before privacy sanitization.
    func loadFullImageForUpload(assetId: String) async -> UIImage? {
        let fetched = PHAsset.fetchAssets(withLocalIdentifiers: [assetId], options: nil)
        guard let asset = fetched.firstObject else { return nil }
        let options = PHImageRequestOptions()
        options.deliveryMode = .highQualityFormat
        options.resizeMode = .exact
        options.isNetworkAccessAllowed = true
        options.isSynchronous = false
        return await Self.requestImage(
            manager: PHImageManager.default(),
            asset: asset,
            targetSize: CGSize(width: 1600, height: 1600),
            contentMode: .aspectFit,
            options: options
        )
    }

    private static func requestImage(
        manager: PHImageManager,
        asset: PHAsset,
        targetSize: CGSize,
        contentMode: PHImageContentMode,
        options: PHImageRequestOptions
    ) async -> UIImage? {
        await withCheckedContinuation { continuation in
            var resumed = false
            manager.requestImage(
                for: asset,
                targetSize: targetSize,
                contentMode: contentMode,
                options: options
            ) { image, info in
                guard !resumed else { return }
                let isDegraded = (info?[PHImageResultIsDegradedKey] as? Bool) ?? false
                if options.deliveryMode == .highQualityFormat && isDegraded {
                    return
                }
                resumed = true
                continuation.resume(returning: image)
            }
        }
    }

    private nonisolated static func detectOutfitPose(in cgImage: CGImage) -> (ArchiveFraming, Double)? {
        let humanRectReq = VNDetectHumanRectanglesRequest()
        humanRectReq.upperBodyOnly = false
        let bodyPoseReq = VNDetectHumanBodyPoseRequest()

        let handler = VNImageRequestHandler(cgImage: cgImage, options: [:])
        do {
            try handler.perform([humanRectReq, bodyPoseReq])
        } catch {
            return nil
        }

        let humanRects = humanRectReq.results ?? []
        let poses = bodyPoseReq.results ?? []
        let humanCount = max(humanRects.count, poses.count)
        guard let primaryPose = poses.first else { return nil }

        let primaryBodyHeight = humanRects.map { Double($0.boundingBox.height) }.max() ?? 0.55

        func hasPoint(_ joint: VNHumanBodyPoseObservation.JointName, minConf: Float = 0.28) -> Bool {
            guard let pt = try? primaryPose.recognizedPoint(joint) else { return false }
            return pt.confidence >= minConf
        }

        let hasUpperTorso = hasPoint(.neck) || hasPoint(.leftShoulder) || hasPoint(.rightShoulder)
        let hasHips = hasPoint(.leftHip) || hasPoint(.rightHip) || hasPoint(.root)
        let hasKnees = hasPoint(.leftKnee) || hasPoint(.rightKnee)
        let hasAnkles = hasPoint(.leftAnkle) || hasPoint(.rightAnkle)

        return OutfitArchiveScoring.evaluatePose(
            humanCount: humanCount,
            primaryBodyHeightRatio: primaryBodyHeight,
            hasUpperTorso: hasUpperTorso,
            hasHips: hasHips,
            hasKnees: hasKnees,
            hasAnkles: hasAnkles
        )
    }
}
#endif

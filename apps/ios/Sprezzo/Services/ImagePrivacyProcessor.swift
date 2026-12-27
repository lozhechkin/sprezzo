import Foundation

#if canImport(UIKit) && canImport(Vision) && canImport(CoreImage)
import CoreImage
import CoreImage.CIFilterBuiltins
import UIKit
import Vision

/// On-device privacy pre-processor executed strictly BEFORE any network upload:
/// 1. Normalizes orientation and scales long edge to <= 1600px.
/// 2. Optionally blurs detected face regions via Apple Vision + CoreImage.
/// 3. Re-encodes clean JPEG without EXIF, GPS, or camera metadata.
enum ImagePrivacyProcessor {
    struct ProcessedPhoto {
        let jpegData: Data
        let width: Int
        let height: Int
        let facesBlurred: Int
    }

    static func prepareForUpload(
        image: UIImage,
        blurFaces: Bool = true,
        maxLongEdge: CGFloat = 1600,
        compressionQuality: CGFloat = 0.84
    ) -> ProcessedPhoto? {
        let normalized = normalizeAndResize(image: image, maxLongEdge: maxLongEdge)
        guard let cgImage = normalized.cgImage else { return nil }

        let (finalImage, faceCount): (UIImage, Int) = blurFaces
            ? blurDetectedFaces(in: cgImage, scale: normalized.scale)
            : (normalized, 0)

        guard let cleanJpeg = finalImage.jpegData(compressionQuality: compressionQuality) else {
            return nil
        }
        return ProcessedPhoto(
            jpegData: cleanJpeg,
            width: Int(finalImage.size.width * finalImage.scale),
            height: Int(finalImage.size.height * finalImage.scale),
            facesBlurred: faceCount
        )
    }

    private static func normalizeAndResize(image: UIImage, maxLongEdge: CGFloat) -> UIImage {
        let longEdge = max(image.size.width, image.size.height)
        let ratio = longEdge > maxLongEdge ? (maxLongEdge / longEdge) : 1.0
        let targetSize = CGSize(
            width: floor(image.size.width * ratio),
            height: floor(image.size.height * ratio)
        )
        let format = UIGraphicsImageRendererFormat.default()
        format.scale = 1.0
        let renderer = UIGraphicsImageRenderer(size: targetSize, format: format)
        return renderer.image { _ in
            image.draw(in: CGRect(origin: .zero, size: targetSize))
        }
    }

    private static func blurDetectedFaces(in cgImage: CGImage, scale: CGFloat) -> (UIImage, Int) {
        let request = VNDetectFaceRectanglesRequest()
        let handler = VNImageRequestHandler(cgImage: cgImage, options: [:])
        do {
            try handler.perform([request])
        } catch {
            return (UIImage(cgImage: cgImage, scale: scale, orientation: .up), 0)
        }

        let observations = request.results ?? []
        guard !observations.isEmpty else {
            return (UIImage(cgImage: cgImage, scale: scale, orientation: .up), 0)
        }

        let ciInput = CIImage(cgImage: cgImage)
        let extent = ciInput.extent
        let blurFilter = CIFilter.gaussianBlur()
        blurFilter.inputImage = ciInput.clampedToExtent()
        blurFilter.radius = Float(max(18.0, min(extent.width, extent.height) * 0.035))
        guard let blurredFull = blurFilter.outputImage?.cropped(to: extent) else {
            return (UIImage(cgImage: cgImage, scale: scale, orientation: .up), 0)
        }

        var composited = ciInput
        for face in observations {
            let box = CGRect(
                x: face.boundingBox.origin.x * extent.width,
                y: face.boundingBox.origin.y * extent.height,
                width: face.boundingBox.size.width * extent.width,
                height: face.boundingBox.size.height * extent.height
            ).insetBy(dx: -face.boundingBox.size.width * extent.width * 0.12,
                      dy: -face.boundingBox.size.height * extent.height * 0.12)
             .intersection(extent)

            let facePatch = blurredFull.cropped(to: box)
            composited = facePatch.composited(over: composited)
        }

        let context = CIContext(options: nil)
        guard let outputCG = context.createCGImage(composited, from: extent) else {
            return (UIImage(cgImage: cgImage, scale: scale, orientation: .up), 0)
        }
        return (UIImage(cgImage: outputCG, scale: scale, orientation: .up), observations.count)
    }
}
#endif

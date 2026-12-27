import ImageIO
import UIKit
import UniformTypeIdentifiers
import XCTest
@testable import Sprezzo

final class ImagePrivacyProcessorTests: XCTestCase {
    func testPrepareForUploadStripsExifGpsAndResizesLargeImage() throws {
        // 1. Render a 2400x3200 synthetic portrait image
        let format = UIGraphicsImageRendererFormat.default()
        format.scale = 1.0
        let sourceSize = CGSize(width: 2400, height: 3200)
        let renderer = UIGraphicsImageRenderer(size: sourceSize, format: format)
        let rendered = renderer.image { ctx in
            UIColor(red: 0.95, green: 0.92, blue: 0.86, alpha: 1.0).setFill()
            ctx.fill(CGRect(origin: .zero, size: sourceSize))
            UIColor(red: 0.14, green: 0.16, blue: 0.24, alpha: 1.0).setFill()
            ctx.fill(CGRect(x: 700, y: 600, width: 1000, height: 1800))
        }
        guard let cgImage = rendered.cgImage else {
            XCTFail("Expected CGImage")
            return
        }

        // 2. Encode JPEG with real EXIF + GPS metadata via ImageIO
        let mutableData = NSMutableData()
        guard let dest = CGImageDestinationCreateWithData(
            mutableData,
            UTType.jpeg.identifier as CFString,
            1,
            nil
        ) else {
            XCTFail("Failed to create CGImageDestination")
            return
        }
        let metadata: [CFString: Any] = [
            kCGImagePropertyGPSDictionary: [
                kCGImagePropertyGPSLatitude: 48.2082,
                kCGImagePropertyGPSLatitudeRef: "N",
                kCGImagePropertyGPSLongitude: 16.3738,
                kCGImagePropertyGPSLongitudeRef: "E",
            ],
            kCGImagePropertyExifDictionary: [
                kCGImagePropertyExifUserComment: "secret-gps-camera-marker",
            ],
        ]
        CGImageDestinationAddImage(dest, cgImage, metadata as CFDictionary)
        XCTAssertTrue(CGImageDestinationFinalize(dest))

        let dirtyJpeg = mutableData as Data
        let dirtySource = try XCTUnwrap(CGImageSourceCreateWithData(dirtyJpeg as CFData, nil))
        let dirtyProps = try XCTUnwrap(CGImageSourceCopyPropertiesAtIndex(dirtySource, 0, nil) as? [CFString: Any])
        XCTAssertNotNil(dirtyProps[kCGImagePropertyGPSDictionary], "Precondition: input JPEG must have GPS")
        XCTAssertNotNil(dirtyProps[kCGImagePropertyExifDictionary], "Precondition: input JPEG must have EXIF")

        // 3. Process with ImagePrivacyProcessor (on-device strip + resize + Vision face pass)
        let inputImage = try XCTUnwrap(UIImage(data: dirtyJpeg))
        let processed = try XCTUnwrap(
            ImagePrivacyProcessor.prepareForUpload(
                image: inputImage,
                blurFaces: true,
                maxLongEdge: 1600,
                compressionQuality: 0.84
            )
        )

        // 4. Verify valid JPEG, bounded dimensions, and complete EXIF/GPS removal
        XCTAssertGreaterThan(processed.jpegData.count, 1000)
        XCTAssertEqual(processed.jpegData[0], 0xFF)
        XCTAssertEqual(processed.jpegData[1], 0xD8)
        XCTAssertLessThanOrEqual(processed.width, 1600)
        XCTAssertLessThanOrEqual(processed.height, 1600)
        XCTAssertEqual(processed.width, 1200)
        XCTAssertEqual(processed.height, 1600)

        let cleanSource = try XCTUnwrap(CGImageSourceCreateWithData(processed.jpegData as CFData, nil))
        let cleanProps = try XCTUnwrap(CGImageSourceCopyPropertiesAtIndex(cleanSource, 0, nil) as? [CFString: Any])
        XCTAssertNil(cleanProps[kCGImagePropertyGPSDictionary], "GPS metadata must be stripped before upload")
        if let cleanTiff = cleanProps[kCGImagePropertyTIFFDictionary] as? [CFString: Any] {
            let allowedNonPrivateTiff: Set<CFString> = [
                kCGImagePropertyTIFFOrientation,
                kCGImagePropertyTIFFResolutionUnit,
                kCGImagePropertyTIFFXResolution,
                kCGImagePropertyTIFFYResolution,
            ]
            for key in cleanTiff.keys {
                XCTAssertTrue(
                    allowedNonPrivateTiff.contains(key),
                    "Unexpected TIFF key leaked into upload payload: \(key)"
                )
            }
            XCTAssertNil(cleanTiff[kCGImagePropertyTIFFMake])
            XCTAssertNil(cleanTiff[kCGImagePropertyTIFFModel])
            XCTAssertNil(cleanTiff[kCGImagePropertyTIFFSoftware])
            XCTAssertNil(cleanTiff[kCGImagePropertyTIFFDateTime])
        }

        // ImageIO may synthesize only basic geometric/color-space fields from the JPEG SOF header
        if let cleanExif = cleanProps[kCGImagePropertyExifDictionary] as? [CFString: Any] {
            let allowedNonPrivateKeys: Set<CFString> = [
                kCGImagePropertyExifColorSpace,
                kCGImagePropertyExifPixelXDimension,
                kCGImagePropertyExifPixelYDimension,
            ]
            for key in cleanExif.keys {
                XCTAssertTrue(
                    allowedNonPrivateKeys.contains(key),
                    "Unexpected EXIF key leaked into upload payload: \(key)"
                )
            }
            XCTAssertNil(cleanExif[kCGImagePropertyExifUserComment])
            XCTAssertNil(cleanExif[kCGImagePropertyExifDateTimeOriginal])
        }

        let cleanLatin1 = String(data: processed.jpegData, encoding: .isoLatin1) ?? ""
        XCTAssertFalse(cleanLatin1.contains("secret-gps-camera-marker"))
    }
}

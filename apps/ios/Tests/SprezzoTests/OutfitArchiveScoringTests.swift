import XCTest
@testable import Sprezzo

final class OutfitArchiveScoringTests: XCTestCase {
    func testFullBodySoloPoseScoresHighest() {
        let result = OutfitArchiveScoring.evaluatePose(
            humanCount: 1,
            primaryBodyHeightRatio: 0.72,
            hasUpperTorso: true,
            hasHips: true,
            hasKnees: true,
            hasAnkles: true
        )
        XCTAssertNotNil(result)
        XCTAssertEqual(result?.framing, .fullBody)
        XCTAssertGreaterThan(result?.score ?? 0, 0.85)
    }

    func testThreeQuarterPoseAcceptedWhenKneesVisible() {
        let result = OutfitArchiveScoring.evaluatePose(
            humanCount: 1,
            primaryBodyHeightRatio: 0.58,
            hasUpperTorso: true,
            hasHips: true,
            hasKnees: true,
            hasAnkles: false
        )
        XCTAssertNotNil(result)
        XCTAssertEqual(result?.framing, .threeQuarter)
    }

    func testRejectsCloseUpPortraitsAndCrowds() {
        // Close-up portrait without knees/ankles
        XCTAssertNil(
            OutfitArchiveScoring.evaluatePose(
                humanCount: 1,
                primaryBodyHeightRatio: 0.65,
                hasUpperTorso: true,
                hasHips: false,
                hasKnees: false,
                hasAnkles: false
            )
        )
        // Crowd photo (>2 people)
        XCTAssertNil(
            OutfitArchiveScoring.evaluatePose(
                humanCount: 4,
                primaryBodyHeightRatio: 0.70,
                hasUpperTorso: true,
                hasHips: true,
                hasKnees: true,
                hasAnkles: true
            )
        )
        // Person too distant (< 0.36 frame height)
        XCTAssertNil(
            OutfitArchiveScoring.evaluatePose(
                humanCount: 1,
                primaryBodyHeightRatio: 0.22,
                hasUpperTorso: true,
                hasHips: true,
                hasKnees: true,
                hasAnkles: true
            )
        )
    }

    func testDeduplicateBurstKeepsBestShotWithinThreeMinuteWindow() {
        let base = Date(timeIntervalSince1970: 1_760_000_000)
        let weakShot = OutfitCandidate(
            id: "a1",
            capturedAt: base,
            capturedDateString: "2025-10-09",
            framing: .threeQuarter,
            score: 0.64,
            pixelWidth: 1080,
            pixelHeight: 1440
        )
        let bestShot = OutfitCandidate(
            id: "a2",
            capturedAt: base.addingTimeInterval(45),
            capturedDateString: "2025-10-09",
            framing: .fullBody,
            score: 0.94,
            pixelWidth: 1080,
            pixelHeight: 1440
        )
        let separateDayShot = OutfitCandidate(
            id: "b1",
            capturedAt: base.addingTimeInterval(3600 * 24),
            capturedDateString: "2025-10-10",
            framing: .fullBody,
            score: 0.88,
            pixelWidth: 1080,
            pixelHeight: 1440
        )

        let deduped = OutfitArchiveScoring.deduplicateBurst([weakShot, bestShot, separateDayShot])
        XCTAssertEqual(deduped.count, 2)
        XCTAssertEqual(Set(deduped.map(\.id)), Set(["a2", "b1"]))
    }

    func testAnalyzeLookResponseDecodesArchiveFields() throws {
        let json = """
        {
          "look": {
            "lookId": "look_123",
            "createdAt": "2026-12-27T05:00:00Z",
            "occasion": "архив · 2026-11-12",
            "status": "scored",
            "score": 8,
            "anchorLookIds": [],
            "photoUrls": ["/media/t1/p1?exp=1&sig=abc"],
            "review": {
              "confidence": "high",
              "comparison": "Strong proportions",
              "whatWorks": "Clean blazer silhouette",
              "mainConstraint": { "kind": "fact", "text": "Slightly long hem" },
              "actionableProbe": "Try dark suede loafers"
            }
          },
          "items": [],
          "dedupHit": false,
          "beforeLookId": null,
          "importMode": "archive",
          "capturedDate": "2026-11-12",
          "remainingHourlyQuota": 4
        }
        """.data(using: .utf8)!

        let decoded = try JSONDecoder().decode(AnalyzeLookResponse.self, from: json)
        XCTAssertEqual(decoded.look.lookId, "look_123")
        XCTAssertEqual(decoded.importMode, .archive)
        XCTAssertEqual(decoded.capturedDate, "2026-11-12")
        XCTAssertEqual(decoded.remainingHourlyQuota, 4)
    }
}

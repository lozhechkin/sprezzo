import Foundation
import XCTest
@testable import Sprezzo

private final class StubURLProtocol: URLProtocol {
    static var handler: ((URLRequest, Data?) throws -> (Int, Data))?

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        guard let handler = Self.handler else {
            client?.urlProtocol(self, didFailWithError: URLError(.badServerResponse))
            return
        }
        let bodyData = Self.readBody(from: request)
        do {
            let (statusCode, data) = try handler(request, bodyData)
            let response = HTTPURLResponse(
                url: request.url!,
                statusCode: statusCode,
                httpVersion: "HTTP/1.1",
                headerFields: ["Content-Type": "application/json"]
            )!
            client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: data)
            client?.urlProtocolDidFinishLoading(self)
        } catch {
            client?.urlProtocol(self, didFailWithError: error)
        }
    }

    override func stopLoading() {}

    private static func readBody(from request: URLRequest) -> Data? {
        if let body = request.httpBody { return body }
        guard let stream = request.httpBodyStream else { return nil }
        stream.open()
        defer { stream.close() }
        var result = Data()
        let bufferSize = 4096
        let buffer = UnsafeMutablePointer<UInt8>.allocate(capacity: bufferSize)
        defer { buffer.deallocate() }
        while stream.hasBytesAvailable {
            let read = stream.read(buffer, maxLength: bufferSize)
            if read <= 0 { break }
            result.append(buffer, count: read)
        }
        return result.isEmpty ? nil : result
    }
}

@MainActor
final class SprezzoAPIClientAndSessionTests: XCTestCase {
    private func makeStubbedSession() -> URLSession {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubURLProtocol.self]
        return URLSession(configuration: config)
    }

    override func tearDown() {
        StubURLProtocol.handler = nil
        KeychainStore.deleteToken()
        super.tearDown()
    }

    func testFullSessionLifecycleThroughInviteConsentAnalyzeAskAndDelete() async throws {
        var legalAccepted = false
        var confirmedItemIds: Set<String> = []
        var capturedAuthHeaders: [String] = []

        StubURLProtocol.handler = { req, bodyData in
            let path = req.url?.path ?? ""
            let method = req.httpMethod ?? "GET"
            if let auth = req.value(forHTTPHeaderField: "Authorization") {
                capturedAuthHeaders.append(auth)
            }

            switch (method, path) {
            case ("POST", "/api/auth/apple"):
                let payload = """
                {
                  "token": "spz1.mockpayload.mocksig",
                  "expiresAt": "2027-01-03T00:00:00Z",
                  "locale": "ru",
                  "legalAccepted": false,
                  "legalVersionRequired": "2026-12-16",
                  "inviteRequired": true
                }
                """
                return (200, Data(payload.utf8))

            case ("POST", "/api/me/invites/redeem"):
                return (200, Data(#"{"ok":true,"inviteCode":"SPZ-IOS-1"}"#.utf8))

            case ("GET", "/api/me/profile"):
                let payload = """
                {
                  "locale": "ru",
                  "localeExplicit": true,
                  "plan": "free",
                  "inviteQuota": 3,
                  "inviteCodeUsed": "SPZ-IOS-1",
                  "legalVersionRequired": "2026-12-16",
                  "legalAccepted": \(legalAccepted ? "true" : "false"),
                  "legalAcceptedAt": \(legalAccepted ? "\"2026-12-27T06:00:00Z\"" : "null")
                }
                """
                return (200, Data(payload.utf8))

            case ("POST", "/api/me/consent"):
                legalAccepted = true
                return (200, Data(#"{"ok":true,"legalVersion":"2026-12-16","legalAcceptedAt":"2026-12-27T06:00:00Z"}"#.utf8))

            case ("GET", "/api/me/looks"):
                return (200, Data(#"{"looks":[]}"#.utf8))

            case ("GET", "/api/me/wardrobe"):
                let confirmed = confirmedItemIds.contains("itm_1") ? "true" : "false"
                let payload = """
                {
                  "items": [
                    {
                      "itemId": "itm_1",
                      "code": "JCKT-001",
                      "category": "jacket",
                      "title": "Тёмно-синий блейзер",
                      "color": "navy",
                      "fabric": "wool",
                      "confirmedByUser": \(confirmed),
                      "wearCount": 2
                    }
                  ]
                }
                """
                return (200, Data(payload.utf8))

            case ("POST", "/api/me/looks/analyze"):
                let bodyText = bodyData.flatMap { String(data: $0, encoding: .utf8) } ?? ""
                XCTAssertTrue(bodyText.contains("imageBase64Jpeg"))
                let payload = """
                {
                  "look": {
                    "lookId": "look_99",
                    "createdAt": "2026-12-27T06:10:00Z",
                    "occasion": "Офис",
                    "status": "scored",
                    "score": 8,
                    "anchorLookIds": [],
                    "photoUrls": ["/media/t1/p99?exp=999&sig=ok"],
                    "review": {
                      "confidence": "high",
                      "comparison": "Собранный силуэт",
                      "whatWorks": "Хорошая вертикаль пиджака и брюк",
                      "mainConstraint": { "kind": "fact", "text": "Обувь слегка тяжеловесна" },
                      "actionableProbe": "Попробуй тёмно-коричневые замшевые лоферы"
                    }
                  },
                  "items": [],
                  "dedupHit": false,
                  "beforeLookId": null,
                  "importMode": "live",
                  "capturedDate": null,
                  "remainingHourlyQuota": 4
                }
                """
                return (201, Data(payload.utf8))

            case ("POST", "/api/me/looks/look_99/ask"):
                return (200, Data(#"{"lookId":"look_99","answer":"Да, замшевые лоферы смягчат низ и поддержат фактуру."}"#.utf8))

            case ("POST", "/api/me/looks/look_99/feedback"):
                return (200, Data(#"{"ok":true,"lookId":"look_99","kind":"useful"}"#.utf8))

            case ("POST", "/api/me/wardrobe/itm_1/confirm"):
                confirmedItemIds.insert("itm_1")
                return (200, Data(#"{"ok":true}"#.utf8))

            case ("DELETE", "/api/me/account"):
                return (200, Data(#"{"ok":true,"deletedPhotos":1}"#.utf8))

            default:
                XCTFail("Unexpected request: \(method) \(path)")
                return (404, Data(#"{"error":"not_found"}"#.utf8))
            }
        }

        let client = SprezzoAPIClient(
            baseURL: URL(string: "https://sprezzo-api.example.test")!,
            session: makeStubbedSession()
        )
        let store = AppSessionStore(apiClient: client)

        // 1. Sign in with Apple -> needsInvite
        await store.signInWithApple(identityToken: "apple-jwt-fixture")
        XCTAssertEqual(store.gateState, .needsInvite)
        XCTAssertEqual(client.bearerToken, "spz1.mockpayload.mocksig")

        // 2. Redeem invite -> needsConsent
        await store.redeemInvite(code: "SPZ-IOS-1")
        XCTAssertEqual(store.gateState, .needsConsent)

        // 3. Accept legal consent -> ready + wardrobe loaded
        await store.acceptLegalConsent()
        XCTAssertEqual(store.gateState, .ready)
        XCTAssertEqual(store.wardrobe.count, 1)
        XCTAssertEqual(store.wardrobe.first?.confirmedByUser, false)

        // 4. Analyze photo -> prepends look
        let look = await store.analyzeCapturedPhoto(
            jpegData: Data([0xFF, 0xD8, 0xFF, 0xD9]),
            width: 800,
            height: 1200,
            occasion: "Офис",
            beforeLookId: nil
        )
        XCTAssertEqual(look?.lookId, "look_99")
        XCTAssertEqual(store.looks.first?.score, 8)

        // 5. Follow-up Q&A & feedback
        let answer = await store.askAboutLook(lookId: "look_99", question: "Подойдут лоферы?")
        XCTAssertTrue(answer?.contains("лоферы") == true)
        let fbOk = await store.sendFeedback(lookId: "look_99", kind: .useful)
        XCTAssertTrue(fbOk)

        // 6. Confirm wardrobe item
        await store.confirmWardrobeItem("itm_1")
        XCTAssertEqual(store.wardrobe.first?.confirmedByUser, true)

        // 7. Delete account wipes session and returns to signedOut
        await store.deleteAccount()
        XCTAssertEqual(store.gateState, .signedOut)
        XCTAssertNil(client.bearerToken)
        XCTAssertTrue(store.looks.isEmpty)
        XCTAssertTrue(capturedAuthHeaders.allSatisfy { $0 == "Bearer spz1.mockpayload.mocksig" })
    }

    func testMapsRateLimit429ToReadableRussianError() async {
        StubURLProtocol.handler = { _, _ in
            (429, Data(#"{"error":"hourly_rate_limit_reached"}"#.utf8))
        }
        let client = SprezzoAPIClient(
            baseURL: URL(string: "https://sprezzo-api.example.test")!,
            session: makeStubbedSession()
        )
        client.bearerToken = "spz1.a.b"
        let store = AppSessionStore(apiClient: client)

        let look = await store.analyzeCapturedPhoto(
            jpegData: Data([0xFF, 0xD8, 0xFF, 0xD9]),
            width: 600,
            height: 800,
            occasion: "",
            beforeLookId: nil
        )
        XCTAssertNil(look)
        XCTAssertTrue(store.errorMessage?.contains("часовой лимит") == true)
    }

    func testLinkTelegramAccountMergesAndRefreshesProfile() async {
        StubURLProtocol.handler = { req, _ in
            switch (req.httpMethod ?? "GET", req.url?.path ?? "") {
            case ("POST", "/api/me/link-account"):
                return (200, Data(#"{"ok":true,"alreadyLinked":false,"mergedLooks":1,"mergedItems":2,"locale":"ru","legalAccepted":true}"#.utf8))
            case ("GET", "/api/me/profile"):
                return (200, Data(#"{"locale":"ru","localeExplicit":true,"plan":"tester","inviteQuota":3,"inviteCodeUsed":null,"legalVersionRequired":"2026-12-16","legalAccepted":true,"legalAcceptedAt":"2026-12-28T09:00:00Z"}"#.utf8))
            case ("GET", "/api/me/looks"):
                return (200, Data(#"{"looks":[]}"#.utf8))
            case ("GET", "/api/me/wardrobe"):
                return (200, Data(#"{"items":[]}"#.utf8))
            default:
                return (404, Data(#"{"error":"not_found"}"#.utf8))
            }
        }
        let client = SprezzoAPIClient(
            baseURL: URL(string: "https://sprezzo-api.example.test")!,
            session: makeStubbedSession()
        )
        client.bearerToken = "spz1.a.b"
        let store = AppSessionStore(apiClient: client)

        let res = await store.linkTelegramAccount(code: "LNK-AB12-CD34")
        XCTAssertEqual(res?.ok, true)
        XCTAssertEqual(res?.mergedLooks, 1)
        XCTAssertEqual(store.gateState, .ready)
    }

    func testFetchesDigestAndTravelCapsuleFromWorkerAPI() async {
        StubURLProtocol.handler = { req, _ in
            switch (req.httpMethod ?? "GET", req.url?.path ?? "") {
            case ("GET", "/api/me/digest"):
                return (200, Data(#"{"generatedAt":"2026-12-31T16:30:00Z","totalActiveItems":2,"confirmedItems":1,"looksLast7Days":3,"avgScoreLast7Days":8.3,"topCombos":[],"workhorses":[],"underwornGems":[],"summaryText":"ok"}"#.utf8))
            case ("GET", "/api/me/capsule"):
                let q = req.url?.query ?? ""
                XCTAssertTrue(q.contains("days=5"))
                XCTAssertTrue(q.contains("rainy=1"))
                XCTAssertTrue(q.contains("occasion="))
                XCTAssertTrue(q.contains("%2B"))
                return (200, Data(#"{"days":5,"occasion":"поездка + дождь","selectedItems":[],"dayPlans":[],"gaps":["no shoes"]}"#.utf8))
            default:
                return (404, Data(#"{"error":"not_found"}"#.utf8))
            }
        }
        let client = SprezzoAPIClient(
            baseURL: URL(string: "https://sprezzo-api.example.test")!,
            session: makeStubbedSession()
        )
        client.bearerToken = "spz1.a.b"
        let store = AppSessionStore(apiClient: client)

        if case .success(let digest) = await store.fetchDigest() {
            XCTAssertEqual(digest.totalActiveItems, 2)
            XCTAssertEqual(digest.avgScoreLast7Days, 8.3)
        } else {
            XCTFail("Expected digest success")
        }

        if case .success(let capsule) = await store.fetchCapsule(days: 5, occasion: "поездка + дождь", rainyOrCold: true) {
            XCTAssertEqual(capsule.days, 5)
            XCTAssertEqual(capsule.gaps, ["no shoes"])
        } else {
            XCTFail("Expected capsule success")
        }
    }
}

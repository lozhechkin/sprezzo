#if DEBUG
import Foundation
import UIKit

/// In-process URLProtocol used strictly in `#if DEBUG` XCUITest runs (`--uitest-signed-in`)
/// so every SwiftUI screen, Q&A call, and AsyncImage renders deterministically without live network calls.
final class UITestStubURLProtocol: URLProtocol {
    private static let samplePhotoJpeg: Data = {
        let size = CGSize(width: 600, height: 900)
        let format = UIGraphicsImageRendererFormat.default()
        format.scale = 1.0
        let image = UIGraphicsImageRenderer(size: size, format: format).image { ctx in
            UIColor(red: 0.94, green: 0.91, blue: 0.85, alpha: 1.0).setFill()
            ctx.fill(CGRect(origin: .zero, size: size))
            // Minimal tailored silhouette illustration for Simulator Ghost Overlay & Detail preview
            UIColor(red: 0.13, green: 0.17, blue: 0.25, alpha: 1.0).setFill()
            ctx.fill(CGRect(x: 180, y: 200, width: 240, height: 280))
            UIColor(red: 0.34, green: 0.33, blue: 0.32, alpha: 1.0).setFill()
            ctx.fill(CGRect(x: 205, y: 480, width: 85, height: 300))
            ctx.fill(CGRect(x: 310, y: 480, width: 85, height: 300))
            UIColor(red: 0.32, green: 0.22, blue: 0.14, alpha: 1.0).setFill()
            ctx.fill(CGRect(x: 200, y: 780, width: 95, height: 42))
            ctx.fill(CGRect(x: 305, y: 780, width: 95, height: 42))
        }
        return image.jpegData(compressionQuality: 0.85) ?? Data()
    }()

    static var confirmedIds: Set<String> = ["itm_ui_2"]

    override class func canInit(with request: URLRequest) -> Bool {
        request.url?.host == "sprezzo-uitest.local"
    }

    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        let url = request.url!
        let path = url.path
        let method = request.httpMethod ?? "GET"

        if path.hasPrefix("/media/") {
            let res = HTTPURLResponse(
                url: url,
                statusCode: 200,
                httpVersion: "HTTP/1.1",
                headerFields: ["Content-Type": "image/jpeg"]
            )!
            client?.urlProtocol(self, didReceive: res, cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: Self.samplePhotoJpeg)
            client?.urlProtocolDidFinishLoading(self)
            return
        }

        let (status, json): (Int, String)
        switch (method, path) {
        case ("GET", "/api/me/profile"):
            status = 200
            json = """
            {
              "locale": "ru",
              "localeExplicit": true,
              "plan": "free",
              "inviteQuota": 3,
              "inviteCodeUsed": "SPZ-FF-01",
              "legalVersionRequired": "2026-12-16",
              "legalAccepted": true,
              "legalAcceptedAt": "2026-12-27T05:00:00Z"
            }
            """
        case ("GET", "/api/me/looks"):
            status = 200
            json = """
            {
              "looks": [
                {
                  "lookId": "look_ui_1",
                  "createdAt": "2026-12-27T05:10:00Z",
                  "occasion": "Сегодня · офис",
                  "status": "scored",
                  "score": 8,
                  "anchorLookIds": [],
                  "photoUrls": ["/media/t_ui/p_ui_1?exp=9999999999&sig=ui"],
                  "review": {
                    "confidence": "high",
                    "comparison": "Силуэт стал собраннее прошлого варианта",
                    "whatWorks": "Чистая вертикаль тёмно-синего пиджака и прямых серых брюк.",
                    "mainConstraint": { "kind": "fact", "text": "Ботинки слегка перегружают нижнюю линию." },
                    "actionableProbe": "Попробуй тёмно-коричневые замшевые лоферы — силуэт станет легче."
                  }
                }
              ]
            }
            """
        case ("GET", "/api/me/wardrobe"):
            let c1 = Self.confirmedIds.contains("itm_ui_1") ? "true" : "false"
            let c2 = Self.confirmedIds.contains("itm_ui_2") ? "true" : "false"
            status = 200
            json = """
            {
              "items": [
                {
                  "itemId": "itm_ui_1",
                  "code": "JCKT-001",
                  "category": "jacket",
                  "title": "Тёмно-синий структурный пиджак",
                  "color": "тёмно-синий",
                  "fabric": "шерсть",
                  "confirmedByUser": \(c1),
                  "wearCount": 4
                },
                {
                  "itemId": "itm_ui_2",
                  "code": "PANT-001",
                  "category": "bottom",
                  "title": "Прямые серые фланелевые брюки",
                  "color": "серый",
                  "fabric": "фланель",
                  "confirmedByUser": \(c2),
                  "wearCount": 6
                }
              ]
            }
            """
        case ("POST", "/api/me/looks/look_ui_1/ask"):
            status = 200
            json = #"{"lookId":"look_ui_1","answer":"Да, тёмно-коричневые замшевые лоферы отлично поддержат серую фланель и уберут тяжесть внизу."}"#
        case ("POST", "/api/me/looks/look_ui_1/feedback"):
            status = 200
            json = #"{"ok":true,"lookId":"look_ui_1","kind":"useful"}"#
        case ("POST", "/api/me/wardrobe/itm_ui_1/confirm"):
            Self.confirmedIds.insert("itm_ui_1")
            status = 200
            json = #"{"ok":true}"#
        case ("POST", "/api/me/link-account"):
            status = 200
            json = #"{"ok":true,"alreadyLinked":false,"mergedLooks":1,"mergedItems":2,"locale":"ru","legalAccepted":true}"#
        case ("GET", "/api/me/digest"):
            status = 200
            json = """
            {
              "generatedAt": "2026-12-31T16:30:00Z",
              "totalActiveItems": 2,
              "confirmedItems": 1,
              "looksLast7Days": 3,
              "avgScoreLast7Days": 8.3,
              "topCombos": [
                {
                  "title": "Топ-1 образ (офис)",
                  "score": 8,
                  "source": "history",
                  "detail": "Чистая вертикаль тёмно-синего пиджака и серых брюк."
                }
              ],
              "workhorses": [
                {
                  "itemId": "itm_ui_2",
                  "code": "PANT-001",
                  "category": "bottom",
                  "title": "Прямые серые фланелевые брюки",
                  "color": "серый",
                  "fabric": "фланель",
                  "confirmedByUser": true,
                  "wearCount": 6
                }
              ],
              "underwornGems": [
                {
                  "itemId": "itm_ui_1",
                  "code": "JCKT-001",
                  "category": "jacket",
                  "title": "Тёмно-синий структурный пиджак",
                  "color": "тёмно-синий",
                  "fabric": "шерсть",
                  "confirmedByUser": false,
                  "wearCount": 1
                }
              ],
              "summaryText": "Итоги недели"
            }
            """
        case ("GET", "/api/me/capsule"):
            status = 200
            json = """
            {
              "days": 3,
              "occasion": "командировка",
              "selectedItems": [
                {
                  "itemId": "itm_ui_1",
                  "code": "JCKT-001",
                  "category": "jacket",
                  "title": "Тёмно-синий структурный пиджак",
                  "color": "тёмно-синий",
                  "fabric": "шерсть",
                  "confirmedByUser": true,
                  "wearCount": 4
                },
                {
                  "itemId": "itm_ui_2",
                  "code": "PANT-001",
                  "category": "bottom",
                  "title": "Прямые серые фланелевые брюки",
                  "color": "серый",
                  "fabric": "фланель",
                  "confirmedByUser": true,
                  "wearCount": 6
                }
              ],
              "dayPlans": [
                {
                  "day": 1,
                  "items": [
                    {
                      "itemId": "itm_ui_1",
                      "code": "JCKT-001",
                      "category": "jacket",
                      "title": "Тёмно-синий структурный пиджак",
                      "color": "тёмно-синий",
                      "fabric": "шерсть",
                      "confirmedByUser": true,
                      "wearCount": 4
                    }
                  ],
                  "note": "Собрано из реальных вещей шкафа (командировка)"
                }
              ],
              "gaps": ["В гардеробе пока не зафиксирована обувь (пришли кадр в полный рост)."]
            }
            """
        default:
            status = 200
            json = #"{"ok":true}"#
        }

        let res = HTTPURLResponse(
            url: url,
            statusCode: status,
            httpVersion: "HTTP/1.1",
            headerFields: ["Content-Type": "application/json"]
        )!
        client?.urlProtocol(self, didReceive: res, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Data(json.utf8))
        client?.urlProtocolDidFinishLoading(self)
    }

    override func stopLoading() {}
}

@MainActor
enum DebugUITestSupport {
    static func makeSessionStoreIfUITesting() -> AppSessionStore? {
        let args = ProcessInfo.processInfo.arguments
        if args.contains("--uitest-signed-out") {
            KeychainStore.deleteToken()
            let store = AppSessionStore()
            store.gateState = .signedOut
            return store
        }
        if args.contains("--uitest-signed-in") {
            URLProtocol.registerClass(UITestStubURLProtocol.self)
            let config = URLSessionConfiguration.ephemeral
            config.protocolClasses = [UITestStubURLProtocol.self]
            let client = SprezzoAPIClient(
                baseURL: URL(string: "https://sprezzo-uitest.local")!,
                session: URLSession(configuration: config)
            )
            client.bearerToken = "spz1.uitest.token"
            let store = AppSessionStore(apiClient: client)
            store.gateState = .ready
            Task { await store.refreshAllData() }
            return store
        }
        return nil
    }
}
#endif

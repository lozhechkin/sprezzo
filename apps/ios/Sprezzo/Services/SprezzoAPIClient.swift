import Foundation

enum SprezzoAPIError: Error, Equatable {
    case invalidResponse
    case serverError(statusCode: Int, code: String)
}

private struct APIErrorBody: Decodable {
    let error: String?
}

/// Async/await client for the Sprezzo Cloudflare Worker API (Bearer spz1.* session auth).
final class SprezzoAPIClient {
    private let baseURL: URL
    private let session: URLSession
    var bearerToken: String?

    init(
        baseURL: URL = URL(string: "https://sprezzo-api.alozhechkin.workers.dev")!,
        session: URLSession = .shared
    ) {
        self.baseURL = baseURL
        self.session = session
    }

    func health() async throws -> HealthResponse {
        try await request(path: "/health", method: "GET")
    }

    func fullMediaURL(for relativeOrAbsolutePath: String) -> URL? {
        if let direct = URL(string: relativeOrAbsolutePath), direct.scheme != nil {
            return direct
        }
        return URL(string: relativeOrAbsolutePath, relativeTo: baseURL)?.absoluteURL
    }

    func fetchProfile() async throws -> UserProfileResponse {
        try await request(path: "/api/me/profile", method: "GET")
    }

    func deleteAccount() async throws -> DeleteAccountResponse {
        try await request(path: "/api/me/account", method: "DELETE")
    }

    func linkAccount(code: String) async throws -> LinkAccountResponse {
        struct Payload: Encodable { let code: String }
        let body = try JSONEncoder().encode(Payload(code: code))
        return try await request(path: "/api/me/link-account", method: "POST", body: body)
    }

    func fetchDigest() async throws -> WeeklyWardrobeDigest {
        try await request(path: "/api/me/digest", method: "GET")
    }

    func fetchCapsule(days: Int, occasion: String, rainyOrCold: Bool) async throws -> TravelCapsulePlan {
        guard var components = URLComponents(
            url: baseURL.appendingPathComponent("/api/me/capsule"),
            resolvingAgainstBaseURL: false
        ) else {
            throw SprezzoAPIError.invalidResponse
        }
        components.queryItems = [
            URLQueryItem(name: "days", value: String(days)),
            URLQueryItem(name: "occasion", value: occasion),
            URLQueryItem(name: "rainy", value: rainyOrCold ? "1" : "0"),
        ]
        // Encode literal '+' in query values so Hono does not treat it as a space
        if let rawQuery = components.percentEncodedQuery {
            components.percentEncodedQuery = rawQuery.replacingOccurrences(of: "+", with: "%2B")
        }
        var req = URLRequest(url: components.url ?? baseURL.appendingPathComponent("/api/me/capsule"))
        req.httpMethod = "GET"
        if let token = bearerToken, !token.isEmpty {
            req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }
        let (data, response) = try await session.data(for: req)
        guard let http = response as? HTTPURLResponse else {
            throw SprezzoAPIError.invalidResponse
        }
        guard (200...299).contains(http.statusCode) else {
            let errCode = (try? JSONDecoder().decode(APIErrorBody.self, from: data).error) ?? "http_\(http.statusCode)"
            throw SprezzoAPIError.serverError(statusCode: http.statusCode, code: errCode)
        }
        return try JSONDecoder().decode(TravelCapsulePlan.self, from: data)
    }

    func signInWithApple(identityToken: String, locale: String? = nil) async throws -> AuthSessionResponse {
        struct Payload: Encodable {
            let identityToken: String
            let locale: String?
        }
        let body = try JSONEncoder().encode(Payload(identityToken: identityToken, locale: locale))
        let res: AuthSessionResponse = try await request(path: "/api/auth/apple", method: "POST", body: body)
        self.bearerToken = res.token
        return res
    }

    func acceptConsent() async throws -> ConsentResponse {
        struct Payload: Encodable { let accept: Bool }
        let body = try JSONEncoder().encode(Payload(accept: true))
        return try await request(path: "/api/me/consent", method: "POST", body: body)
    }

    func redeemInvite(code: String) async throws -> InviteRedeemResponse {
        struct Payload: Encodable { let code: String }
        let body = try JSONEncoder().encode(Payload(code: code))
        return try await request(path: "/api/me/invites/redeem", method: "POST", body: body)
    }

    func analyzeLook(
        jpegData: Data,
        occasion: String = "",
        beforeLookId: String? = nil,
        importMode: LookImportMode = .live,
        capturedDate: String? = nil,
        width: Int? = nil,
        height: Int? = nil
    ) async throws -> AnalyzeLookResponse {
        struct Payload: Encodable {
            let imageBase64Jpeg: String
            let occasion: String
            let beforeLookId: String?
            let importMode: LookImportMode
            let capturedDate: String?
            let width: Int?
            let height: Int?
        }
        let payload = Payload(
            imageBase64Jpeg: jpegData.base64EncodedString(),
            occasion: occasion,
            beforeLookId: beforeLookId,
            importMode: importMode,
            capturedDate: capturedDate,
            width: width,
            height: height
        )
        let body = try JSONEncoder().encode(payload)
        return try await request(path: "/api/me/looks/analyze", method: "POST", body: body)
    }

    func askAboutLook(lookId: String, question: String) async throws -> AskLookResponse {
        struct Payload: Encodable { let question: String }
        let body = try JSONEncoder().encode(Payload(question: question))
        return try await request(path: "/api/me/looks/\(lookId)/ask", method: "POST", body: body)
    }

    func sendLookFeedback(lookId: String, kind: LookFeedbackKind) async throws -> LookFeedbackResponse {
        struct Payload: Encodable { let kind: LookFeedbackKind }
        let body = try JSONEncoder().encode(Payload(kind: kind))
        return try await request(path: "/api/me/looks/\(lookId)/feedback", method: "POST", body: body)
    }

    func fetchLooks() async throws -> [LookItem] {
        let res: LooksResponse = try await request(path: "/api/me/looks", method: "GET")
        return res.looks
    }

    func fetchWardrobe() async throws -> [WardrobeEntry] {
        let res: WardrobeResponse = try await request(path: "/api/me/wardrobe", method: "GET")
        return res.items
    }

    func confirmWardrobeItem(itemId: String) async throws {
        struct Ack: Codable { let ok: Bool }
        let _: Ack = try await request(path: "/api/me/wardrobe/\(itemId)/confirm", method: "POST")
    }

    private func request<T: Decodable>(path: String, method: String, body: Data? = nil) async throws -> T {
        var req = URLRequest(url: baseURL.appendingPathComponent(path))
        req.httpMethod = method
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        if let token = bearerToken, !token.isEmpty {
            req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }
        req.httpBody = body

        let (data, response) = try await session.data(for: req)
        guard let http = response as? HTTPURLResponse else {
            throw SprezzoAPIError.invalidResponse
        }
        guard (200...299).contains(http.statusCode) else {
            let errCode = (try? JSONDecoder().decode(APIErrorBody.self, from: data).error) ?? "http_\(http.statusCode)"
            throw SprezzoAPIError.serverError(statusCode: http.statusCode, code: errCode)
        }
        return try JSONDecoder().decode(T.self, from: data)
    }
}

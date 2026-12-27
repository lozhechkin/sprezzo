import Foundation

/// Minimal async/await client for the existing Sprezzo Cloudflare Worker API.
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
        guard let http = response as? HTTPURLResponse, (200...299).contains(http.statusCode) else {
            throw URLError(.badServerResponse)
        }
        return try JSONDecoder().decode(T.self, from: data)
    }
}

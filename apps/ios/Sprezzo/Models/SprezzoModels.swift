import Foundation

struct CritiqueConstraint: Codable, Equatable {
    let kind: String
    let text: String
}

struct CritiqueReview: Codable, Equatable {
    let confidence: String
    let comparison: String
    let whatWorks: String
    let mainConstraint: CritiqueConstraint
    let actionableProbe: String
}

struct LookItem: Codable, Identifiable, Equatable {
    let lookId: String
    let createdAt: String
    let occasion: String
    let status: String
    let score: Int?
    let anchorLookIds: [String]?
    let photoUrls: [String]
    let review: CritiqueReview

    var id: String { lookId }
}

struct WardrobeEntry: Codable, Identifiable, Equatable {
    let itemId: String
    let code: String
    let category: String
    let title: String
    let color: String
    let fabric: String
    let confirmedByUser: Bool
    let wearCount: Int

    var id: String { itemId }
}

struct LooksResponse: Codable {
    let looks: [LookItem]
}

struct WardrobeResponse: Codable {
    let items: [WardrobeEntry]
}

struct HealthResponse: Codable {
    let ok: Bool
    let service: String
}

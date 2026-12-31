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

struct AuthSessionResponse: Codable, Equatable {
    let token: String
    let expiresAt: String
    let locale: String
    let legalAccepted: Bool
    let legalVersionRequired: String
    let inviteRequired: Bool
}

struct ConsentResponse: Codable, Equatable {
    let ok: Bool
    let legalVersion: String?
    let legalAcceptedAt: String?
}

struct InviteRedeemResponse: Codable, Equatable {
    let ok: Bool
    let inviteCode: String
}

enum LookImportMode: String, Codable {
    case live
    case archive
}

struct AnalyzeLookResponse: Codable, Equatable {
    let look: LookItem
    let items: [WardrobeEntry]
    let dedupHit: Bool
    let beforeLookId: String?
    let importMode: LookImportMode?
    let capturedDate: String?
    let remainingHourlyQuota: Int?
}

struct AskLookResponse: Codable, Equatable {
    let lookId: String
    let answer: String
}

enum LookFeedbackKind: String, Codable {
    case useful
    case wrongFact = "wrong_fact"
    case improved
    case same
}

struct LookFeedbackResponse: Codable, Equatable {
    let ok: Bool
    let lookId: String
    let kind: LookFeedbackKind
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

struct UserProfileResponse: Codable, Equatable {
    let locale: String
    let localeExplicit: Bool
    let plan: String
    let inviteQuota: Int
    let inviteCodeUsed: String?
    let legalVersionRequired: String
    let legalAccepted: Bool
    let legalAcceptedAt: String?
}

struct DeleteAccountResponse: Codable, Equatable {
    let ok: Bool
    let deletedPhotos: Int
}

struct LinkAccountResponse: Codable, Equatable {
    let ok: Bool
    let alreadyLinked: Bool
    let mergedLooks: Int
    let mergedItems: Int
    let locale: String
    let legalAccepted: Bool
}

struct WeeklyDigestCombo: Codable, Equatable, Identifiable {
    let title: String
    let score: Int?
    let source: String
    let detail: String

    var id: String { "\(source)-\(title)" }
}

struct WeeklyWardrobeDigest: Codable, Equatable {
    let generatedAt: String
    let totalActiveItems: Int
    let confirmedItems: Int
    let looksLast7Days: Int
    let avgScoreLast7Days: Double?
    let topCombos: [WeeklyDigestCombo]
    let workhorses: [WardrobeEntry]
    let underwornGems: [WardrobeEntry]
    let summaryText: String
}

struct CapsuleDayPlan: Codable, Equatable, Identifiable {
    let day: Int
    let items: [WardrobeEntry]
    let note: String

    var id: Int { day }
}

struct TravelCapsulePlan: Codable, Equatable {
    let days: Int
    let occasion: String
    let selectedItems: [WardrobeEntry]
    let dayPlans: [CapsuleDayPlan]
    let gaps: [String]
}

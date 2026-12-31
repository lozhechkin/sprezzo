import Foundation
import SwiftUI

struct UserFacingError: Error, Equatable {
    let message: String
}

enum AuthGateState: Equatable {
    case restoring
    case signedOut
    case needsInvite
    case needsConsent
    case ready
}

/// Central observable state for the native iOS Sprezzo app.
@MainActor
final class AppSessionStore: ObservableObject {
    let apiClient: SprezzoAPIClient

    @Published var gateState: AuthGateState = .restoring
    @Published var profile: UserProfileResponse?
    @Published var looks: [LookItem] = []
    @Published var wardrobe: [WardrobeEntry] = []
    @Published var isBusy = false
    @Published var errorMessage: String?

    init(apiClient: SprezzoAPIClient = SprezzoAPIClient()) {
        self.apiClient = apiClient
    }

    func restoreSession() async {
        guard let token = KeychainStore.loadToken(), !token.isEmpty else {
            gateState = .signedOut
            return
        }
        apiClient.bearerToken = token
        await refreshProfileAndData()
    }

    func signInWithApple(identityToken: String) async {
        isBusy = true
        errorMessage = nil
        defer { isBusy = false }

        let locale = Locale.preferredLanguages.first?.prefix(2).lowercased() ?? "ru"
        do {
            let session = try await apiClient.signInWithApple(identityToken: identityToken, locale: String(locale))
            KeychainStore.saveToken(session.token)
            if session.inviteRequired {
                gateState = .needsInvite
            } else if !session.legalAccepted {
                gateState = .needsConsent
            } else {
                gateState = .ready
                await refreshAllData()
            }
        } catch {
            errorMessage = readableError(error, fallback: "Не удалось войти через Apple. Попробуй ещё раз.")
        }
    }

    func redeemInvite(code: String) async {
        let trimmed = code.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        isBusy = true
        errorMessage = nil
        defer { isBusy = false }

        do {
            _ = try await apiClient.redeemInvite(code: trimmed)
            await refreshProfileAndData()
        } catch {
            errorMessage = readableError(error, fallback: "Инвайт-код не подошёл или уже использован.")
        }
    }

    func acceptLegalConsent() async {
        isBusy = true
        errorMessage = nil
        defer { isBusy = false }

        do {
            _ = try await apiClient.acceptConsent()
            gateState = .ready
            await refreshAllData()
        } catch {
            errorMessage = readableError(error, fallback: "Не удалось сохранить согласие.")
        }
    }

    func refreshProfileAndData() async {
        do {
            let loadedProfile = try await apiClient.fetchProfile()
            profile = loadedProfile
            if !loadedProfile.legalAccepted {
                gateState = .needsConsent
            } else {
                gateState = .ready
                await refreshAllData()
            }
        } catch let apiErr as SprezzoAPIError {
            if case .serverError(let code, _) = apiErr, code == 401 || code == 403 {
                signOut()
            } else {
                gateState = .signedOut
                errorMessage = readableError(apiErr, fallback: "Не удалось подключиться к Sprezzo.")
            }
        } catch {
            gateState = .signedOut
            errorMessage = readableError(error, fallback: "Не удалось подключиться к Sprezzo.")
        }
    }

    func refreshAllData() async {
        do {
            async let loadedLooks = apiClient.fetchLooks()
            async let loadedWardrobe = apiClient.fetchWardrobe()
            let (fetchedLooks, fetchedWardrobe) = try await (loadedLooks, loadedWardrobe)
            looks = fetchedLooks
            wardrobe = fetchedWardrobe
        } catch {
            errorMessage = readableError(error, fallback: "Не удалось обновить образы и шкаф.")
        }
    }

    func analyzeCapturedPhoto(
        jpegData: Data,
        width: Int,
        height: Int,
        occasion: String,
        beforeLookId: String?
    ) async -> LookItem? {
        isBusy = true
        errorMessage = nil
        defer { isBusy = false }

        do {
            let response = try await apiClient.analyzeLook(
                jpegData: jpegData,
                occasion: occasion,
                beforeLookId: beforeLookId,
                importMode: .live,
                capturedDate: nil,
                width: width,
                height: height
            )
            prependLooks([response.look])
            if !response.items.isEmpty {
                await refreshWardrobeOnly()
            }
            return response.look
        } catch {
            errorMessage = readableError(error, fallback: "Не удалось разобрать фото. Попробуй ещё раз.")
            return nil
        }
    }

    func prependLooks(_ newLooks: [LookItem]) {
        let existingIds = Set(newLooks.map(\.lookId))
        looks = newLooks + looks.filter { !existingIds.contains($0.lookId) }
    }

    func confirmWardrobeItem(_ itemId: String) async {
        do {
            try await apiClient.confirmWardrobeItem(itemId: itemId)
            await refreshWardrobeOnly()
        } catch {
            errorMessage = readableError(error, fallback: "Не удалось подтвердить вещь.")
        }
    }

    func fetchDigest() async -> Result<WeeklyWardrobeDigest, UserFacingError> {
        do {
            return .success(try await apiClient.fetchDigest())
        } catch {
            return .failure(UserFacingError(message: readableError(error, fallback: "Не удалось загрузить итоги недели. Попробуй позже.")))
        }
    }

    func fetchCapsule(days: Int, occasion: String, rainyOrCold: Bool) async -> Result<TravelCapsulePlan, UserFacingError> {
        do {
            return .success(try await apiClient.fetchCapsule(days: days, occasion: occasion, rainyOrCold: rainyOrCold))
        } catch {
            return .failure(UserFacingError(message: readableError(error, fallback: "Не удалось собрать капсулу в поездку. Попробуй ещё раз.")))
        }
    }

    func linkTelegramAccount(code: String) async -> LinkAccountResponse? {
        let trimmed = code.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return nil }
        isBusy = true
        errorMessage = nil
        defer { isBusy = false }

        do {
            let result = try await apiClient.linkAccount(code: trimmed)
            await refreshProfileAndData()
            return result
        } catch {
            errorMessage = readableError(error, fallback: "Код связывания не подошёл или истёк.")
            return nil
        }
    }

    func askAboutLook(lookId: String, question: String) async -> String? {
        let trimmed = question.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return nil }
        do {
            let res = try await apiClient.askAboutLook(lookId: lookId, question: trimmed)
            return res.answer
        } catch {
            errorMessage = readableError(error, fallback: "Стилист сейчас не смог ответить на вопрос.")
            return nil
        }
    }

    func sendFeedback(lookId: String, kind: LookFeedbackKind) async -> Bool {
        do {
            _ = try await apiClient.sendLookFeedback(lookId: lookId, kind: kind)
            return true
        } catch {
            return false
        }
    }

    func signOut() {
        KeychainStore.deleteToken()
        apiClient.bearerToken = nil
        profile = nil
        looks = []
        wardrobe = []
        errorMessage = nil
        gateState = .signedOut
    }

    func deleteAccount() async {
        isBusy = true
        defer { isBusy = false }
        do {
            _ = try await apiClient.deleteAccount()
            signOut()
        } catch {
            errorMessage = readableError(error, fallback: "Не удалось удалить аккаунт. Попробуй ещё раз.")
        }
    }

    private func refreshWardrobeOnly() async {
        if let updated = try? await apiClient.fetchWardrobe() {
            wardrobe = updated
        }
    }

    private func readableError(_ error: Error, fallback: String) -> String {
        guard let apiErr = error as? SprezzoAPIError else { return fallback }
        switch apiErr {
        case .invalidResponse:
            return fallback
        case .serverError(_, let code):
            switch code {
            case "consent_required":
                return "Сначала нужно принять условия и политику приватности."
            case "invite_required":
                return "Нужен F&F инвайт-код для доступа."
            case "hourly_rate_limit_reached":
                return "Достигнут часовой лимит разборов — попробуй чуть позже."
            case "link_rate_limit_reached":
                return "Слишком много попыток связывания — попробуй через час."
            case "already_linked_elsewhere":
                return "Это устройство уже привязано к другому основному аккаунту Sprezzo."
            case "monthly_limit_reached", "user_quota_exceeded":
                return "Достигнут лимит разборов по текущему тарифу."
            case "budget_kill_switch":
                return "AI-разбор временно на паузе из-за дневного лимита. Попробуй позже."
            default:
                return fallback
            }
        }
    }
}

import AuthenticationServices
import SwiftUI

struct OnboardingAuthView: View {
    @ObservedObject var store: AppSessionStore
    @State private var inviteCode = ""
    @State private var showLinkTelegramSheet = false

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    VStack(alignment: .leading, spacing: 8) {
                        Text("Sprezzo")
                            .font(.largeTitle.weight(.semibold))
                            .foregroundStyle(SprezzoTheme.ink)
                        Text("Честный разбор образа у зеркала и пассивный гардероб — без лишнего шума.")
                            .font(.body)
                            .foregroundStyle(SprezzoTheme.inkMuted)
                    }

                    VStack(alignment: .leading, spacing: 10) {
                        privacyBullet("EXIF и GPS удаляются на iPhone до отправки")
                        privacyBullet("Размытие лица работает локально через Apple Vision")
                        privacyBullet("Полное удаление аккаунта и фото в 1 тап")
                    }
                    .padding(16)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(SprezzoTheme.surface)
                    .overlay(
                        RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius)
                            .stroke(SprezzoTheme.rule, lineWidth: 1)
                    )
                    .clipShape(RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius))

                    if let err = store.errorMessage {
                        Text(err)
                            .font(.footnote)
                            .foregroundStyle(SprezzoTheme.ink)
                            .padding(12)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(SprezzoTheme.surface)
                            .overlay(
                                RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius)
                                    .stroke(SprezzoTheme.brass, lineWidth: 1)
                            )
                    }

                    switch store.gateState {
                    case .restoring:
                        ProgressView("Проверяю сессию…")
                            .frame(maxWidth: .infinity, minHeight: SprezzoTheme.minTouchTarget)

                    case .signedOut:
                        SignInWithAppleButton(.signIn) { request in
                            request.requestedScopes = []
                        } onCompletion: { result in
                            handleAppleSignIn(result)
                        }
                        .signInWithAppleButtonStyle(.black)
                        .frame(height: 50)
                        .clipShape(RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius))
                        .disabled(store.isBusy)

                    case .needsInvite:
                        VStack(alignment: .leading, spacing: 12) {
                            Text("Введи F&F инвайт-код")
                                .font(.headline)
                                .foregroundStyle(SprezzoTheme.ink)
                            TextField("SPZ-XXXXXX", text: $inviteCode)
                                .textInputAutocapitalization(.characters)
                                .autocorrectionDisabled()
                                .padding(12)
                                .frame(minHeight: SprezzoTheme.minTouchTarget)
                                .background(SprezzoTheme.surface)
                                .overlay(
                                    RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius)
                                        .stroke(SprezzoTheme.rule, lineWidth: 1)
                                )
                            Button {
                                Task { await store.redeemInvite(code: inviteCode) }
                            } label: {
                                Text(store.isBusy ? "Проверяю…" : "Активировать доступ")
                                    .frame(maxWidth: .infinity, minHeight: SprezzoTheme.minTouchTarget)
                            }
                            .buttonStyle(.borderedProminent)
                            .tint(SprezzoTheme.ink)
                            .disabled(store.isBusy || inviteCode.trimmingCharacters(in: .whitespaces).isEmpty)

                            Button {
                                showLinkTelegramSheet = true
                            } label: {
                                Text("Уже есть @SprezzoBot? Связать по /link")
                                    .font(.footnote.weight(.medium))
                                    .frame(maxWidth: .infinity, minHeight: SprezzoTheme.minTouchTarget)
                            }
                            .buttonStyle(.bordered)
                            .tint(SprezzoTheme.brass)
                        }

                    case .needsConsent:
                        VStack(alignment: .leading, spacing: 12) {
                            Text("Согласие на разбор фото")
                                .font(.headline)
                                .foregroundStyle(SprezzoTheme.ink)
                            Text("Мы обрабатываем только отправленные тобой кадры (без EXIF/GPS) для оценки образа и ведения твоего личного шкафа. Данные не используются для обучения моделей и удаляются мгновенно по кнопке в настройках.")
                                .font(.footnote)
                                .foregroundStyle(SprezzoTheme.inkMuted)
                            Button {
                                Task { await store.acceptLegalConsent() }
                            } label: {
                                Text(store.isBusy ? "Сохраняю…" : "Принять условия и продолжить")
                                    .frame(maxWidth: .infinity, minHeight: SprezzoTheme.minTouchTarget)
                            }
                            .buttonStyle(.borderedProminent)
                            .tint(SprezzoTheme.ink)
                            .disabled(store.isBusy)
                        }
                        .padding(16)
                        .background(SprezzoTheme.surface)
                        .overlay(
                            RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius)
                                .stroke(SprezzoTheme.rule, lineWidth: 1)
                        )
                        .clipShape(RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius))

                    case .ready:
                        EmptyView()
                    }
                }
                .padding(20)
            }
            .background(SprezzoTheme.paperBackground)
            .sheet(isPresented: $showLinkTelegramSheet) {
                LinkTelegramAccountSheet(store: store)
            }
        }
    }

    private func privacyBullet(_ text: String) -> some View {
        HStack(alignment: .top, spacing: 10) {
            Image(systemName: "checkmark")
                .font(.caption.weight(.semibold))
                .foregroundStyle(SprezzoTheme.brass)
                .padding(.top, 3)
            Text(text)
                .font(.subheadline)
                .foregroundStyle(SprezzoTheme.ink)
        }
    }

    private func handleAppleSignIn(_ result: Result<ASAuthorization, Error>) {
        switch result {
        case .success(let auth):
            guard let credential = auth.credential as? ASAuthorizationAppleIDCredential,
                  let tokenData = credential.identityToken,
                  let identityToken = String(data: tokenData, encoding: .utf8)
            else {
                store.errorMessage = "Не удалось получить токен Apple ID."
                return
            }
            Task { await store.signInWithApple(identityToken: identityToken) }
        case .failure:
            store.errorMessage = "Вход через Apple был отменён."
        }
    }
}

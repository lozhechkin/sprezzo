import SwiftUI

struct ClosetView: View {
    @ObservedObject var store: AppSessionStore
    let onOpenArchiveSearch: () -> Void

    @State private var showDeleteConfirm = false
    @State private var showLinkTelegramSheet = false
    @State private var showDigestSheet = false
    @State private var showCapsuleSheet = false

    var body: some View {
        NavigationStack {
            List {
                Section("Быстрый старт") {
                    Button(action: onOpenArchiveSearch) {
                        HStack {
                            VStack(alignment: .leading, spacing: 4) {
                                Text("Найти образы в архиве Фото")
                                    .font(.subheadline.weight(.semibold))
                                    .foregroundStyle(SprezzoTheme.ink)
                                Text("Локальный поиск на iPhone · в облако только выбранные")
                                    .font(.caption)
                                    .foregroundStyle(SprezzoTheme.inkMuted)
                            }
                            Spacer()
                            Image(systemName: "photo.on.rectangle.angled")
                                .foregroundStyle(SprezzoTheme.brass)
                        }
                        .frame(minHeight: SprezzoTheme.minTouchTarget)
                    }
                    .accessibilityIdentifier("open_archive_from_closet")

                    Button {
                        showDigestSheet = true
                    } label: {
                        HStack {
                            VStack(alignment: .leading, spacing: 3) {
                                Text("Итоги недели")
                                    .font(.subheadline.weight(.medium))
                                    .foregroundStyle(SprezzoTheme.ink)
                                Text("Топ-образы, основа и забытые вещи ($0)")
                                    .font(.caption)
                                    .foregroundStyle(SprezzoTheme.inkMuted)
                            }
                            Spacer()
                            Image(systemName: "chart.bar")
                                .foregroundStyle(SprezzoTheme.brass)
                        }
                        .frame(minHeight: SprezzoTheme.minTouchTarget)
                    }
                    .accessibilityIdentifier("open_digest_sheet")

                    Button {
                        showCapsuleSheet = true
                    } label: {
                        HStack {
                            VStack(alignment: .leading, spacing: 3) {
                                Text("Капсула в поездку")
                                    .font(.subheadline.weight(.medium))
                                    .foregroundStyle(SprezzoTheme.ink)
                                Text("План вещей по дням из твоего шкафа ($0)")
                                    .font(.caption)
                                    .foregroundStyle(SprezzoTheme.inkMuted)
                            }
                            Spacer()
                            Image(systemName: "suitcase")
                                .foregroundStyle(SprezzoTheme.brass)
                        }
                        .frame(minHeight: SprezzoTheme.minTouchTarget)
                    }
                    .accessibilityIdentifier("open_capsule_sheet")
                }

                Section("Вещи из твоих образов (\(store.wardrobe.count))") {
                    if store.wardrobe.isEmpty {
                        Text("Пока пусто — сними образ у зеркала или найди прошлые образы в архиве Фото.")
                            .font(.footnote)
                            .foregroundStyle(SprezzoTheme.inkMuted)
                    } else {
                        ForEach(store.wardrobe) { item in
                            HStack(spacing: 12) {
                                VStack(alignment: .leading, spacing: 3) {
                                    Text(item.title)
                                        .font(.subheadline.weight(.medium))
                                        .foregroundStyle(SprezzoTheme.ink)
                                    Text("\(item.color) · выходов: \(item.wearCount)")
                                        .font(.caption.monospacedDigit())
                                        .foregroundStyle(SprezzoTheme.inkMuted)
                                }
                                Spacer()
                                if !item.confirmedByUser {
                                    Button("Подтвердить") {
                                        Task { await store.confirmWardrobeItem(item.itemId) }
                                    }
                                    .font(.caption.weight(.semibold))
                                    .buttonStyle(.bordered)
                                    .tint(SprezzoTheme.brass)
                                    .frame(minHeight: SprezzoTheme.minTouchTarget)
                                } else {
                                    Image(systemName: "checkmark")
                                        .font(.caption.weight(.semibold))
                                        .foregroundStyle(SprezzoTheme.brass)
                                }
                            }
                        }
                    }
                }

                Section("Приватность и аккаунт") {
                    Button {
                        showLinkTelegramSheet = true
                    } label: {
                        HStack {
                            VStack(alignment: .leading, spacing: 3) {
                                Text("Связать с @SprezzoBot")
                                    .font(.subheadline.weight(.medium))
                                    .foregroundStyle(SprezzoTheme.ink)
                                Text("Перенести историю образов и шкаф из Telegram")
                                    .font(.caption)
                                    .foregroundStyle(SprezzoTheme.inkMuted)
                            }
                            Spacer()
                            Image(systemName: "link")
                                .foregroundStyle(SprezzoTheme.brass)
                        }
                        .frame(minHeight: SprezzoTheme.minTouchTarget)
                    }
                    .accessibilityIdentifier("open_link_telegram_sheet")

                    Button("Выйти из аккаунта") {
                        store.signOut()
                    }
                    .frame(minHeight: SprezzoTheme.minTouchTarget)
                    .foregroundStyle(SprezzoTheme.ink)

                    Button("Удалить аккаунт и все фото", role: .destructive) {
                        showDeleteConfirm = true
                    }
                    .frame(minHeight: SprezzoTheme.minTouchTarget)
                }
            }
            .refreshable {
                await store.refreshAllData()
            }
            .scrollContentBackground(.hidden)
            .background(SprezzoTheme.paperBackground)
            .navigationTitle("Шкаф")
            .sheet(isPresented: $showLinkTelegramSheet) {
                LinkTelegramAccountSheet(store: store)
            }
            .sheet(isPresented: $showDigestSheet) {
                WeeklyDigestSheet(store: store)
            }
            .sheet(isPresented: $showCapsuleSheet) {
                TravelCapsuleSheet(store: store)
            }
            .alert("Удалить все данные?", isPresented: $showDeleteConfirm) {
                Button("Отмена", role: .cancel) {}
                Button("Удалить навсегда", role: .destructive) {
                    Task { await store.deleteAccount() }
                }
            } message: {
                Text("Все фото в хранилище, разборы и вещи шкафа будут удалены без возможности восстановления.")
            }
        }
    }
}

struct LinkTelegramAccountSheet: View {
    @ObservedObject var store: AppSessionStore
    @Environment(\.dismiss) private var dismiss
    @State private var code = ""
    @State private var successMessage: String?
    @State private var localErrorMessage: String?

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    VStack(alignment: .leading, spacing: 8) {
                        Text("Единый шкаф с Telegram")
                            .font(.headline)
                            .foregroundStyle(SprezzoTheme.ink)
                        Text("Отправь команду /link в @SprezzoBot и введи полученный одноразовый код ниже. Все прошлые образы, вещи и настройки стиля объединятся без потери данных.")
                            .font(.footnote)
                            .foregroundStyle(SprezzoTheme.inkMuted)
                    }
                    .padding(16)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(SprezzoTheme.surface)
                    .overlay(
                        RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius)
                            .stroke(SprezzoTheme.rule, lineWidth: 1)
                    )
                    .clipShape(RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius))

                    TextField("LNK-XXXX-XXXX", text: $code)
                        .accessibilityIdentifier("link_code_input")
                        .textInputAutocapitalization(.characters)
                        .autocorrectionDisabled()
                        .padding(12)
                        .frame(minHeight: SprezzoTheme.minTouchTarget)
                        .background(SprezzoTheme.surface)
                        .overlay(
                            RoundedRectangle(cornerRadius: SprezzoTheme.cornerRadius)
                                .stroke(SprezzoTheme.rule, lineWidth: 1)
                        )

                    if let msg = successMessage ?? localErrorMessage {
                        Text(msg)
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

                    Button {
                        successMessage = nil
                        localErrorMessage = nil
                        store.errorMessage = nil
                        Task {
                            if let res = await store.linkTelegramAccount(code: code) {
                                successMessage = res.alreadyLinked
                                    ? "Аккаунты уже связаны."
                                    : "Готово! Шкаф и образы из @SprezzoBot объединены."
                                code = ""
                            } else {
                                localErrorMessage = store.errorMessage ?? "Код связывания не подошёл или истёк."
                            }
                        }
                    } label: {
                        Text(store.isBusy ? "Связываю…" : "Связать аккаунты")
                            .font(.subheadline.weight(.semibold))
                            .frame(maxWidth: .infinity, minHeight: SprezzoTheme.minTouchTarget)
                    }
                    .accessibilityIdentifier("link_code_submit")
                    .buttonStyle(.borderedProminent)
                    .tint(SprezzoTheme.ink)
                    .disabled(store.isBusy || code.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }
                .padding(16)
            }
            .background(SprezzoTheme.paperBackground)
            .navigationTitle("Связать с Telegram")
            .onAppear {
                successMessage = nil
                localErrorMessage = nil
                store.errorMessage = nil
            }
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Закрыть") { dismiss() }
                        .foregroundStyle(SprezzoTheme.ink)
                }
            }
        }
        .tint(SprezzoTheme.brass)
    }
}

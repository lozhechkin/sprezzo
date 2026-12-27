import SwiftUI

struct ClosetView: View {
    @ObservedObject var store: AppSessionStore
    let onOpenArchiveSearch: () -> Void

    @State private var showDeleteConfirm = false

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
